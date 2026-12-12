package com.tongji.feedback.external;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.feedback.config.FeedbackProperties;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 调用 GitHub REST API 创建 issue（服务端持有 token）。
 */
@Component
@RequiredArgsConstructor
public class GitHubIssueClient {
    private final FeedbackProperties properties;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

    public boolean isConfigured() {
        return properties.isEnabled()
                && properties.getToken() != null && !properties.getToken().isBlank()
                && properties.getRepo() != null && properties.getRepo().matches("[\\w.-]+/[\\w.-]+");
    }

    public record Created(int number, String url) {}

    public Created create(String title, String body) {
        if (!isConfigured()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "反馈通道尚未配置");
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("title", title);
        payload.put("body", body);
        List<String> labels = new ArrayList<>();
        for (String label : properties.getLabels().split(",")) {
            if (!label.isBlank()) labels.add(label.trim());
        }
        if (!labels.isEmpty()) payload.put("labels", labels);

        String endpoint = "https://api.github.com/repos/" + properties.getRepo() + "/issues";
        HttpRequest request;
        try {
            request = HttpRequest.newBuilder(URI.create(endpoint))
                    .timeout(Duration.ofSeconds(10))
                    .header("Accept", "application/vnd.github+json")
                    .header("Authorization", "Bearer " + properties.getToken())
                    .header("X-GitHub-Api-Version", "2022-11-28")
                    .header("User-Agent", "zhiguang-feedback")
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(payload), StandardCharsets.UTF_8))
                    .build();
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "构造请求失败", e);
        }

        try {
            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() / 100 != 2) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                        "GitHub 返回 " + response.statusCode());
            }
            JsonNode node = json.readTree(response.body());
            return new Created(node.path("number").asInt(), node.path("html_url").asText());
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "创建 issue 失败", e);
        }
    }
}
