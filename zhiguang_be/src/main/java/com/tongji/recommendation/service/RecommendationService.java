package com.tongji.recommendation.service;

import com.tongji.recommendation.api.dto.RecommendedFeedResponse;

public interface RecommendationService {
    RecommendedFeedResponse getRecommendedFeed(long userId, int size, String priceType, String cursor);

    RecommendedFeedResponse getRelatedFeed(long userId, long postId, int size, String cursor);
}
