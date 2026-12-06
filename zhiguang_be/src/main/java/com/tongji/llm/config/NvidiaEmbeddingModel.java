package com.tongji.llm.config;

import com.fasterxml.jackson.annotation.JsonProperty;
import org.springframework.ai.document.Document;
import org.springframework.ai.embedding.BatchingStrategy;
import org.springframework.ai.embedding.Embedding;
import org.springframework.ai.embedding.EmbeddingModel;
import org.springframework.ai.embedding.EmbeddingOptions;
import org.springframework.ai.embedding.EmbeddingRequest;
import org.springframework.ai.embedding.EmbeddingResponse;
import org.springframework.http.MediaType;
import org.springframework.web.client.RestClient;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

final class NvidiaEmbeddingModel implements EmbeddingModel {
    private final RestClient client;
    private final String path;
    private final String model;
    private final int dimensions;

    NvidiaEmbeddingModel(RestClient client, String path, String model, int dimensions) {
        this.client = client;
        this.path = path;
        this.model = model;
        this.dimensions = dimensions;
    }

    @Override
    public EmbeddingResponse call(EmbeddingRequest request) {
        return new EmbeddingResponse(embed(request.getInstructions(), "query"));
    }

    @Override
    public float[] embed(Document document) {
        return embed(List.of(document.getText()), "passage").getFirst().getOutput();
    }

    @Override
    public List<float[]> embed(List<Document> documents, EmbeddingOptions options, BatchingStrategy batchingStrategy) {
        List<float[]> vectors = new ArrayList<>(documents.size());
        for (List<Document> batch : batchingStrategy.batch(documents)) {
            List<String> passages = batch.stream().map(Document::getText).toList();
            embed(passages, "passage").forEach(result -> vectors.add(result.getOutput()));
        }
        return vectors;
    }

    @Override
    public int dimensions() {
        return dimensions;
    }

    private List<Embedding> embed(List<String> inputs, String inputType) {
        if (inputs.isEmpty()) {
            return List.of();
        }
        EmbeddingsResponse response = client.post().uri(path)
                .contentType(MediaType.APPLICATION_JSON)
                .body(new EmbeddingsRequest(model, inputs, inputType))
                .retrieve().body(EmbeddingsResponse.class);
        if (response == null || response.data() == null || response.data().size() != inputs.size()) {
            throw new IllegalStateException("NVIDIA embedding response count did not match the input count");
        }

        List<Vector> ordered = response.data().stream().sorted(Comparator.comparingInt(Vector::index)).toList();
        List<Embedding> embeddings = new ArrayList<>(ordered.size());
        for (int index = 0; index < ordered.size(); index++) {
            Vector vector = ordered.get(index);
            if (vector.index() != index || vector.embedding() == null || vector.embedding().length != dimensions) {
                throw new IllegalStateException("NVIDIA returned an invalid embedding for input " + index);
            }
            embeddings.add(new Embedding(vector.embedding(), index));
        }
        return embeddings;
    }

    private record EmbeddingsRequest(String model, List<String> input, @JsonProperty("input_type") String inputType) {}

    private record EmbeddingsResponse(List<Vector> data) {}

    private record Vector(int index, float[] embedding) {}
}
