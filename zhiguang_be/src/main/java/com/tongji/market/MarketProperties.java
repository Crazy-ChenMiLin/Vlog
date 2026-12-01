package com.tongji.market;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.util.Set;

@Data
@Component
@ConfigurationProperties(prefix = "market")
public class MarketProperties {
    private boolean enabled;
    private boolean listingStatusEnabled;
    private String approvalGatewayUrl;
    private String approvalTemplateSlug;
    private String approvalSubmitKey;
    private String approvalCallbackSecret;
    private String frontendBaseUrl;
    private Set<Long> administratorIds = Set.of();
}
