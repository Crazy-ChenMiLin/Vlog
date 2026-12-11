package com.tongji.feedback;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 站内反馈 → GitHub Issue 的配置。
 * token 只放在服务端（Nacos/环境变量），前端永远拿不到。
 */
@Data
@Component
@ConfigurationProperties(prefix = "feedback")
public class FeedbackProperties {
    private boolean enabled;
    private String repo = "Crazy-ChenMiLin/Vlog";
    private String token;
    private String labels = "feedback";
    private int perHour = 5;
}
