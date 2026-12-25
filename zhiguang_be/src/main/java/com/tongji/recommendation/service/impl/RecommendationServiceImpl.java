package com.tongji.recommendation.service.impl;

import com.tongji.counter.service.CounterReadService;
import com.tongji.knowpost.pojo.dto.KnowPostFeedCandidateDTO;
import com.tongji.knowpost.pojo.response.FeedItemResponse;
import com.tongji.knowpost.service.KnowPostFeedService;
import com.tongji.recommendation.api.dto.RecommendedFeedResponse;
import com.tongji.recommendation.evaluator.RecommendationTagEvaluator;
import com.tongji.recommendation.service.RecommendationInterestService;
import com.tongji.recommendation.service.RecommendationService;
import com.tongji.relation.service.RelationService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import static com.tongji.recommendation.constant.RecommendationConstant.*;

@Service
@RequiredArgsConstructor
public class RecommendationServiceImpl implements RecommendationService {
    private final KnowPostFeedService knowPostFeedService;
    private final RelationService relationService;
    private final CounterReadService counterReadService;
    private final StringRedisTemplate redis;
    private final RecommendationInterestService interestService;

    private record RankedFeedCandidateDTO(KnowPostFeedCandidateDTO candidate, double score) {}

    @Override
    public RecommendedFeedResponse getRecommendedFeed(long userId, int size, String priceType, String cursor) {
        int pageSize = Math.min(Math.max(size, 1), 50);
        String[] cursorParts = cursor == null ? null : cursor.split(":", 2);
        String batchId = cursorParts == null ? UUID.randomUUID().toString() : cursorParts[0];
        int offset = cursorParts == null ? 0 : Integer.parseInt(cursorParts[1]);
        String key = SNAPSHOT_KEY_PREFIX + userId + ":" + priceType + ":" + pageSize + ":" + batchId;
        List<Long> orderedIds = cursorParts == null ? rankCandidates(userId, priceType) : getSnapshotIds(key);

        List<FeedItemResponse> items = new ArrayList<>(pageSize + 1);
        for (int start = offset; start < orderedIds.size();) {
            int end = Math.min(start + pageSize + 1 - items.size(), orderedIds.size());
            List<Long> batch = orderedIds.subList(start, end);
            items.addAll(knowPostFeedService.listPublicFeedItemsByIds(batch, priceType, userId));
            if (items.size() > pageSize) {
                long nextId = Long.parseLong(items.removeLast().id());
                int nextOffset = start + batch.indexOf(nextId);
                if (cursorParts == null) {
                    String snapshot = orderedIds.stream().map(String::valueOf).collect(Collectors.joining(","));
                    redis.opsForValue().set(key, snapshot, SNAPSHOT_TTL);
                }
                return new RecommendedFeedResponse(items, batchId + ":" + nextOffset);
            }
            start = end;
        }
        return new RecommendedFeedResponse(items, null);
    }

    private List<Long> getSnapshotIds(String key) {
        String snapshot = redis.opsForValue().get(key);
        if (snapshot == null) {
            throw new ResponseStatusException(HttpStatus.GONE, "推荐已过期，请重新加载");
        }
        return Arrays.stream(snapshot.split(",")).map(Long::valueOf).toList();
    }

    private List<Long> rankCandidates(long userId, String priceType) {
        List<Long> following = relationService.following(userId, FOLLOWING_LIMIT, 0);
        Set<Long> followedAuthors = new HashSet<>(following);
        Map<Long, KnowPostFeedCandidateDTO> candidates = new HashMap<>();
        knowPostFeedService.listPublicFeedCandidates(CANDIDATE_LIMIT, priceType, List.of())
                .forEach(candidate -> candidates.put(candidate.id(), candidate));
        if (!following.isEmpty()) {
            knowPostFeedService.listPublicFeedCandidates(CANDIDATE_LIMIT, priceType, following)
                    .forEach(candidate -> candidates.putIfAbsent(candidate.id(), candidate));
        }
        if (candidates.isEmpty()) return List.of();

        List<String> ids = candidates.keySet().stream().map(String::valueOf).toList();
        Map<String, Map<String, Long>> counts = counterReadService.getCountsBatch("knowpost", ids, POPULARITY_METRICS);
        Map<String, Integer> tagWeights = interestService.getFavoriteTagWeights(userId);
        Instant now = Instant.now();
        return candidates.values().stream()
                .map(candidate -> new RankedFeedCandidateDTO(candidate,
                        scoreCandidate(candidate, followedAuthors, counts, tagWeights, now)))
                .sorted(Comparator.comparingDouble(RankedFeedCandidateDTO::score).reversed()
                        .thenComparing(ranked -> ranked.candidate().publishTime(), Comparator.nullsLast(Comparator.reverseOrder()))
                        .thenComparing(ranked -> ranked.candidate().id(), Comparator.reverseOrder()))
                .map(ranked -> ranked.candidate().id())
                .toList();
    }

    private double scoreCandidate(KnowPostFeedCandidateDTO candidate, Set<Long> followedAuthors,
                                  Map<String, Map<String, Long>> counts, Map<String, Integer> tagWeights, Instant now) {
        Map<String, Long> metrics = counts.getOrDefault(candidate.id().toString(), Map.of());
        long likes = Math.max(0L, metrics.getOrDefault("like", 0L));
        long favorites = Math.max(0L, metrics.getOrDefault("fav", 0L));
        double popularity = Math.log1p(likes + FAVORITE_POPULARITY_WEIGHT * favorites);
        Instant published = candidate.publishTime();
        double ageDays = published == null ? Double.POSITIVE_INFINITY
                : Math.max(0, Duration.between(published, now).toHours()) / 24.0;
        double freshness = FRESHNESS_WEIGHT / (1 + ageDays);
        double tagAffinity = RecommendationTagEvaluator.scoreTagAffinity(candidate.tags(), tagWeights);
        return popularity + freshness + tagAffinity + (followedAuthors.contains(candidate.creatorId()) ? FOLLOWING_BOOST : 0);
    }
}
