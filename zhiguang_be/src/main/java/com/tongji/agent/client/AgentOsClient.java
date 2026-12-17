package com.tongji.agent.client;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.agent.config.AgentProperties;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.StringJoiner;

/**
 * Calls an AgentOS agent run on behalf of a real logged-in user (v5 §19).
 *
 * <p>AgentOS exposes {@code POST /agents/{agent_id}/runs} as
 * {@code multipart/form-data} — NOT JSON. Sending {@code application/json} is
 * rejected with 422, which is the single easiest way to get this wrong.</p>
 *
 * <p>The run is synchronous: {@code stream=false} makes AgentOS hold the
 * connection until the agent turn finishes and return the reply in
 * {@code content}. Every call is bounded by {@code agent.timeout-seconds}; a
 * Java-side timeout does NOT mean the upstream run stopped (v5 §19.4).</p>
 *
 * <p>This class is the only seam between zhiguang and AgentOS. If AgentOS ever
 * changes its wire format, this file is the only one that needs to change —
 * the trigger service, the bounded executor and the transactional write-back
 * stay untouched.</p>
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class AgentOsClient {

    /** Terminal statuses an AgentOS run may return. */
    private static final String STATUS_ERROR = "ERROR";

    /**
     * AgentOS agents allowed to speak in an @知光 comment thread.
     *
     * <p>AgentOS also hosts the resume ReAct workflow and internal managers.
     * {@code agent.agentos-agent-id} and {@code agent.agentos-sql-agent-id} are
     * operator settings, so a typo or copy-paste could point the comment channel
     * at one of them and its output would be posted as an @知光 reply. This
     * allowlist is the code-level guarantee that cannot be misconfigured: only
     * agents designed for comment answers may speak there.</p>
     */
    private static final java.util.Set<String> ALLOWED_ANSWER_AGENTS =
            java.util.Set.of("zhiguang-post-answerer", "post-analytics");

    /**
     * Workflow ids that may be started/continued from the right-side chat
     * dialog. Workflows run arbitrary agent graphs, so this allowlist means a
     * misconfigured workflow id cannot launch the wrong workflow publicly.
     */
    private static final java.util.Set<String> ALLOWED_WORKFLOWS =
            java.util.Set.of("resume-builder");

    /** A started workflow run. */
    public record WorkflowTicket(String runId, String sessionId, String status) {
    }

    /** Current state of a workflow run (status/content/step_requirements). */
    public record WorkflowRun(String status, String content, JsonNode stepRequirements) {
    }

    private final AgentProperties props;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    /** True when a base URL is configured, so callers can fail fast and visibly. */
    public boolean isConfigured() {
        String base = props.getAgentosBaseUrl();
        return base != null && !base.isBlank() && props.getAgentosAgentId() != null
                && !props.getAgentosAgentId().isBlank();
    }

    /**
     * Runs one agent turn and returns the reply text.
     *
     * @param agentId   which AgentOS agent answers; the caller routes by intent
     *                  so a data question reaches the SQL agent and a post
     *                  question reaches the post answerer
     * @param sessionId conversation key; the same post reuses one session so the
     *                  agent keeps its thread across comments
     * @param userId    the real logged-in user, forwarded so AgentOS can scope
     *                  sessions and traces per user
     * @param message   the fully-assembled prompt (post title + body + question)
     * @return the agent's reply, never null
     * @throws IllegalStateException on transport failure, non-2xx status or an
     *                               AgentOS run that ended in ERROR
     */
    public String ask(String agentId, String sessionId, long userId, String message) {
        if (!isConfigured()) {
            throw new IllegalStateException("AgentOS 尚未配置（agent.agentos-base-url / agent.agentos-agent-id）");
        }
        if (agentId == null || agentId.isBlank()) {
            throw new IllegalStateException("未指定 AgentOS agent");
        }
        if (!ALLOWED_ANSWER_AGENTS.contains(agentId)) {
            // Fail before spending a model call: an @知光 comment must never be
            // answered by the resume workflow or an internal manager.
            throw new IllegalStateException("配置的 agent 不允许回答帖子评论: " + agentId
                    + "（允许: " + ALLOWED_ANSWER_AGENTS + "）");
        }

        String url = props.getAgentosBaseUrl().replaceAll("/+$", "")
                + "/agents/" + agentId + "/runs";

        // AgentOS wants multipart/form-data. Java 21 has no multipart publisher,
        // so the body is encoded by hand — the fields are all plain strings.
        String boundary = "----zhiguang" + System.nanoTime();
        Map<String, String> fields = new LinkedHashMap<>();
        fields.put("message", message);
        fields.put("session_id", sessionId);
        fields.put("user_id", String.valueOf(userId));
        fields.put("stream", "false");
        String body = multipartBody(boundary, fields);

        HttpRequest.Builder builder = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .timeout(Duration.ofSeconds(props.getTimeoutSeconds()))
                .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                .header("Accept", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8));

        // AgentOS is anonymous only in RUNTIME_ENV=dev. Production needs a
        // ServiceAccount bearer token, otherwise anyone can burn our tokens.
        String token = props.getAgentosToken();
        if (token != null && !token.isBlank()) {
            builder.header("Authorization", "Bearer " + token);
        }

        try {
            HttpResponse<String> response = http.send(builder.build(),
                    HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (response.statusCode() / 100 != 2) {
                throw new IllegalStateException("AgentOS HTTP " + response.statusCode()
                        + ": " + abbreviate(response.body()));
            }
            return extractReply(response.body(), agentId);
        } catch (java.net.http.HttpTimeoutException e) {
            throw new IllegalStateException("AgentOS 调用超时（" + props.getTimeoutSeconds() + "s）", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("AgentOS 调用被中断", e);
        } catch (Exception e) {
            log.warn("AgentOS call failed session={} user={}: {}", sessionId, userId, e.getMessage());
            throw new IllegalStateException("AgentOS call failed: " + e.getMessage(), e);
        }
    }

    // ── Workflow runs (resume PDF from the chat dialog) ─────────────────────

    /** Starts a workflow run in the durable queue (background=true returns 202 quickly). */
    public WorkflowTicket startWorkflow(String workflowId, long userId, String message) {
        checkWorkflow(workflowId);
        Map<String, String> fields = new LinkedHashMap<>();
        fields.put("message", message == null ? "" : message);
        fields.put("user_id", String.valueOf(userId));
        fields.put("background", "true");
        fields.put("stream", "false");
        HttpRequest request = workflowRequest("/workflows/" + workflowId + "/runs")
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(formBody(fields), StandardCharsets.UTF_8))
                .build();
        JsonNode root = requestJson(request, "启动简历 workflow");
        return new WorkflowTicket(
                root.path("run_id").asText(""),
                root.path("session_id").asText(""),
                root.path("status").asText(""));
    }

    /** Reads a workflow run; GET requires session_id, both to route and to authorize. */
    public WorkflowRun getWorkflowRun(String workflowId, String runId, String sessionId) {
        checkWorkflow(workflowId);
        String path = "/workflows/" + workflowId + "/runs/" + runId
                + "?session_id=" + URLEncoder.encode(sessionId == null ? "" : sessionId, StandardCharsets.UTF_8);
        HttpRequest request = workflowRequest(path).GET().build();
        JsonNode root = requestJson(request, "查询简历 workflow");
        JsonNode requirements = root.path("step_requirements");
        if (requirements.isMissingNode() || requirements.isNull()) {
            requirements = null;
        }
        return new WorkflowRun(
                root.path("status").asText(""),
                root.path("content").asText(""),
                requirements);
    }

    /**
     * Continues a paused workflow. {@code stepRequirementsJson} is the
     * step_requirements array returned by {@link #getWorkflowRun} with each
     * requires_user_input entry's {@code user_input} filled in — the official
     * HITL shape. Flat answer fields are rejected by AgentOS.
     */
    public WorkflowTicket continueWorkflow(String workflowId, String runId, String sessionId,
                                           long userId, String stepRequirementsJson) {
        checkWorkflow(workflowId);
        Map<String, String> fields = new LinkedHashMap<>();
        fields.put("step_requirements", stepRequirementsJson);
        fields.put("session_id", sessionId == null ? "" : sessionId);
        fields.put("user_id", String.valueOf(userId));
        fields.put("background", "true");
        fields.put("stream", "false");
        HttpRequest request = workflowRequest("/workflows/" + workflowId + "/runs/" + runId + "/continue")
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(formBody(fields), StandardCharsets.UTF_8))
                .build();
        JsonNode root = requestJson(request, "继续简历 workflow");
        return new WorkflowTicket(
                root.path("run_id").asText(runId),
                root.path("session_id").asText(sessionId),
                root.path("status").asText(""));
    }

    /** Best-effort cancel: a failed upstream cancel must not block local cleanup. */
    public void cancelWorkflow(String workflowId, String runId, String sessionId) {
        try {
            checkWorkflow(workflowId);
            String path = "/workflows/" + workflowId + "/runs/" + runId + "/cancel?session_id="
                    + URLEncoder.encode(sessionId == null ? "" : sessionId, StandardCharsets.UTF_8);
            HttpRequest request = workflowRequest(path).POST(HttpRequest.BodyPublishers.noBody()).build();
            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (response.statusCode() / 100 != 2) {
                log.warn("AgentOS cancel workflow HTTP {} ({})", response.statusCode(), abbreviate(response.body()));
            }
        } catch (Exception e) {
            log.warn("AgentOS cancel workflow failed: {}", e.getMessage());
        }
    }

    private void checkWorkflow(String workflowId) {
        if (workflowId == null || !ALLOWED_WORKFLOWS.contains(workflowId)) {
            throw new IllegalStateException("配置的 workflow 不允许从对话框启动: " + workflowId
                    + "（允许: " + ALLOWED_WORKFLOWS + "）");
        }
    }

    private HttpRequest.Builder workflowRequest(String path) {
        String base = props.getAgentosBaseUrl();
        if (base == null || base.isBlank()) {
            throw new IllegalStateException("AgentOS 尚未配置（agent.agentos-base-url）");
        }
        // GET can block while the workflow is executing (AgentOS serves the
        // request only once the loop is free), so this timeout must cover the
        // whole wait budget — a 30s read would abort a perfectly healthy
        // 80s resume generation. The browser side is kept alive separately by
        // SSE ping events.
        int timeout = Math.max(30, Math.min(300, props.getResumeWaitSeconds()));
        HttpRequest.Builder builder = HttpRequest.newBuilder()
                .uri(URI.create(base.replaceAll("/+$", "") + path))
                .timeout(Duration.ofSeconds(timeout))
                .header("Accept", "application/json");
        String token = props.getAgentosToken();
        if (token != null && !token.isBlank()) {
            builder.header("Authorization", "Bearer " + token);
        }
        return builder;
    }

    private static String formBody(Map<String, String> fields) {
        StringBuilder body = new StringBuilder();
        fields.forEach((name, value) -> {
            if (body.length() > 0) body.append('&');
            body.append(URLEncoder.encode(name, StandardCharsets.UTF_8))
                    .append('=')
                    .append(URLEncoder.encode(value == null ? "" : value, StandardCharsets.UTF_8));
        });
        return body.toString();
    }

    private JsonNode requestJson(HttpRequest request, String what) {
        try {
            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (response.statusCode() / 100 != 2) {
                throw new IllegalStateException("AgentOS HTTP " + response.statusCode()
                        + " (" + what + "): " + abbreviate(response.body()));
            }
            return objectMapper.readTree(response.body());
        } catch (java.net.http.HttpTimeoutException e) {
            throw new IllegalStateException("AgentOS 调用超时（" + what + "）", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("AgentOS 调用被中断（" + what + "）", e);
        } catch (IllegalStateException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalStateException("AgentOS call failed (" + what + "): " + e.getMessage(), e);
        }
    }

    /**
     * Pulls the reply out of an AgentOS run payload.
     *
     * <p>{@code content} is the answer. A run that ended in ERROR still returns
     * HTTP 200 with the failure text in {@code content}, so the status must be
     * checked explicitly — otherwise an upstream model outage would be posted
     * as if it were a real answer.</p>
     *
     * <p>The returned {@code agent_id} is also verified against the id we asked
     * for, and that id must be on {@link #ALLOWED_ANSWER_AGENTS}. This is the
     * guard against misconfiguration: if the configured id were ever pointed at
     * a different agent, its output would otherwise be posted as an @知光 reply.
     * The caller must be able to trust that the text it writes back came from
     * the agent it routed to and nothing else.</p>
     */
    private String extractReply(String responseBody, String expectedAgentId) throws java.io.IOException {
        JsonNode root = objectMapper.readTree(responseBody);
        String answeredBy = root.path("agent_id").asText("");
        if (!answeredBy.isBlank() && !answeredBy.equals(expectedAgentId)) {
            throw new IllegalStateException(
                    "AgentOS 返回的 agent 不符：期望 " + expectedAgentId + "，实际 " + answeredBy);
        }
        if (!answeredBy.isBlank() && !ALLOWED_ANSWER_AGENTS.contains(answeredBy)) {
            throw new IllegalStateException(
                    "AgentOS 返回了非问答 agent 的回复: " + answeredBy + "，拒绝写入评论");
        }
        String status = root.path("status").asText("");
        String content = root.path("content").asText("");
        if (STATUS_ERROR.equalsIgnoreCase(status)) {
            throw new IllegalStateException("AgentOS run 失败: " + abbreviate(content));
        }
        if (content.isBlank()) {
            throw new IllegalStateException("AgentOS 返回了空回复（status=" + status + "）");
        }
        return content;
    }

    private static String multipartBody(String boundary, Map<String, String> fields) {
        StringJoiner joiner = new StringJoiner("\r\n");
        fields.forEach((name, value) -> {
            joiner.add("--" + boundary);
            joiner.add("Content-Disposition: form-data; name=\"" + name + "\"");
            joiner.add("");
            joiner.add(value == null ? "" : value);
        });
        joiner.add("--" + boundary + "--");
        joiner.add("");
        return joiner.toString();
    }

    private static String abbreviate(String text) {
        if (text == null) return "";
        String flat = text.replaceAll("\\s+", " ").trim();
        return flat.length() <= 200 ? flat : flat.substring(0, 200) + "…";
    }
}
