package com.tongji.recommendation.service.impl;

import com.tongji.counter.service.CounterReadService;
import com.tongji.knowpost.pojo.dto.KnowPostFeedCandidateDTO;
import com.tongji.knowpost.pojo.response.FeedItemResponse;
import com.tongji.knowpost.service.KnowPostFeedService;
import com.tongji.recommendation.api.dto.RecommendedFeedResponse;
import com.tongji.recommendation.evaluator.RecommendationDetailEvaluator;
import com.tongji.recommendation.evaluator.RecommendationTagEvaluator;
import com.tongji.recommendation.service.RecommendationInterestService;
import com.tongji.recommendation.service.RecommendationService;
import com.tongji.relation.service.RelationService;
import com.tongji.search.service.SearchService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import static com.tongji.recommendation.constant.RecommendationConstant.*;

@Service
@RequiredArgsConstructor
@Slf4j
public class RecommendationServiceImpl implements RecommendationService {
    private static final Pattern RELATED_CURSOR = Pattern.compile(CURSOR_PATTERN);
    private static final Comparator<RankedFeedCandidateDTO> RANK_ORDER =
            Comparator.comparingDouble(RankedFeedCandidateDTO::score).reversed()
                    .thenComparing(ranked -> ranked.candidate().publishTime(), Comparator.nullsLast(Comparator.reverseOrder()))
                    .thenComparing(ranked -> ranked.candidate().id(), Comparator.reverseOrder());

    private final KnowPostFeedService knowPostFeedService;
    private final RelationService relationService;
    private final CounterReadService counterReadService;
    private final StringRedisTemplate redis;
    private final RecommendationInterestService interestService;
    private final SearchService searchService;

    private record RankedFeedCandidateDTO(KnowPostFeedCandidateDTO candidate, double score) {}

    private record ParsedCursorDTO(String batchId, int offset) {}

    private ResponseStatusException invalidCursor() {
        return new ResponseStatusException(HttpStatus.GONE, "推荐已过期，请重新加载");
    }

    @Override
    public RecommendedFeedResponse getRecommendedFeed(long userId, int size, String priceType, String cursor) {
        int pageSize = Math.min(Math.max(size, 1), 50);
        return getFeed(userId, pageSize, priceType, parseCursor(cursor),
                SNAPSHOT_KEY_PREFIX + userId + ":" + priceType + ":" + pageSize + ":",
                () -> rankCandidates(userId, priceType));
    }

    @Override
    public RecommendedFeedResponse getRelatedFeed(long userId, long postId, int size, String cursor) {
        if (cursor != null && !RELATED_CURSOR.matcher(cursor).matches()) throw invalidCursor();
        int pageSize = Math.min(Math.max(size, 1), 30);
        KnowPostFeedCandidateDTO current = knowPostFeedService.getFeedContext(postId, userId);
        if (current == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "知文不存在或不可见");
        return getFeed(userId, pageSize, "all", parseCursor(cursor),
                RELATED_SNAPSHOT_KEY_PREFIX + userId + ":" + postId + ":" + pageSize + ":",
                () -> rankRelatedCandidates(userId, current));
    }

    private RecommendedFeedResponse getFeed(long userId, int pageSize, String priceType, ParsedCursorDTO parsedCursor,
                                            String keyPrefix, Supplier<List<Long>> rank) {
        String batchId = parsedCursor == null ? UUID.randomUUID().toString() : parsedCursor.batchId();
        int offset = parsedCursor == null ? 0 : parsedCursor.offset();
        String key = keyPrefix + batchId;

        List<Long> orderedIds;
        try {
            if (parsedCursor == null) {
                orderedIds = rank.get();
                if (!orderedIds.isEmpty()) {
                    redis.opsForValue().set(key, snapshot(orderedIds), SNAPSHOT_TTL);
                }
            } else {
                orderedIds = getSnapshotIds(key);
            }
        } catch (DataAccessException e) {
            log.warn("Recommendation snapshot unavailable", e);
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "推荐暂不可用，请稍后重试");
        }
        if (parsedCursor != null && offset >= orderedIds.size()) {
            throw invalidCursor();
        }

        List<FeedItemResponse> items = new ArrayList<>(pageSize + 1);
        for (int start = offset; start < orderedIds.size();) {
            // 至少推进 1 个候选；size 计算在理论上不会 <=0（否则上一轮已返回），这里显式兜底，避免全被过滤时原地循环。
            int end = Math.min(start + Math.max(1, pageSize + 1 - items.size()), orderedIds.size());
            List<Long> batch = orderedIds.subList(start, end);
            items.addAll(knowPostFeedService.listPublicFeedItemsByIds(batch, priceType, userId));
            if (items.size() > pageSize) {
                long nextId = Long.parseLong(items.removeLast().id());
                // 按整个有序候选集定位，而不是当前 batch/可见条目坐标系，避免有过滤项时游标错位。
                int nextOffset = orderedIds.indexOf(nextId);
                if (nextOffset < 0) {
                    throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "推荐游标计算失败");
                }
                return new RecommendedFeedResponse(items, batchId + ":" + nextOffset);
            }
            start = end;
        }
        return new RecommendedFeedResponse(items, null);
    }

    private ParsedCursorDTO parseCursor(String cursor) {
        if (cursor == null) {
            return null;
        }
        String[] parts = cursor.split(":", -1);
        if (parts.length != 2 || parts[0].isBlank()) {
            throw invalidCursor();
        }
        int offset;
        try {
            offset = Integer.parseInt(parts[1]);
        } catch (NumberFormatException e) {
            throw invalidCursor();
        }
        if (offset < 0) {
            throw invalidCursor();
        }
        return new ParsedCursorDTO(parts[0], offset);
    }

    private String snapshot(List<Long> orderedIds) {
        return orderedIds.stream().map(String::valueOf).collect(Collectors.joining(","));
    }

    private List<Long> getSnapshotIds(String key) {
        String snapshot = redis.opsForValue().get(key);
        if (snapshot == null || snapshot.isBlank()) {
            throw invalidCursor();
        }
        String[] parts = snapshot.split(",", -1);
        List<Long> ids = new ArrayList<>(parts.length);
        for (String part : parts) {
            if (part.isBlank()) {
                throw invalidCursor();
            }
            try {
                ids.add(Long.valueOf(part.trim()));
            } catch (NumberFormatException e) {
                throw invalidCursor();
            }
        }
        if (ids.isEmpty()) {
            throw invalidCursor();
        }
        return ids;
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
                .sorted(RANK_ORDER)
                .map(ranked -> ranked.candidate().id())
                .toList();
    }

    private List<Long> rankRelatedCandidates(long userId, KnowPostFeedCandidateDTO current) {
        var relatedIds = searchService.listPublishedIdsByTags(current.tags(), current.id(), RELATED_TAG_LIMIT);
        Map<Long, KnowPostFeedCandidateDTO> candidates = new HashMap<>();
        knowPostFeedService.listPublicFeedCandidatesByAuthor(current.creatorId(), current.id(), RELATED_AUTHOR_LIMIT)
                .forEach(candidate -> candidates.put(candidate.id(), candidate));
        knowPostFeedService.listPublicFeedCandidates(CANDIDATE_LIMIT, "all", List.of())
                .forEach(candidate -> candidates.putIfAbsent(candidate.id(), candidate));
        List<Long> following = relationService.following(userId, FOLLOWING_LIMIT, 0);
        if (!following.isEmpty()) {
            knowPostFeedService.listPublicFeedCandidates(CANDIDATE_LIMIT, "all", following)
                    .forEach(candidate -> candidates.putIfAbsent(candidate.id(), candidate));
        }
        knowPostFeedService.listPublicFeedCandidatesByIds(relatedIds.join()).forEach(candidate ->
                candidates.putIfAbsent(candidate.id(), candidate));
        candidates.remove(current.id());
        if (candidates.isEmpty()) return List.of();

        List<String> ids = candidates.keySet().stream().map(String::valueOf).toList();
        Map<String, Map<String, Long>> counts = counterReadService.getCountsBatch("knowpost", ids, POPULARITY_METRICS);
        Map<String, Integer> tagWeights = interestService.getFavoriteTagWeights(userId);
        Instant now = Instant.now();
        List<KnowPostFeedCandidateDTO> ranked = candidates.values().stream()
                .map(candidate -> new RankedFeedCandidateDTO(candidate, RecommendationDetailEvaluator.scoreCandidate(
                        current, candidate, tagWeights, counts.getOrDefault(candidate.id().toString(), Map.of()), now)))
                .sorted(RANK_ORDER).map(RankedFeedCandidateDTO::candidate).toList();
        return RecommendationDetailEvaluator.diversifyAuthors(ranked).stream().limit(RELATED_SNAPSHOT_LIMIT).toList();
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
