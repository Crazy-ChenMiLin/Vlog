package com.tongji.llm.config;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpRequest;
import org.springframework.http.client.ClientHttpRequestExecution;
import org.springframework.http.client.ClientHttpRequestInterceptor;
import org.springframework.http.client.ClientHttpResponse;
import org.springframework.util.StringUtils;

import java.io.IOException;
import java.net.URI;

/**
 * 为 NVIDIA NIM 非对称 Embedding 模型自动补充 {@code input_type} 字段。
 *
 * <p>Spring AI 1.0.3 的 {@code OpenAiEmbeddingModel} 仅发送标准 OpenAI 字段，
 * 而 {@code nvidia/nemotron-3.5-embed-*} 等模型要求携带 {@code input_type}
 * （{@code passage} 或 {@code query}）。该拦截器仅在命中 Embedding 请求且模型为
 * {@code nvidia/} 前缀且尚未提供 {@code input_type} 时改写请求体。</p>
 */
public class NvidiaEmbeddingRequestInterceptor implements ClientHttpRequestInterceptor {

    private static final String MODEL_FIELD = "model";
    private static final String INPUT_TYPE_FIELD = "input_type";
    private static final String NVIDIA_MODEL_PREFIX = "nvidia/";

    private final ObjectMapper objectMapper;

    public NvidiaEmbeddingRequestInterceptor(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    @Override
    public ClientHttpResponse intercept(
            HttpRequest request,
            byte[] body,
            ClientHttpRequestExecution execution) throws IOException {
        byte[] effectiveBody = rewriteIfNeeded(request, body);
        return execution.execute(request, effectiveBody);
    }

    byte[] rewriteIfNeeded(HttpRequest request, byte[] body) {
        if (request.getMethod() != HttpMethod.POST || body == null || body.length == 0) {
            return body;
        }
        URI uri = request.getURI();
        String path = uri == null ? null : uri.getPath();
        if (!StringUtils.hasText(path) || !path.endsWith("/embeddings")) {
            return body;
        }
        try {
            JsonNode root = objectMapper.readTree(body);
            if (!(root instanceof ObjectNode objectNode)) {
                return body;
            }
            String model = objectNode.path(MODEL_FIELD).asText("");
            if (!model.startsWith(NVIDIA_MODEL_PREFIX) || objectNode.hasNonNull(INPUT_TYPE_FIELD)) {
                return body;
            }
            objectNode.put(INPUT_TYPE_FIELD, NvidiaEmbeddingContext.currentInputType());
            byte[] rewritten = objectMapper.writeValueAsBytes(objectNode);
            request.getHeaders().remove(HttpHeaders.CONTENT_LENGTH);
            return rewritten;
        } catch (Exception ignored) {
            return body;
        }
    }
}
