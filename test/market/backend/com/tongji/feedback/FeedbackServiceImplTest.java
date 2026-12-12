package com.tongji.feedback;

import com.tongji.feedback.api.dto.FeedbackCreateRequest;
import com.tongji.feedback.config.FeedbackProperties;
import com.tongji.feedback.external.GitHubIssueClient;
import com.tongji.feedback.service.impl.FeedbackServiceImpl;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

/**
 * 反馈限流与 issue 组装逻辑（重构后逻辑在 FeedbackServiceImpl，原 FeedbackControllerTest 已适配迁移）。
 */
@Tag("unit")
class FeedbackServiceImplTest {

    private final GitHubIssueClient client = mock(GitHubIssueClient.class);
    private final FeedbackProperties properties = new FeedbackProperties();
    private final StringRedisTemplate redis = mock(StringRedisTemplate.class);

    private FeedbackServiceImpl service() {
        properties.setPerHour(2);
        return new FeedbackServiceImpl(client, properties, redis);
    }

    @SuppressWarnings("unchecked")
    private void stubRedis(long value) {
        ValueOperations<String, String> ops = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(ops);
        when(ops.increment(anyString())).thenReturn(value);
        when(redis.expire(anyString(), any(Duration.class))).thenReturn(true);
        when(redis.getExpire(anyString())).thenReturn(3600L);
    }

    @Test
    void bucketUsesSingleTimestampAcrossMidnight() {
        var beforeMidnight = java.time.LocalDateTime.of(2026, 12, 11, 23, 59, 59);
        var afterMidnight = java.time.LocalDateTime.of(2026, 12, 12, 0, 0, 1);
        assertThat(FeedbackServiceImpl.bucketOf(beforeMidnight)).isEqualTo("2026-12-11T23");
        assertThat(FeedbackServiceImpl.bucketOf(afterMidnight)).isEqualTo("2026-12-12T0");
    }

    @Test
    void rejectsWhenNotConfigured() {
        when(client.isConfigured()).thenReturn(false);
        var req = new FeedbackCreateRequest("标题至少四字", "这里是一段足够长的描述内容", "bug", null);
        assertThatThrownBy(() -> service().createIssue(req, 42L))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("尚未配置");
    }

    @Test
    void rateLimitsWhenQuotaExceeded() {
        when(client.isConfigured()).thenReturn(true);
        stubRedis(3L); // 超过 perHour=2
        var req = new FeedbackCreateRequest("标题至少四字", "这里是一段足够长的描述内容", "bug", null);
        assertThatThrownBy(() -> service().createIssue(req, 42L))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("过于频繁");
    }

    @Test
    void createsIssueWithMappedLabel() {
        when(client.isConfigured()).thenReturn(true);
        stubRedis(1L);
        when(client.create(anyString(), anyString()))
                .thenReturn(new GitHubIssueClient.Created(7, "https://github.com/x/y/issues/7"));

        var req = new FeedbackCreateRequest("页面打不开", "点了之后一直白屏，刷新也没用", "feature", "/post/1");
        var resp = service().createIssue(req, 42L);

        verify(client).create(contains("[enhancement] 页面打不开"), contains("/post/1"));
        assertThat(resp.number()).isEqualTo(7);
    }
}
