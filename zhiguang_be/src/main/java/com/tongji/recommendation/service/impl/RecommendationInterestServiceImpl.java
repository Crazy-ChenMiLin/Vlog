package com.tongji.recommendation.service.impl;

import com.tongji.counter.service.CounterReadService;
import com.tongji.knowpost.service.KnowPostFeedService;
import com.tongji.recommendation.evaluator.RecommendationTagEvaluator;
import com.tongji.recommendation.service.RecommendationInterestService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.tongji.recommendation.constant.RecommendationConstant.FAVORITE_INDEX_KEY_PREFIX;
import static com.tongji.recommendation.constant.RecommendationConstant.FAVORITE_INDEX_LIMIT;
import static com.tongji.recommendation.constant.RecommendationConstant.FAVORITE_LOOKBACK;

@Service
@RequiredArgsConstructor
@Slf4j
public class RecommendationInterestServiceImpl implements RecommendationInterestService {
    private static final DefaultRedisScript<Long> RECORD_FAVORITE_CHANGE = new DefaultRedisScript<>("""
            local now = tonumber(ARGV[2])
            local ttl = tonumber(ARGV[4])
            redis.call('ZADD', KEYS[1], 'GT', now, ARGV[1])
            redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - ttl * 1000)
            redis.call('ZREMRANGEBYRANK', KEYS[1], 0, -tonumber(ARGV[3]) - 1)
            redis.call('EXPIRE', KEYS[1], ttl)
            return 1
            """, Long.class);

    private final StringRedisTemplate redis;
    private final CounterReadService counterReadService;
    private final KnowPostFeedService knowPostFeedService;

    @Override
    public void recordFavoriteChange(long userId, long postId) {
        try {
            redis.execute(RECORD_FAVORITE_CHANGE, List.of(FAVORITE_INDEX_KEY_PREFIX + userId),
                    Long.toString(postId), Long.toString(System.currentTimeMillis()),
                    Integer.toString(FAVORITE_INDEX_LIMIT), Long.toString(FAVORITE_LOOKBACK.toSeconds()));
        } catch (DataAccessException e) {
            log.warn("推荐收藏索引写入失败，userId={}", userId, e);
        }
    }

    @Override
    public Map<String, Integer> getFavoriteTagWeights(long userId) {
        try {
            long cutoff = Instant.now().minus(FAVORITE_LOOKBACK).toEpochMilli();
            Set<String> indexedIds = redis.opsForZSet().reverseRangeByScore(FAVORITE_INDEX_KEY_PREFIX + userId,
                    cutoff, Double.POSITIVE_INFINITY, 0, FAVORITE_INDEX_LIMIT);
            if (indexedIds == null || indexedIds.isEmpty()) return Map.of();

            // 事件只标记近期操作，收藏位图决定当前状态，避免乱序事件覆盖更新的收藏状态。
            List<Long> favoriteIds = counterReadService.listFavedEntityIds("knowpost", List.copyOf(indexedIds), userId)
                    .stream().map(Long::valueOf).toList();
            if (favoriteIds.isEmpty()) return Map.of();
            return RecommendationTagEvaluator.getTagWeights(knowPostFeedService.getPublicFeedTagsByIds(favoriteIds).values());
        } catch (DataAccessException e) {
            log.warn("推荐收藏标签读取失败，userId={}", userId, e);
            return Map.of();
        }
    }
}
