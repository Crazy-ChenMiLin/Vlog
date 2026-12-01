package com.tongji.market;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

@Data
@Component
@ConfigurationProperties(prefix = "market")
public class MarketProperties {
    private boolean enabled;
    private long minPriceFen = 100;
    private long maxPriceFen = 1_000_000;
    private boolean listingStatusEnabled;
    private String approvalGatewayUrl;
    private String approvalTemplateSlug;
    private String approvalSubmitKey;
    private String approvalCallbackSecret;
    private String frontendBaseUrl;
}
