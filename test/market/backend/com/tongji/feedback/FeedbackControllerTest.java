package com.tongji.feedback;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

@Tag("unit")
class FeedbackControllerTest {

    private final GitHubIssueClient client = mock(GitHubIssueClient.class);
    private final FeedbackProperties properties = new FeedbackProperties();
    private final StringRedisTemplate redis = mock(StringRedisTemplate.class);

    private FeedbackController controller() {
        properties.setPerHour(2);
        return new FeedbackController(client, properties, redis);
    }

    @SuppressWarnings("unchecked")
    private void stubRedis(long value) {
        ValueOperations<String, String> ops = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(ops);
        when(ops.increment(anyString())).thenReturn(value);
        when(redis.expire(anyString(), any(Duration.class))).thenReturn(true);
        when(redis.getExpire(anyString())).thenReturn(3600L);
    }

    private Jwt jwt() {
        return Jwt.withTokenValue("t").header("alg", "none").subject("42").build();
    }

    @Test
    void bucketUsesSingleTimestampAcrossMidnight() {
        var beforeMidnight = java.time.LocalDateTime.of(2026, 12, 11, 23, 59, 59);
        var afterMidnight = java.time.LocalDateTime.of(2026, 12, 12, 0, 0, 1);
        org.assertj.core.api.Assertions.assertThat(FeedbackController.bucketOf(beforeMidnight)).isEqualTo("2026-12-11T23");
        org.assertj.core.api.Assertions.assertThat(FeedbackController.bucketOf(afterMidnight)).isEqualTo("2026-12-12T0");
    }

    @Test
    void rejectsWhenNotConfigured() {
        when(client.isConfigured()).thenReturn(false);
        var req = new FeedbackController.CreateRequest("标题至少四字", "这里是一段足够长的描述内容", "bug", null);
        assertThatThrownBy(() -> controller().create(req, jwt()))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("尚未配置");
    }

    @Test
    void rateLimitsWhenQuotaExceeded() {
        when(client.isConfigured()).thenReturn(true);
        stubRedis(3L); // 超过 perHour=2
        var req = new FeedbackController.CreateRequest("标题至少四字", "这里是一段足够长的描述内容", "bug", null);
        assertThatThrownBy(() -> controller().create(req, jwt()))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("过于频繁");
    }

    @Test
    void createsIssueWithMappedLabel() {
        when(client.isConfigured()).thenReturn(true);
        stubRedis(1L);
        when(client.create(anyString(), anyString())).thenReturn(new GitHubIssueClient.Created(7, "https://github.com/x/y/issues/7"));

        var req = new FeedbackController.CreateRequest("页面打不开", "点了之后一直白屏，刷新也没用", "feature", "/post/1");
        var resp = controller().create(req, jwt());

        verify(client).create(contains("[enhancement] 页面打不开"), contains("/post/1"));
        org.assertj.core.api.Assertions.assertThat(resp.number()).isEqualTo(7);
    }
}
