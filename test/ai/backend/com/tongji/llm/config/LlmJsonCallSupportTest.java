package com.tongji.llm.config;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.openai.OpenAiChatOptions;
import org.springframework.ai.openai.api.ResponseFormat;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.client.HttpClientErrorException;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@Tag("unit")
class LlmJsonCallSupportTest {

    @AfterEach
    void cleanup() {
        LlmJsonCallSupport.clearUnsupportedCache();
    }

    @Test
    void retriesWithoutResponseFormatAndCachesUnsupportedModel() {
        ChatClient chatClient = mock(ChatClient.class);
        ChatClient.ChatClientRequestSpec spec = mock(ChatClient.ChatClientRequestSpec.class);
        ChatClient.CallResponseSpec callSpec = mock(ChatClient.CallResponseSpec.class);
        List<OpenAiChatOptions> capturedOptions = new ArrayList<>();

        when(chatClient.prompt()).thenReturn(spec);
        when(spec.system(anyString())).thenReturn(spec);
        when(spec.user(anyString())).thenReturn(spec);
        when(spec.options(any(OpenAiChatOptions.class))).thenAnswer(inv -> {
            capturedOptions.add(inv.getArgument(0));
            return spec;
        });
        when(spec.call()).thenReturn(callSpec);

        HttpClientErrorException unsupported = HttpClientErrorException.create(
                HttpStatus.BAD_REQUEST,
                "Bad Request",
                HttpHeaders.EMPTY,
                "{\"error\":{\"message\":\"当前接口尚不支持 response_format。\"}}".getBytes(StandardCharsets.UTF_8),
                StandardCharsets.UTF_8
        );
        when(callSpec.content())
                .thenThrow(unsupported)
                .thenReturn("{\"ok\":true}")
                .thenReturn("{\"ok\":true}");

        String first = LlmJsonCallSupport.callJsonObject(chatClient, "qwen", "sys", "usr", 0.0);
        String second = LlmJsonCallSupport.callJsonObject(chatClient, "qwen", "sys", "usr", 0.0);

        assertThat(first).isEqualTo("{\"ok\":true}");
        assertThat(second).isEqualTo("{\"ok\":true}");
        assertThat(capturedOptions).hasSize(3);
        assertThat(capturedOptions.get(0).getResponseFormat().getType()).isEqualTo(ResponseFormat.Type.JSON_OBJECT);
        assertThat(capturedOptions.get(1).getResponseFormat()).isNull();
        assertThat(capturedOptions.get(2).getResponseFormat()).isNull();
    }

    @Test
    void rethrowsOtherErrorsWithoutRetry() {
        ChatClient chatClient = mock(ChatClient.class);
        ChatClient.ChatClientRequestSpec spec = mock(ChatClient.ChatClientRequestSpec.class);
        ChatClient.CallResponseSpec callSpec = mock(ChatClient.CallResponseSpec.class);

        when(chatClient.prompt()).thenReturn(spec);
        when(spec.system(anyString())).thenReturn(spec);
        when(spec.user(anyString())).thenReturn(spec);
        when(spec.options(any(OpenAiChatOptions.class))).thenReturn(spec);
        when(spec.call()).thenReturn(callSpec);
        when(callSpec.content()).thenThrow(new IllegalStateException("network timeout"));

        assertThatThrownBy(() -> LlmJsonCallSupport.callJsonObject(chatClient, "other-model", "sys", "usr", 0.0))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("network timeout");
    }
}
