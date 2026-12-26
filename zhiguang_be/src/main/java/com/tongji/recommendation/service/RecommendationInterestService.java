package com.tongji.recommendation.service;

import java.util.Map;

public interface RecommendationInterestService {
    void recordFavoriteChange(long userId, long postId);

    Map<String, Integer> getFavoriteTagWeights(long userId);
}
