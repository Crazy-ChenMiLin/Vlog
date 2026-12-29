package com.tongji.knowpost.pojo.response;

import com.tongji.market.MarketReadPolicy;

import java.time.Instant;
import java.util.List;

/**
 * 知文详情响应。
 */
public record KnowPostDetailResponse(
        String id,
        String title,
        String description,
        String contentUrl,
        List<String> images,
        String videoUrl,
        List<String> tags,
        String authorId,
        String authorAvatar,
        String authorNickname,
        String authorTagJson,
        Long likeCount,
        Long favoriteCount,
        Boolean liked,
        Boolean faved,
        Boolean isTop,
        String visible,
        String type,
        Instant publishTime,
        Boolean canRead,
        Boolean hasEntitlement,
        Boolean canApply,
        Boolean needsPrivateContent,
        MarketReadPolicy.ListingView listing,
        MarketReadPolicy.ApplicationView applyLine,
        String coverUrl
) {}
