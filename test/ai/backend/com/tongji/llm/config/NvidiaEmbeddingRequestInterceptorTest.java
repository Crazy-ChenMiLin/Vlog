package com.tongji.llm.config;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.client.ClientHttpRequestExecution;
import org.springframework.http.client.ClientHttpResponse;
import org.springframework.mock.http.client.MockClientHttpRequest;
import org.springframework.mock.http.client.MockClientHttpResponse;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

@Tag("unit")
class NvidiaEmbeddingRequestInterceptorTest {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final NvidiaEmbeddingRequestInterceptor interceptor = new NvidiaEmbeddingRequestInterceptor(objectMapper);

    @Test
    void injectsPassageInputTypeInsidePassageContextAndRestoresDefault() throws Exception {
        MockClientHttpRequest request = new MockClientHttpRequest(
                HttpMethod.POST, URI.create("https://integrate.api.nvidia.com/v1/embeddings"));
        request.getHeaders().setContentLength(42);
        byte[] body = "{\"model\":\"nvidia/nemotron-3.5-embed-1b\",\"input\":[\"hello\"]}"
                .getBytes(StandardCharsets.UTF_8);

        AtomicReference<byte[]> sentBody = new AtomicReference<>();
        ClientHttpRequestExecution execution = (req, bytes) -> {
            sentBody.set(bytes);
            return new MockClientHttpResponse(new byte[0], 200);
        };

        try (ClientHttpResponse ignored = NvidiaEmbeddingContext.withInputType(
                NvidiaEmbeddingContext.PASSAGE,
                () -> {
                    try {
                        return interceptor.intercept(request, body, execution);
                    } catch (Exception e) {
                        throw new RuntimeException(e);
                    }
                })) {
            // noop
        }

        JsonNode rewritten = objectMapper.readTree(sentBody.get());
        assertThat(rewritten.get("input_type").asText()).isEqualTo("passage");
        assertThat(request.getHeaders().containsKey(HttpHeaders.CONTENT_LENGTH)).isFalse();
        assertThat(NvidiaEmbeddingContext.currentInputType()).isEqualTo(NvidiaEmbeddingContext.QUERY);
    }

    @Test
    void leavesNonNvidiaModelsAndChatEndpointsUntouched() throws Exception {
        MockClientHttpRequest openAiEmbed = new MockClientHttpRequest(
                HttpMethod.POST, URI.create("https://api.openai.com/v1/embeddings"));
        byte[] openAiBody = "{\"model\":\"text-embedding-3-small\",\"input\":\"hello\"}"
                .getBytes(StandardCharsets.UTF_8);
        assertThat(interceptor.rewriteIfNeeded(openAiEmbed, openAiBody)).isSameAs(openAiBody);

        MockClientHttpRequest chatReq = new MockClientHttpRequest(
                HttpMethod.POST, URI.create("https://ai.chenmilin.xyz/v1/chat/completions"));
        byte[] chatBody = "{\"model\":\"nvidia/nemotron-ultra\",\"messages\":[]}"
                .getBytes(StandardCharsets.UTF_8);
        assertThat(interceptor.rewriteIfNeeded(chatReq, chatBody)).isSameAs(chatBody);
    }

    @Test
    void preservesExistingInputTypeWhenPresent() {
        MockClientHttpRequest request = new MockClientHttpRequest(
                HttpMethod.POST, URI.create("https://integrate.api.nvidia.com/v1/embeddings"));
        byte[] body = "{\"model\":\"nvidia/nemotron-3.5-embed-8b\",\"input\":\"hello\",\"input_type\":\"query\"}"
                .getBytes(StandardCharsets.UTF_8);

        assertThat(interceptor.rewriteIfNeeded(request, body)).isSameAs(body);
    }
}
