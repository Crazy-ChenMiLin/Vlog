package com.tongji.recommendation.evaluator;

import com.tongji.knowpost.pojo.dto.KnowPostFeedCandidateDTO;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

public final class RecommendationDetailEvaluator {
    private static final int DIVERSITY_WINDOW = 6;
    private static final int MAX_PER_AUTHOR = 2;

    public static double scoreCandidate(KnowPostFeedCandidateDTO current, KnowPostFeedCandidateDTO candidate,
                                      Map<String, Integer> tagWeights, Map<String, Long> metrics, Instant now) {
        Set<String> currentTags = RecommendationTagEvaluator.getDistinctTags(current.tags()).collect(Collectors.toSet());
        Set<String> candidateTags = RecommendationTagEvaluator.getDistinctTags(candidate.tags()).collect(Collectors.toSet());
        long intersection = candidateTags.stream().filter(currentTags::contains).count();
        double similarity = intersection == 0 ? 0
                : (double) intersection / (currentTags.size() + candidateTags.size() - intersection);
        double affinity = Math.min(1.0, RecommendationTagEvaluator.countTagMatches(candidate.tags(), tagWeights) / 3.0);
        long likes = Math.max(0, metrics.getOrDefault("like", 0L));
        long favorites = Math.max(0, metrics.getOrDefault("fav", 0L));
        double popularity = Math.min(1.0, Math.log1p(likes + 2.0 * favorites) / 4.5);
        double ageDays = candidate.publishTime() == null ? Double.POSITIVE_INFINITY
                : Math.max(0, Duration.between(candidate.publishTime(), now).toSeconds()) / 86_400.0;
        double freshness = 1.0 / (1.0 + ageDays / 7.0);
        double sameAuthor = Objects.equals(candidate.creatorId(), current.creatorId()) ? 15.0 : 0.0;
        return 50 * similarity + 15 * affinity + sameAuthor + 15 * popularity + 5 * freshness;
    }

    public static List<Long> diversifyAuthors(List<KnowPostFeedCandidateDTO> ranked) {
        Map<Long, Integer> authorCounts = new HashMap<>();
        List<Long> selected = new ArrayList<>(ranked.size());
        List<Long> deferred = new ArrayList<>();
        for (KnowPostFeedCandidateDTO candidate : ranked) {
            if (selected.size() < DIVERSITY_WINDOW) {
                int count = authorCounts.getOrDefault(candidate.creatorId(), 0);
                if (count >= MAX_PER_AUTHOR) {
                    deferred.add(candidate.id());
                    continue;
                }
                authorCounts.put(candidate.creatorId(), count + 1);
            } else if (!deferred.isEmpty()) {
                selected.addAll(deferred);
                deferred.clear();
            }
            selected.add(candidate.id());
        }
        if (selected.size() >= DIVERSITY_WINDOW) selected.addAll(deferred);
        return selected;
    }

    private RecommendationDetailEvaluator() {}
}
