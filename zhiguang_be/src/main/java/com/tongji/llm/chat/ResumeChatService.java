package com.tongji.llm.chat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.tongji.agent.client.AgentOsClient;
import com.tongji.agent.config.AgentProperties;
import com.tongji.llm.chat.model.RagChatScope;
import com.tongji.llm.memoryService.RagConversationMemoryService;
import com.tongji.llm.memoryService.model.RagConversation;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.Locale;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * Resume/PDF generation inside the right-side chat dialog (小马知识库).
 *
 * <p>The dialog is a single SSE endpoint; when the user asks to generate a
 * resume, this service routes that turn to the AgentOS {@code resume-builder}
 * workflow instead of RAG. The workflow pauses for human input (missing facts
 * + template choice). The paused run id/session is persisted on the
 * conversation, so the user's next message in the same conversation continues
 * the workflow with {@code step_requirements} and finally returns the PDF link.</p>
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class ResumeChatService {

    /** Callbacks into the SSE stream; the chat layer turns these into ping/agent_step events. */
    public interface Events {
        /** Keepalive during workflow polling, so the 60s idle timeout is not hit. */
        void heartbeat();

        void step(String stepName, String title, String summary, boolean success, long costMs);
    }

    private static final String TEMPLATE_ENGINEER = "engineer-01";
    private static final String TEMPLATE_RESEARCH = "research-02";
    private static final long POLL_INTERVAL_MS = 1000L;
    private static final long HEARTBEAT_INTERVAL_NANOS = TimeUnit.SECONDS.toNanos(5);

    private final AgentOsClient agentOsClient;
    private final AgentProperties props;
    private final RagConversationMemoryService memoryService;
    private final ObjectMapper objectMapper;

    /**
     * True when a turn belongs to resume generation: either this conversation
     * already has a paused workflow (any next message is the answer to it), or
     * this is a new resume request in the global dialog.
     */
    public boolean shouldHandle(RagConversation conversation, String scope, String question) {
        if (hasPending(conversation)) {
            return true;
        }
        return RagChatScope.GLOBAL.is(scope) && looksLikeResumeRequest(question);
    }

    public boolean hasPending(RagConversation conversation) {
        return conversation != null
                && StringUtils.hasText(conversation.getAgentosRunId())
                && StringUtils.hasText(conversation.getAgentosSessionId());
    }

    /**
     * Runs one resume turn and returns the assistant reply text. The caller
     * appends it to the conversation and streams it as a {@code message} event.
     */
    public String handle(long userId, RagConversation conversation, String question, Events events) {
        try {
            if (hasPending(conversation)) {
                return continueResume(userId, conversation, question, events);
            }
            return startResume(userId, conversation, question, events);
        } catch (Exception e) {
            log.warn("resume chat failed conversation={} user={}: {}",
                    conversation.getId(), userId, e.getMessage());
            return "简历生成暂时不可用，请稍后重试。";
        }
    }

    /** Deliberately narrow: an action word + 简历, excluding knowledge questions like "简历怎么写". */
    boolean looksLikeResumeRequest(String question) {
        if (!StringUtils.hasText(question)) {
            return false;
        }
        String text = question.trim();
        if (!text.contains("简历")) {
            return false;
        }
        String lower = text.toLowerCase(Locale.ROOT);
        boolean hasAction = text.contains("生成")
                || text.contains("制作")
                || text.contains("导出")
                || text.contains("写一份")
                || text.contains("写个")
                || text.contains("写简历")
                || text.contains("做一份")
                || text.contains("做个")
                || text.contains("做简历")
                || text.contains("帮我写")
                || text.contains("帮我做")
                || text.contains("给我")
                || lower.contains("pdf");
        if (!hasAction) {
            return false;
        }
        boolean knowledgeQuestion = text.contains("怎么写")
                || text.contains("如何写")
                || text.contains("怎么生成")
                || text.contains("如何生成")
                || text.contains("是什么")
                || text.contains("为什么")
                || text.contains("区别")
                || text.contains("教程")
                || text.contains("指南")
                || text.contains("推荐")
                || text.contains("范文")
                || text.contains("样例");
        return !knowledgeQuestion;
    }

    private String startResume(long userId, RagConversation conversation, String question, Events events) {
        String workflowId = props.getAgentosResumeWorkflowId();
        long startedAt = System.nanoTime();
        long deadline = deadlineFrom(startedAt);
        events.step("resume", "简历生成", "正在分析岗位要求并准备生成简历", true, 0);

        AgentOsClient.WorkflowTicket ticket = agentOsClient.startWorkflow(workflowId, userId, question);
        if (!StringUtils.hasText(ticket.runId()) || !StringUtils.hasText(ticket.sessionId())) {
            throw new IllegalStateException("AgentOS 未返回 workflow 运行标识");
        }
        memoryService.bindAgentosWorkflow(userId, conversation.getId(),
                workflowId, ticket.runId(), ticket.sessionId());

        AgentOsClient.WorkflowRun run = pollWorkflow(workflowId, ticket.runId(), ticket.sessionId(), deadline, events);
        return replyForRun(userId, conversation, run, startedAt, events);
    }

    private String continueResume(long userId, RagConversation conversation, String question, Events events) {
        if (isCancelCommand(question)) {
            agentOsClient.cancelWorkflow(workflowIdOf(conversation),
                    conversation.getAgentosRunId(), conversation.getAgentosSessionId());
            clearPending(userId, conversation);
            return "已取消简历生成。";
        }

        String workflowId = workflowIdOf(conversation);
        String runId = conversation.getAgentosRunId();
        String sessionId = conversation.getAgentosSessionId();
        long startedAt = System.nanoTime();
        long deadline = deadlineFrom(startedAt);
        events.step("resume", "简历生成", "正在继续处理你的简历任务", true, 0);

        AgentOsClient.WorkflowRun run = pollWorkflow(workflowId, runId, sessionId, deadline, events);
        if ("PAUSED".equalsIgnoreCase(run.status())) {
            JsonNode requirements = run.stepRequirements();
            if (requirements == null || !requirements.isArray() || requirements.isEmpty()) {
                throw new IllegalStateException("暂停的 workflow 没有返回 step_requirements");
            }
            String filled = fillStepRequirements(requirements, question);
            events.step("resume", "简历生成", "已收到补充信息，正在生成简历", true, 0);
            agentOsClient.continueWorkflow(workflowId, runId, sessionId, userId, filled);
            run = pollWorkflow(workflowId, runId, sessionId, deadline, events);
        }
        return replyForRun(userId, conversation, run, startedAt, events);
    }

    private AgentOsClient.WorkflowRun pollWorkflow(String workflowId, String runId, String sessionId,
                                                   long deadline, Events events) {
        long lastHeartbeat = System.nanoTime();
        while (true) {
            AgentOsClient.WorkflowRun run = agentOsClient.getWorkflowRun(workflowId, runId, sessionId);
            if (!isActive(run.status())) {
                return run;
            }
            long now = System.nanoTime();
            if (now - lastHeartbeat >= HEARTBEAT_INTERVAL_NANOS) {
                events.heartbeat();
                lastHeartbeat = now;
            }
            if (now >= deadline) {
                return run;
            }
            try {
                Thread.sleep(POLL_INTERVAL_MS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException("简历生成等待被中断", e);
            }
        }
    }

    private String replyForRun(long userId, RagConversation conversation, AgentOsClient.WorkflowRun run,
                               long startedAt, Events events) {
        String status = run.status() == null ? "" : run.status().toUpperCase(Locale.ROOT);
        switch (status) {
            case "PAUSED": {
                events.step("resume", "简历生成", "需要补充信息后继续", true, elapsedMs(startedAt));
                return pausePrompt(run.stepRequirements());
            }
            case "COMPLETED": {
                clearPending(userId, conversation);
                events.step("resume", "简历生成", "简历 PDF 已生成", true, elapsedMs(startedAt));
                return StringUtils.hasText(run.content())
                        ? run.content()
                        : "简历已生成，但 AgentOS 没有返回结果内容。";
            }
            case "FAILED":
            case "ERROR":
            case "CANCELLED": {
                clearPending(userId, conversation);
                events.step("resume", "简历生成", "简历生成未完成", false, elapsedMs(startedAt));
                String reason = StringUtils.hasText(run.content()) ? run.content() : "任务未成功完成";
                return "简历生成未完成：" + reason;
            }
            case "PENDING":
            case "RUNNING": {
                events.step("resume", "简历生成", "任务仍在处理中", true, elapsedMs(startedAt));
                return "简历任务还在处理中，请稍后在本对话中再发一条消息获取结果。";
            }
            default: {
                events.step("resume", "简历生成", "返回了未识别的状态：" + status, false, elapsedMs(startedAt));
                return "简历生成返回了未识别的状态：" + status;
            }
        }
    }

    private static boolean isActive(String status) {
        return "PENDING".equalsIgnoreCase(status) || "RUNNING".equalsIgnoreCase(status);
    }

    private String pausePrompt(JsonNode requirements) {
        StringBuilder prompt = new StringBuilder();
        if (requirements != null && requirements.isArray()) {
            for (JsonNode requirement : requirements) {
                if (requirement.path("requires_user_input").asBoolean(false)
                        || requirement.path("requires_confirmation").asBoolean(false)) {
                    String message = requirement.path("requires_user_input").asBoolean(false)
                            ? requirement.path("user_input_message").asText("")
                            : requirement.path("confirmation_message").asText("");
                    if (!StringUtils.hasText(message) && requirement.path("user_input_schema").isArray()) {
                        StringBuilder fields = new StringBuilder();
                        for (JsonNode field : requirement.path("user_input_schema")) {
                            String description = field.path("description").asText("");
                            if (StringUtils.hasText(description)) {
                                if (fields.length() > 0) fields.append('\n');
                                fields.append("- ").append(description);
                            }
                        }
                        message = fields.toString();
                    }
                    if (StringUtils.hasText(message)) {
                        if (prompt.length() > 0) prompt.append("\n\n");
                        prompt.append(message.trim());
                    }
                }
            }
        }
        if (prompt.length() == 0) {
            return "简历生成任务需要补充信息，请直接回复真实经历；想用的模板（engineer-01 / research-02）也可一并告诉我。";
        }
        return prompt.toString();
    }

    /**
     * Builds the continue payload: the step_requirements array from AgentOS,
     * with user_input filled in the shape the workflow declared. For the resume
     * workflow those fields are supplement (required) and template_id.
     */
    private String fillStepRequirements(JsonNode requirements, String userMessage) {
        JsonNode copy = requirements.deepCopy();
        String templateId = detectTemplateId(userMessage);
        String supplement = extractSupplement(userMessage, templateId);
        for (JsonNode requirement : copy) {
            if (!(requirement instanceof ObjectNode obj)) {
                continue;
            }
            if (!obj.path("requires_user_input").asBoolean(false)) {
                continue;
            }
            ObjectNode userInput = objectMapper.createObjectNode();
            userInput.put("supplement", supplement);
            JsonNode schema = obj.path("user_input_schema");
            if (schema.isArray()) {
                for (JsonNode field : schema) {
                    String name = field.path("name").asText("");
                    if (!StringUtils.hasText(name) || "supplement".equals(name)) {
                        continue;
                    }
                    if ("template_id".equals(name)) {
                        userInput.put(name, templateId);
                    } else if (field.path("required").asBoolean(false)) {
                        userInput.put(name, userMessage);
                    }
                }
            }
            obj.set("user_input", userInput);
        }
        try {
            return objectMapper.writeValueAsString(copy);
        } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
            throw new IllegalStateException("构造 step_requirements 失败", e);
        }
    }

    private String detectTemplateId(String message) {
        String lower = message.toLowerCase(Locale.ROOT);
        if (lower.contains(TEMPLATE_RESEARCH) || message.contains("研究型")) {
            return TEMPLATE_RESEARCH;
        }
        if (lower.contains(TEMPLATE_ENGINEER) || message.contains("工程师简洁")) {
            return TEMPLATE_ENGINEER;
        }
        return "";
    }

    /** Removes the template selection from the supplement so it is not stored as a "fact". */
    private String extractSupplement(String message, String templateId) {
        if (!StringUtils.hasText(message)) {
            return "无";
        }
        String cleaned = message;
        if (StringUtils.hasText(templateId)) {
            cleaned = cleaned.replaceAll("(?i)" + Pattern.quote(templateId), " ");
            cleaned = cleaned.replaceAll("(?i)(模板|template)\\s*[:：]?", " ");
        }
        StringBuilder supplement = new StringBuilder();
        for (String line : cleaned.split("\\R")) {
            String text = line.trim();
            if (text.isEmpty()) {
                continue;
            }
            text = text.replaceAll("^[,，;；。:：\\-]+", "").replaceAll("[,，;；。:：\\-]+$", "").trim();
            if (text.isEmpty() || isSelectionOnly(text)) {
                continue;
            }
            if (supplement.length() > 0) supplement.append('\n');
            supplement.append(text);
        }
        return supplement.length() == 0 ? "无" : supplement.toString();
    }

    private static boolean isSelectionOnly(String text) {
        return text.matches("(?i)[我用选择模板template的请帮我生成做写一份pdf简历\\s,，。.;；:：]*");
    }

    private static boolean isCancelCommand(String question) {
        if (!StringUtils.hasText(question)) {
            return false;
        }
        String text = question.trim();
        return text.startsWith("取消") || text.startsWith("算了")
                || text.startsWith("不做了") || text.startsWith("不用了")
                || text.startsWith("不生成") || text.startsWith("放弃")
                || text.startsWith("退出");
    }

    private long deadlineFrom(long startedAt) {
        int seconds = Math.max(10, props.getResumeWaitSeconds());
        return startedAt + TimeUnit.SECONDS.toNanos(seconds);
    }

    private static long elapsedMs(long startedAt) {
        return TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedAt);
    }

    private String workflowIdOf(RagConversation conversation) {
        return StringUtils.hasText(conversation.getAgentosWorkflowId())
                ? conversation.getAgentosWorkflowId()
                : props.getAgentosResumeWorkflowId();
    }

    private void clearPending(long userId, RagConversation conversation) {
        memoryService.clearAgentosWorkflow(userId, conversation.getId());
        conversation.setAgentosWorkflowId(null);
        conversation.setAgentosRunId(null);
        conversation.setAgentosSessionId(null);
    }
}
