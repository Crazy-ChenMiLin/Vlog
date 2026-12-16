package com.tongji.knowpost.service;

import com.tongji.knowpost.pojo.response.FeedPageResponse;

/**
 * 知文 Feed 业务接口。
 */
public interface KnowPostFeedService {
    default FeedPageResponse getPublicFeed(int page, int size, Long currentUserIdNullable) {
        return getPublicFeed(page, size, "all", currentUserIdNullable);
    }

    FeedPageResponse getPublicFeed(int page, int size, String priceType, Long currentUserIdNullable);

    FeedPageResponse getMyPublished(long userId, int page, int size);
}