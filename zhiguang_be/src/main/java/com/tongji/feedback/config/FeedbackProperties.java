package com.tongji.feedback.config;

import jakarta.annotation.PostConstruct;
import lombok.Data;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 站内反馈 → GitHub Issue 的配置。
 * token 只放在服务端（Nacos/环境变量），前端永远拿不到。
 */
@Slf4j
@Data
@Component
@ConfigurationProperties(prefix = "feedback")
public class FeedbackProperties {
    private boolean enabled;
    private String repo = "Crazy-ChenMiLin/Vlog";
    private String token;
    private String labels = "feedback";
    private int perHour = 5;

    /** 启动时打印生效配置（不含 token 本身），便于排查「通道未配置」。 */
    @PostConstruct
    void logConfig() {
        log.info("feedback config: enabled={} repo={} tokenSet={} labels={} perHour={}",
                enabled, repo, token != null && !token.isBlank(), labels, perHour);
    }
}
