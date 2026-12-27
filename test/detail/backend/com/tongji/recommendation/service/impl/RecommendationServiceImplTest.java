package com.tongji.recommendation.service.impl;

import com.tongji.counter.service.CounterReadService;
import com.tongji.knowpost.pojo.dto.KnowPostFeedCandidateDTO;
import com.tongji.knowpost.pojo.response.FeedItemResponse;
import com.tongji.knowpost.service.KnowPostFeedService;
import com.tongji.recommendation.api.dto.RecommendedFeedResponse;
import com.tongji.recommendation.service.RecommendationInterestService;
import com.tongji.relation.service.RelationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@Tag("unit")
@ExtendWith(MockitoExtension.class)
class RecommendationServiceImplTest {
    @Mock
    private KnowPostFeedService knowPostFeedService;
    @Mock
    private RelationService relationService;
    @Mock
    private CounterReadService counterReadService;
    @Mock
    private StringRedisTemplate redis;
    @Mock
    private ValueOperations<String, String> values;
    @Mock
    private RecommendationInterestService interestService;

    private RecommendationServiceImpl service;

    @BeforeEach
    void setUp() {
        service = new RecommendationServiceImpl(knowPostFeedService, relationService, counterReadService, redis, interestService);
        lenient().when(redis.opsForValue()).thenReturn(values);
    }

    @Test
    void reusesRankedSnapshotAndSkipsCardsThatBecomeUnavailable() {
        Map<String, String> snapshots = new HashMap<>();
        when(redis.opsForValue()).thenReturn(values);
        when(values.get(anyString())).thenAnswer(call -> snapshots.get(call.getArgument(0)));
        doAnswer(call -> {
            snapshots.put(call.getArgument(0), call.getArgument(1));
            return null;
        }).when(values).set(anyString(), anyString(), eq(Duration.ofMinutes(15)));

        List<Long> following = List.of(9L);
        when(relationService.following(88L, 200, 0)).thenReturn(following);
        when(knowPostFeedService.listPublicFeedCandidates(120, "free", List.of()))
                .thenReturn(List.of(candidate(3L, 8L), candidate(2L, 8L), candidate(1L, 9L)));
        when(knowPostFeedService.listPublicFeedCandidates(120, "free", following))
                .thenReturn(List.of(candidate(1L, 9L)));
        when(knowPostFeedService.listPublicFeedItemsByIds(List.of(1L, 3L), "free", 88L))
                .thenReturn(List.of(item(1L), item(3L)));
        when(knowPostFeedService.listPublicFeedItemsByIds(List.of(3L, 2L), "free", 88L))
                .thenReturn(List.of(item(2L)));

        RecommendedFeedResponse first = service.getRecommendedFeed(88L, 1, "free", null);
        assertThat(first.items()).extracting(FeedItemResponse::id).containsExactly("1");
        assertThat(first.nextCursor()).endsWith(":1");
        assertExpired(99L, "free", first.nextCursor());
        assertExpired(88L, "paid", first.nextCursor());

        RecommendedFeedResponse next = service.getRecommendedFeed(88L, 1, "free", first.nextCursor());
        assertThat(next.items()).extracting(FeedItemResponse::id).containsExactly("2");
        assertThat(next.nextCursor()).isNull();
        verify(relationService).following(88L, 200, 0);
        verify(interestService).getFavoriteTagWeights(88L);
    }

    @Test
    void recommendsRecentPopularPostsForUsersWithoutFollows() {
        when(knowPostFeedService.listPublicFeedCandidates(120, "paid", List.of()))
                .thenReturn(List.of(candidate(2L, 9L), candidate(1L, 8L)));
        when(counterReadService.getCountsBatch(eq("knowpost"), anyList(), eq(List.of("like", "fav"))))
                .thenReturn(Map.of("1", Map.of("like", 30L)));
        when(knowPostFeedService.listPublicFeedItemsByIds(List.of(1L, 2L), "paid", 88L))
                .thenReturn(List.of(item(1L), item(2L)));

        RecommendedFeedResponse response = service.getRecommendedFeed(88L, 20, "paid", null);
        assertThat(response.items()).extracting(FeedItemResponse::id).containsExactly("1", "2");
        assertThat(response.nextCursor()).isNull();
    }

    @Test
    void usesCurrentFavoriteTagsForEachFreshBatch() {
        when(knowPostFeedService.listPublicFeedCandidates(120, "free", List.of()))
                .thenReturn(List.of(new KnowPostFeedCandidateDTO(2L, 9L, Instant.EPOCH, List.of("数据库")),
                        new KnowPostFeedCandidateDTO(1L, 8L, Instant.EPOCH, List.of(" KAFKA ", "Kafka"))));
        when(interestService.getFavoriteTagWeights(88L))
                .thenReturn(Map.of(), Map.of("kafka", 1), Map.of());
        when(knowPostFeedService.listPublicFeedItemsByIds(List.of(2L, 1L), "free", 88L))
                .thenReturn(List.of(item(2L), item(1L)));
        when(knowPostFeedService.listPublicFeedItemsByIds(List.of(1L, 2L), "free", 88L))
                .thenReturn(List.of(item(1L), item(2L)));

        assertThat(service.getRecommendedFeed(88L, 20, "free", null).items())
                .extracting(FeedItemResponse::id).containsExactly("2", "1");
        assertThat(service.getRecommendedFeed(88L, 20, "free", null).items())
                .extracting(FeedItemResponse::id).containsExactly("1", "2");
        assertThat(service.getRecommendedFeed(88L, 20, "free", null).items())
                .extracting(FeedItemResponse::id).containsExactly("2", "1");
    }

    @Test
    void rejectsMalformedCursorAndEmptySnapshotAsGone() {
        assertThatThrownBy(() -> service.getRecommendedFeed(88L, 1, "free", "bad-cursor"))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        error -> assertThat(error.getStatusCode()).isEqualTo(HttpStatus.GONE));
        assertThatThrownBy(() -> service.getRecommendedFeed(88L, 1, "free", "batch-id:abc"))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        error -> assertThat(error.getStatusCode()).isEqualTo(HttpStatus.GONE));
        when(values.get(anyString())).thenReturn("");
        assertThatThrownBy(() -> service.getRecommendedFeed(88L, 1, "free", "batch-id:0"))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        error -> assertThat(error.getStatusCode()).isEqualTo(HttpStatus.GONE));
    }

    @Test
    void writesSnapshotEvenWhenFirstPageHasNoNextCursor() {
        when(knowPostFeedService.listPublicFeedCandidates(120, "paid", List.of()))
                .thenReturn(List.of(candidate(2L, 9L)));
        when(knowPostFeedService.listPublicFeedItemsByIds(List.of(2L), "paid", 88L))
                .thenReturn(List.of(item(2L)));

        RecommendedFeedResponse response = service.getRecommendedFeed(88L, 20, "paid", null);
        assertThat(response.items()).extracting(FeedItemResponse::id).containsExactly("2");
        assertThat(response.nextCursor()).isNull();
        verify(values).set(anyString(), eq("2"), eq(Duration.ofMinutes(15)));
    }

    private void assertExpired(long userId, String priceType, String cursor) {
        assertThatThrownBy(() -> service.getRecommendedFeed(userId, 1, priceType, cursor))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        error -> assertThat(error.getStatusCode()).isEqualTo(HttpStatus.GONE));
    }

    private KnowPostFeedCandidateDTO candidate(long id, long creatorId) {
        return new KnowPostFeedCandidateDTO(id, creatorId, Instant.EPOCH, List.of());
    }

    private FeedItemResponse item(long id) {
        return new FeedItemResponse(String.valueOf(id), "知文", null, null, List.of(), null, null, null,
                0L, 0L, false, false, null, false, null, null);
    }
}
