package com.tongji.llm.config;

import lombok.extern.slf4j.Slf4j;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.openai.OpenAiChatOptions;
import org.springframework.ai.openai.api.ResponseFormat;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClientResponseException;

import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 统一的 JSON 结构化 LLM 调用助手。
 *
 * <p>部分 OpenAI 兼容网关（例如不支持 {@code response_format} 参数的中转服务）
 * 会对 {@code json_object} 返回 HTTP 400。这里会在检测到网关明确拒绝 {@code response_format}
 * 后自动退回普通对话请求，并记住对应模型以避免后续每次多走一次失败往返。</p>
 */
@Slf4j
public final class LlmJsonCallSupport {

    private static final Set<String> UNSUPPORTED_RESPONSE_FORMAT_MODELS = ConcurrentHashMap.newKeySet();

    private LlmJsonCallSupport() {
    }

    public static String callJsonObject(
            ChatClient chatClient,
            String model,
            String system,
            String user,
            double temperature) {
        String modelKey = StringUtils.hasText(model) ? model.trim() : "";
        if (!modelKey.isEmpty() && UNSUPPORTED_RESPONSE_FORMAT_MODELS.contains(modelKey)) {
            return invoke(chatClient, model, system, user, temperature, false);
        }
        try {
            return invoke(chatClient, model, system, user, temperature, true);
        } catch (RuntimeException ex) {
            if (!isResponseFormatUnsupported(ex)) {
                throw ex;
            }
            if (!modelKey.isEmpty() && UNSUPPORTED_RESPONSE_FORMAT_MODELS.add(modelKey)) {
                log.warn("Model '{}' does not support response_format=json_object, falling back to plain JSON prompt",
                        modelKey);
            }
            return invoke(chatClient, model, system, user, temperature, false);
        }
    }

    static void clearUnsupportedCache() {
        UNSUPPORTED_RESPONSE_FORMAT_MODELS.clear();
    }

    private static String invoke(
            ChatClient chatClient,
            String model,
            String system,
            String user,
            double temperature,
            boolean withJsonObjectFormat) {
        OpenAiChatOptions.Builder optionsBuilder = OpenAiChatOptions.builder()
                .model(model)
                .temperature(temperature);
        if (withJsonObjectFormat) {
            optionsBuilder.responseFormat(ResponseFormat.builder()
                    .type(ResponseFormat.Type.JSON_OBJECT)
                    .build());
        }
        return chatClient
                .prompt()
                .system(system)
                .user(user)
                .options(optionsBuilder.build())
                .call()
                .content();
    }

    private static boolean isResponseFormatUnsupported(Throwable throwable) {
        Throwable cursor = throwable;
        for (int depth = 0; cursor != null && depth < 10; depth++) {
            if (cursor instanceof RestClientResponseException responseEx) {
                String body = responseEx.getResponseBodyAsString();
                if (containsResponseFormatHint(body)) {
                    return true;
                }
            }
            if (containsResponseFormatHint(cursor.getMessage())) {
                return true;
            }
            cursor = cursor.getCause();
        }
        return false;
    }

    private static boolean containsResponseFormatHint(String text) {
        return text != null && text.toLowerCase(Locale.ROOT).contains("response_format");
    }
}
