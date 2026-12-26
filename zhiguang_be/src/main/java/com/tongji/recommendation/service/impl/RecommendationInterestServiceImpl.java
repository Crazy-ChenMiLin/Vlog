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
import java.util.ArrayList;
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
            List<Long> favoriteIds = new ArrayList<>();
            int offset = 0;
            while (favoriteIds.size() < FAVORITE_INDEX_LIMIT) {
                Set<String> indexedIds = redis.opsForZSet().reverseRangeByScore(FAVORITE_INDEX_KEY_PREFIX + userId,
                        cutoff, Double.POSITIVE_INFINITY, offset, FAVORITE_INDEX_LIMIT);
                if (indexedIds == null || indexedIds.isEmpty()) break;
                offset += indexedIds.size();
                // ZSET 内容来自事件参数，读取侧只接受纯数字 ID，避免构造异常 bitmap key 或解析失败。
                List<String> validIds = indexedIds.stream().filter(id -> id != null && id.matches("\\d+")).toList();
                if (validIds.isEmpty()) {
                    if (indexedIds.size() < FAVORITE_INDEX_LIMIT) break;
                    continue;
                }
                // 事件只标记近期操作，收藏位图决定当前状态；失效条目被过滤后继续往后补，避免有效标签被压缩。
                List<Long> batchFavoriteIds = counterReadService
                        .listFavedEntityIds("knowpost", validIds, userId)
                        .stream().map(Long::valueOf).toList();
                for (Long id : batchFavoriteIds) {
                    if (favoriteIds.size() >= FAVORITE_INDEX_LIMIT) break;
                    favoriteIds.add(id);
                }
                if (indexedIds.size() < FAVORITE_INDEX_LIMIT) break;
            }
            if (favoriteIds.isEmpty()) return Map.of();
            return RecommendationTagEvaluator.getTagWeights(knowPostFeedService.getPublicFeedTagsByIds(favoriteIds).values());
        } catch (RuntimeException e) {
            // Redis/计数/解析异常都不能拖垮推荐首屏，降级为无标签权重。
            log.warn("推荐收藏标签读取失败，userId={}", userId, e);
            return Map.of();
        }
    }
}
