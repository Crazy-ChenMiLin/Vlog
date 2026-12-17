package com.tongji.llm.chat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.agent.client.AgentOsClient;
import com.tongji.agent.config.AgentProperties;
import com.tongji.llm.memoryService.RagConversationMemoryService;
import com.tongji.llm.memoryService.model.RagConversation;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@Tag("unit")
class ResumeChatServiceTest {

    private static final String REQUIREMENTS = """
            [
              {
                "step_id": "step-1",
                "step_name": "补充关键事实",
                "requires_user_input": true,
                "user_input_message": "请补充缺失事实并选择模板",
                "user_input_schema": [
                  {"name": "supplement", "field_type": "str", "required": true},
                  {"name": "template_id", "field_type": "str", "required": false}
                ]
              }
            ]
            """;

    @Mock
    private AgentOsClient agentOsClient;
    @Mock
    private RagConversationMemoryService memoryService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private ResumeChatService service() {
        return new ResumeChatService(agentOsClient, new AgentProperties(), memoryService, objectMapper);
    }

    @Test
    void resumeIntentIsNarrowAndOnlyInGlobalScope() {
        ResumeChatService service = service();

        assertThat(service.shouldHandle(new RagConversation(), "global",
                "帮我生成一份后端工程师的简历 PDF")).isTrue();
        assertThat(service.shouldHandle(new RagConversation(), "global",
                "简历怎么写")).isFalse();
        assertThat(service.shouldHandle(new RagConversation(), "global",
                "介绍一下 Redis 缓存穿透")).isFalse();
        assertThat(service.shouldHandle(new RagConversation(), "post",
                "帮我生成一份简历 PDF")).isFalse();
    }

    @Test
    void pausedConversationTakesTheNextMessageWhateverItSays() {
        RagConversation conversation = new RagConversation();
        conversation.setAgentosWorkflowId("resume-builder");
        conversation.setAgentosRunId("run-1");
        conversation.setAgentosSessionId("sess-1");

        assertThat(service().shouldHandle(conversation, "global", "随便说点什么")).isTrue();
    }

    @Test
    void startingTheWorkflowBindsThePausedRunAndReturnsThePrompt() throws Exception {
        when(agentOsClient.startWorkflow("resume-builder", 1L, "帮我生成一份简历"))
                .thenReturn(new AgentOsClient.WorkflowTicket("run-1", "sess-1", "PENDING"));
        when(agentOsClient.getWorkflowRun("resume-builder", "run-1", "sess-1"))
                .thenReturn(new AgentOsClient.WorkflowRun("PAUSED", "", objectMapper.readTree(REQUIREMENTS)));

        RagConversation conversation = new RagConversation();
        conversation.setId(9L);
        EventsStub events = new EventsStub();

        String reply = service().handle(1L, conversation, "帮我生成一份简历", events);

        assertThat(reply).isEqualTo("请补充缺失事实并选择模板");
        verify(memoryService).bindAgentosWorkflow(1L, 9L, "resume-builder", "run-1", "sess-1");
        assertThat(events.summaries).isNotEmpty();
    }

    @Test
    void replyFillsSupplementAndTemplateThenReturnsTheCompletedContent() throws Exception {
        RagConversation conversation = new RagConversation();
        conversation.setId(10L);
        conversation.setAgentosWorkflowId("resume-builder");
        conversation.setAgentosRunId("run-1");
        conversation.setAgentosSessionId("sess-1");

        JsonNode requirements = objectMapper.readTree(REQUIREMENTS);
        when(agentOsClient.getWorkflowRun("resume-builder", "run-1", "sess-1"))
                .thenReturn(new AgentOsClient.WorkflowRun("PAUSED", "", requirements))
                .thenReturn(new AgentOsClient.WorkflowRun("COMPLETED",
                        "简历PDF：https://files.example/resume.pdf", null));
        when(agentOsClient.continueWorkflow(eq("resume-builder"), eq("run-1"), eq("sess-1"), eq(1L),
                org.mockito.ArgumentMatchers.anyString()))
                .thenReturn(new AgentOsClient.WorkflowTicket("run-1", "sess-1", "PENDING"));

        EventsStub events = new EventsStub();
        String reply = service().handle(1L, conversation, "我做过秒杀系统优化，模板 research-02", events);

        assertThat(reply).contains("https://files.example/resume.pdf");
        ArgumentCaptor<String> payload = ArgumentCaptor.forClass(String.class);
        verify(agentOsClient).continueWorkflow(eq("resume-builder"), eq("run-1"), eq("sess-1"), eq(1L),
                payload.capture());
        JsonNode sent = objectMapper.readTree(payload.getValue());
        JsonNode input = sent.get(0).get("user_input");
        assertThat(input.get("supplement").asText()).contains("秒杀系统优化").doesNotContain("research-02");
        assertThat(input.get("template_id").asText()).isEqualTo("research-02");
        verify(memoryService).clearAgentosWorkflow(1L, 10L);
    }

    @Test
    void cancelClearsThePendingWorkflow() {
        RagConversation conversation = new RagConversation();
        conversation.setId(11L);
        conversation.setAgentosWorkflowId("resume-builder");
        conversation.setAgentosRunId("run-1");
        conversation.setAgentosSessionId("sess-1");

        String reply = service().handle(1L, conversation, "取消", new EventsStub());

        assertThat(reply).isEqualTo("已取消简历生成。");
        verify(agentOsClient).cancelWorkflow("resume-builder", "run-1", "sess-1");
        verify(memoryService).clearAgentosWorkflow(1L, 11L);
    }

    private static final class EventsStub implements ResumeChatService.Events {
        private final List<String> summaries = new ArrayList<>();

        @Override
        public void heartbeat() {
        }

        @Override
        public void step(String stepName, String title, String summary, boolean success, long costMs) {
            summaries.add(summary);
        }
    }
}
