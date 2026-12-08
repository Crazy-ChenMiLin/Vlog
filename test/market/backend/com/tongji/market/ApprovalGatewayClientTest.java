package com.tongji.market;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.HexFormat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@Tag("unit")
class ApprovalGatewayClientTest {
    @Test
    void verifiesTheRawBodyAndUsesTheApproversProductId() throws Exception {
        var properties = new MarketProperties();
        properties.setApprovalTemplateSlug("post-sale");
        properties.setApprovalCallbackSecret("test-only-signing-secret");
        var gateway = new ApprovalGatewayClient(properties, new ObjectMapper());
        String timestamp = Long.toString(Instant.now().getEpochSecond());
        String raw = """
                {"event":"approval.completed","event_id":"event-1","template_slug":"post-sale",
                 "external_id":"42","approval_id":"00000000-0000-4000-8000-000000000000",
                 "applicant":{"id":"7"},"status":"approved","decision_fields":{"nowpayProductId":"np_d_123"}}
                """;
        var key = new SecretKeySpec(properties.getApprovalCallbackSecret().getBytes(StandardCharsets.UTF_8), "HmacSHA256");
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(key);
        String signature = HexFormat.of().formatHex(mac.doFinal((timestamp + "." + raw).getBytes(StandardCharsets.UTF_8)));

        var result = gateway.verify(timestamp, signature, raw.getBytes(StandardCharsets.UTF_8));

        assertThat(result.applicationId()).isEqualTo(42);
        assertThat(result.applicantId()).isEqualTo("7");
        assertThat(result.productId()).isEqualTo("np_d_123");
        assertThatThrownBy(() -> gateway.verify(timestamp, signature, raw.trim().getBytes(StandardCharsets.UTF_8)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("401");
    }
}
