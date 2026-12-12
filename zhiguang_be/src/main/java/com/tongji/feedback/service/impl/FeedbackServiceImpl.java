package com.tongji.feedback.service.impl;

import com.tongji.feedback.api.dto.FeedbackCreateRequest;
import com.tongji.feedback.api.dto.FeedbackCreateResponse;
import com.tongji.feedback.constant.FeedbackRedisKeyConstant;
import com.tongji.feedback.enums.FeedbackKindEnum;
import com.tongji.feedback.external.GitHubIssueClient;
import com.tongji.feedback.config.FeedbackProperties;
import com.tongji.feedback.service.FeedbackService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.LocalDateTime;

/**
 * 站内反馈业务实现：限流、拼 issue 正文、调 GitHub。
 */
@Service
@RequiredArgsConstructor
public class FeedbackServiceImpl implements FeedbackService {

    private final GitHubIssueClient client;
    private final FeedbackProperties properties;
    private final StringRedisTemplate redis;

    @Override
    public FeedbackCreateResponse createIssue(FeedbackCreateRequest request, long userId) {
        if (!client.isConfigured()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "反馈通道尚未配置");
        }
        checkRateLimit(userId);

        FeedbackKindEnum kind = FeedbackKindEnum.of(request.kind());
        var created = client.create("[" + kind.getGithubLabel() + "] " + request.title().trim(),
                buildIssueBody(request, userId, kind));
        return new FeedbackCreateResponse(created.number(), created.url());
    }

    /**
     * 每用户限流：按「日期+小时」分桶计数。
     * <p>
     * key 带日期+小时：即使 TTL 设置失败，第二天也会自然换桶，不会永久限流。
     * 必须用同一个时间快照，否则跨午夜会拼出前一日的桶。
     */
    private void checkRateLimit(long userId) {
        String bucket = bucketOf(LocalDateTime.now());
        String key = FeedbackRedisKeyConstant.ISSUE_RATE_KEY_PREFIX + userId + ":" + bucket;
        Long used = redis.opsForValue().increment(key);
        if (used != null && used >= 1) {
            // expire 可能失败（连接抖动），所以每次都检查 TTL，缺失就补设
            Long ttl = redis.getExpire(key);
            if (used == 1L || ttl == null || ttl < 0) {
                redis.expire(key, FeedbackRedisKeyConstant.ISSUE_RATE_KEY_TTL);
            }
        }
        if (used != null && used > properties.getPerHour()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "反馈提交过于频繁，请稍后再试");
        }
    }

    private String buildIssueBody(FeedbackCreateRequest request, long userId, FeedbackKindEnum kind) {
        StringBuilder body = new StringBuilder();
        body.append("### 来自站内反馈\n\n");
        body.append(request.body().trim()).append("\n\n");
        // 单独成节：AI 读到的是「问题 + 期望 + 复现」，验收标准更明确，自动修复成功率更高
        appendSection(body, "期望行为", request.expectation());
        appendSection(body, "复现步骤", request.steps());
        body.append("---\n");
        body.append("- 用户 ID: ").append(userId).append('\n');
        body.append("- 类型: ").append(kind.getKind()).append('\n');
        if (request.pageUrl() != null && !request.pageUrl().isBlank()) {
            body.append("- 页面: ").append(request.pageUrl().trim()).append('\n');
        }
        body.append("- 时间: ").append(LocalDateTime.now()).append('\n');
        return body.toString();
    }

    private void appendSection(StringBuilder body, String heading, String content) {
        if (content == null || content.isBlank()) {
            return;
        }
        body.append("### ").append(heading).append("\n\n");
        body.append(content.trim()).append("\n\n");
    }

    static String bucketOf(LocalDateTime at) {
        return at.toLocalDate() + "T" + at.getHour();
    }
}
