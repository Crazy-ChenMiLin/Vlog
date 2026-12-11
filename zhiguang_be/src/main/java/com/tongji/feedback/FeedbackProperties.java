package com.tongji.feedback;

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

    /**
     * 兜底：容器环境变量存在但 Spring 未绑定成功时，直接从进程环境读取，避免静默失效。
     */
    @PostConstruct
    void normalize() {
        String envEnabled = System.getenv("FEEDBACK_ENABLED");
        if (!enabled && "true".equalsIgnoreCase(envEnabled)) {
            enabled = true;
        }
        if (token == null || token.isBlank()) {
            token = System.getenv("FEEDBACK_GITHUB_TOKEN");
        }
        String envRepo = System.getenv("FEEDBACK_REPO");
        if (envRepo != null && !envRepo.isBlank()) {
            repo = envRepo;
        }
        String envLabels = System.getenv("FEEDBACK_LABELS");
        if (envLabels != null && !envLabels.isBlank()) {
            labels = envLabels;
        }
        log.info("feedback config: enabled={} repo={} tokenSet={} labels={} perHour={}",
                enabled, repo, token != null && !token.isBlank(), labels, perHour);
    }
}
