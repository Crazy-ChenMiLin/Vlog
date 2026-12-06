package com.tongji.llm.config;

import org.springframework.ai.embedding.EmbeddingModel;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;
import org.springframework.web.client.RestClient;

@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(name = "zhiguang.embedding.nvidia.enabled", havingValue = "true")
class NvidiaEmbeddingConfiguration {
    @Bean
    @Primary
    EmbeddingModel nvidiaEmbeddingModel(
            RestClient.Builder builder,
            @Value("${spring.ai.openai.embedding.base-url}") String baseUrl,
            @Value("${spring.ai.openai.embedding.api-key}") String apiKey,
            @Value("${spring.ai.openai.embedding.embeddings-path:/v1/embeddings}") String path,
            @Value("${spring.ai.openai.embedding.options.model}") String model,
            @Value("${spring.ai.vectorstore.elasticsearch.dimensions}") int dimensions) {
        RestClient client = builder.baseUrl(baseUrl)
                .defaultHeaders(headers -> headers.setBearerAuth(apiKey))
                .build();
        return new NvidiaEmbeddingModel(client, path, model, dimensions);
    }
}
