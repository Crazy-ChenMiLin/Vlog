package com.tongji.recommendation.evaluator;

import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Stream;

import static com.tongji.recommendation.constant.RecommendationConstant.TAG_MATCH_WEIGHT;
import static com.tongji.recommendation.constant.RecommendationConstant.TAG_MATCH_WEIGHT_LIMIT;

public final class RecommendationTagEvaluator {
    public static Map<String, Integer> getTagWeights(Collection<List<String>> tagsByPost) {
        Map<String, Integer> weights = new HashMap<>();
        for (List<String> tags : tagsByPost) {
            getDistinctTags(tags).forEach(tag -> weights.merge(tag, 1, Integer::sum));
        }
        return weights;
    }

    public static double scoreTagAffinity(List<String> candidateTags, Map<String, Integer> weights) {
        return Math.min(countTagMatches(candidateTags, weights), TAG_MATCH_WEIGHT_LIMIT) * TAG_MATCH_WEIGHT;
    }

    static int countTagMatches(List<String> tags, Map<String, Integer> weights) {
        if (weights.isEmpty()) return 0;
        return getDistinctTags(tags).mapToInt(tag -> weights.getOrDefault(tag, 0)).sum();
    }

    static Stream<String> getDistinctTags(List<String> tags) {
        return tags.stream().filter(Objects::nonNull)
                .map(tag -> tag.strip().toLowerCase(Locale.ROOT))
                .filter(tag -> !tag.isEmpty()).distinct();
    }

    private RecommendationTagEvaluator() {}
}
