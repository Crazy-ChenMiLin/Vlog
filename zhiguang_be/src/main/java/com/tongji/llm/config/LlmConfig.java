package com.tongji.llm.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.web.client.RestClientCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class LlmConfig {
    @Bean
    public ChatClient chatClient(@Qualifier("openAiChatModel") ChatModel chatModel) {
        return ChatClient.builder(chatModel).build();
    }

    /**
     * 为 Spring AI OpenAI RestClient 注入 NVIDIA 非对称 Embedding 所需的 {@code input_type} 拦截器。
     */
    @Bean
    public RestClientCustomizer nvidiaEmbeddingRestClientCustomizer(ObjectProvider<ObjectMapper> objectMapperProvider) {
        ObjectMapper objectMapper = objectMapperProvider.getIfAvailable(ObjectMapper::new);
        NvidiaEmbeddingRequestInterceptor interceptor = new NvidiaEmbeddingRequestInterceptor(objectMapper);
        return builder -> builder.requestInterceptor(interceptor);
    }
}
