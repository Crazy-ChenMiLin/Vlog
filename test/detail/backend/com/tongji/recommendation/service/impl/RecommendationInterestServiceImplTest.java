package com.tongji.recommendation.service.impl;

import com.tongji.counter.service.CounterReadService;
import com.tongji.knowpost.service.KnowPostFeedService;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.redis.RedisConnectionFailureException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ZSetOperations;
import org.springframework.data.redis.core.script.RedisScript;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@Tag("unit")
@ExtendWith(MockitoExtension.class)
class RecommendationInterestServiceImplTest {
    @Mock
    private StringRedisTemplate redis;
    @Mock
    private ZSetOperations<String, String> index;
    @Mock
    private CounterReadService counterReadService;
    @Mock
    private KnowPostFeedService knowPostFeedService;

    @Test
    void recordsOneBoundedIndexWriteForEachChange() {
        var service = new RecommendationInterestServiceImpl(redis, counterReadService, knowPostFeedService);
        service.recordFavoriteChange(88L, 11L);

        verify(redis).execute(any(RedisScript.class), eq(List.of("feed:favorite-interest:88")),
                eq("11"), anyString(), eq("50"), eq("2592000"));
    }

    @Test
    void usesCurrentPublicFavoritesAndKeepsWeightsFromOtherPostsAfterCancellation() {
        var service = new RecommendationInterestServiceImpl(redis, counterReadService, knowPostFeedService);
        List<String> indexed = List.of("11", "12", "13", "14");
        when(redis.opsForZSet()).thenReturn(index);
        when(index.reverseRangeByScore(eq("feed:favorite-interest:88"), anyDouble(),
                eq(Double.POSITIVE_INFINITY), eq(0L), eq(50L))).thenReturn(new LinkedHashSet<>(indexed));
        when(counterReadService.listFavedEntityIds("knowpost", indexed, 88L))
                .thenReturn(List.of("11", "12", "13"), List.of("12", "13"));
        when(knowPostFeedService.getPublicFeedTagsByIds(List.of(11L, 12L, 13L)))
                .thenReturn(Map.of(11L, List.of("Kafka", " KAFKA "), 12L, List.of("Kafka", "Redis")));
        when(knowPostFeedService.getPublicFeedTagsByIds(List.of(12L, 13L)))
                .thenReturn(Map.of(12L, List.of("Kafka", "Redis")));

        assertThat(service.getFavoriteTagWeights(88L)).containsExactlyInAnyOrderEntriesOf(Map.of("kafka", 2, "redis", 1));
        assertThat(service.getFavoriteTagWeights(88L)).containsExactlyInAnyOrderEntriesOf(Map.of("kafka", 1, "redis", 1));
    }

    @Test
    void ignoresNonNumericFavoriteIndexEntriesAndNeverFailsRecommendation() {
        var service = new RecommendationInterestServiceImpl(redis, counterReadService, knowPostFeedService);
        when(redis.opsForZSet()).thenReturn(index);
        when(index.reverseRangeByScore(eq("feed:favorite-interest:88"), anyDouble(),
                eq(Double.POSITIVE_INFINITY), eq(0L), eq(50L))).thenReturn(new LinkedHashSet<>(List.of("not-a-number")));
        assertThat(service.getFavoriteTagWeights(88L)).isEmpty();
        org.mockito.Mockito.verifyNoInteractions(counterReadService, knowPostFeedService);
    }

    @Test
    void keepsFavoriteWritesAndRecommendationAvailableWhenTheIndexFails() {
        var service = new RecommendationInterestServiceImpl(redis, counterReadService, knowPostFeedService);
        var outage = new RedisConnectionFailureException("Redis unavailable");
        when(redis.execute(any(RedisScript.class), eq(List.of("feed:favorite-interest:88")),
                eq("11"), anyString(), eq("50"), eq("2592000"))).thenThrow(outage);
        when(redis.opsForZSet()).thenThrow(outage);

        assertThatCode(() -> service.recordFavoriteChange(88L, 11L)).doesNotThrowAnyException();
        assertThat(service.getFavoriteTagWeights(88L)).isEmpty();
    }
}
