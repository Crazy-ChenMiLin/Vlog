package com.tongji.market;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Set;

@Component
@RequiredArgsConstructor
class ApprovalGatewayClient {
    private final MarketProperties properties;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build();

    record Decision(long applicationId, String approvalId, String applicantId, String status,
                    String productId, String rejectReason) {}

    boolean isConfigured() {
        if (blank(properties.getApprovalSubmitKey()) || blank(properties.getApprovalCallbackSecret())
                || blank(properties.getApprovalGatewayUrl()) || blank(properties.getApprovalTemplateSlug())
                || !properties.getApprovalTemplateSlug().matches("[a-z][a-z0-9-]{1,49}")) return false;
        try {
            URI uri = URI.create(properties.getApprovalGatewayUrl());
            return "https".equals(uri.getScheme()) && uri.getHost() != null
                    && uri.getQuery() == null && uri.getFragment() == null;
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    String submit(String submission) throws Exception {
        if (blank(properties.getApprovalSubmitKey()) || blank(properties.getApprovalGatewayUrl())
                || blank(properties.getApprovalTemplateSlug())
                || !properties.getApprovalTemplateSlug().matches("[a-z][a-z0-9-]{1,49}")) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "审批网关尚未配置");
        }
        URI uri = URI.create(properties.getApprovalGatewayUrl().replaceFirst("/+$", "")
                + "/api/submit/" + properties.getApprovalTemplateSlug());
        if (!"https".equals(uri.getScheme()) || uri.getHost() == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "审批网关地址必须为 HTTPS");
        }
        HttpRequest request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(8))
                .header("Authorization", "Bearer " + properties.getApprovalSubmitKey())
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(submission)).build();
        HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() / 100 != 2) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "审批网关提交失败");
        }
        String id = json.readTree(response.body()).path("approval_id").asText();
        if (!id.matches("[a-f0-9-]{36}")) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "审批网关未返回审批单号");
        }
        return id;
    }

    Decision verify(String timestamp, String signature, byte[] body) {
        if (blank(properties.getApprovalCallbackSecret()) || blank(properties.getApprovalTemplateSlug())) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "审批验签尚未配置");
        }
        if (timestamp == null || !timestamp.matches("[0-9]{1,12}") || signature == null
                || !signature.matches("[a-fA-F0-9]{64}") || body.length > 32 * 1024
                || Math.abs(Instant.now().getEpochSecond() - Long.parseLong(timestamp)) > 300) {
            throw invalidSignature();
        }
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(properties.getApprovalCallbackSecret().getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            mac.update((timestamp + ".").getBytes(StandardCharsets.UTF_8));
            if (!MessageDigest.isEqual(mac.doFinal(body), HexFormat.of().parseHex(signature))) throw invalidSignature();
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("审批验签初始化失败", e);
        }
        try {
            JsonNode payload = json.readTree(body);
            String status = payload.path("status").asText();
            String approvalId = payload.path("approval_id").asText();
            long applicationId = Long.parseLong(payload.path("external_id").asText());
            if (!"approval.completed".equals(payload.path("event").asText())
                    || !properties.getApprovalTemplateSlug().equals(payload.path("template_slug").asText())
                    || !Set.of("approved", "rejected").contains(status) || applicationId <= 0
                    || !approvalId.matches("[a-f0-9-]{36}") || payload.path("event_id").asText().isBlank()) {
                throw invalidPayload();
            }
            JsonNode fields = payload.path("decision_fields");
            return new Decision(applicationId, approvalId, payload.path("applicant").path("id").asText(), status,
                    fields.path("nowpayProductId").asText(null), fields.path("rejectReason").asText(null));
        } catch (java.io.IOException | NumberFormatException e) {
            throw invalidPayload();
        }
    }

    private static boolean blank(String value) { return value == null || value.isBlank(); }

    private static ResponseStatusException invalidSignature() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "审批回调签名无效");
    }

    private static ResponseStatusException invalidPayload() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "审批回调数据无效");
    }
}
