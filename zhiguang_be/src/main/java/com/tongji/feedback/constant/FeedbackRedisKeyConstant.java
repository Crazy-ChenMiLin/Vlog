package com.tongji.feedback.constant;

import java.time.Duration;

/**
 * 反馈模块 Redis key 与限流常量。
 */
public final class FeedbackRedisKeyConstant {

    /** 每用户限流 key 前缀，完整 key：feedback:issue:{userId}:{bucket}。 */
    public static final String ISSUE_RATE_KEY_PREFIX = "feedback:issue:";

    /** 限流桶 TTL：key 带日期+小时，即使 TTL 设置失败，第二天也会自然换桶，不会永久限流。 */
    public static final Duration ISSUE_RATE_KEY_TTL = Duration.ofHours(3);

    private FeedbackRedisKeyConstant() {
    }
}
