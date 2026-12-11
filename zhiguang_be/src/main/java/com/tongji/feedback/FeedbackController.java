package com.tongji.feedback;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * 站内反馈：直接创建 GitHub issue。
 * 需要登录；每用户每小时限流，避免刷爆仓库。
 */
@RestController
@RequestMapping("/api/v1/feedback")
public class FeedbackController {
    private final GitHubIssueClient client;
    private final FeedbackProperties properties;
    private final StringRedisTemplate redis;

    public FeedbackController(GitHubIssueClient client, FeedbackProperties properties, StringRedisTemplate redis) {
        this.client = client;
        this.properties = properties;
        this.redis = redis;
    }

    public record CreateRequest(
            @NotBlank @Size(min = 4, max = 120) String title,
            @NotBlank @Size(min = 10, max = 4000) String body,
            @Pattern(regexp = "bug|feature|other") String kind,
            @Size(max = 500) String pageUrl) {}

    public record CreateResponse(int number, String url) {}

    @PostMapping("/issues")
    public CreateResponse create(@Valid @RequestBody CreateRequest request,
                                 @AuthenticationPrincipal Jwt jwt) {
        if (!client.isConfigured()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "反馈通道尚未配置");
        }
        long userId = Long.parseLong(jwt.getSubject());

        // key 带日期+小时：即使 TTL 设置失败，第二天也会自然换桶，不会永久限流。
        // 必须用同一个时间快照，否则跨午夜会拼出前一日的桶。
        String bucket = bucketOf(LocalDateTime.now());
        String key = "feedback:issue:" + userId + ":" + bucket;
        Long used = redis.opsForValue().increment(key);
        if (used != null && used >= 1) {
            // expire 可能失败（连接抖动），所以每次都检查 TTL，缺失就补设
            Long ttl = redis.getExpire(key);
            if (used == 1L || ttl == null || ttl < 0) {
                redis.expire(key, Duration.ofHours(3));
            }
        }
        if (used != null && used > properties.getPerHour()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "反馈提交过于频繁，请稍后再试");
        }

        String kind = request.kind() == null ? "other" : request.kind();
        String label = switch (kind) {
            case "bug" -> "bug";
            case "feature" -> "enhancement";
            default -> "feedback";
        };

        StringBuilder body = new StringBuilder();
        body.append("### 来自站内反馈\n\n");
        body.append(request.body().trim()).append("\n\n");
        body.append("---\n");
        body.append("- 用户 ID: ").append(userId).append('\n');
        body.append("- 类型: ").append(kind).append('\n');
        if (request.pageUrl() != null && !request.pageUrl().isBlank()) {
            body.append("- 页面: ").append(request.pageUrl().trim()).append('\n');
        }
        body.append("- 时间: ").append(LocalDateTime.now()).append('\n');

        var created = client.create("[" + label + "] " + request.title().trim(), body.toString());
        return new CreateResponse(created.number(), created.url());
    }

    static String bucketOf(LocalDateTime at) {
        return at.toLocalDate() + "T" + at.getHour();
    }
}
