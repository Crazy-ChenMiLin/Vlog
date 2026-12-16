package com.tongji.knowpost.pojo.response;

import java.util.List;

/**
 * 首页 Feed 单条记录。
 */
public record FeedItemResponse(
        String id,
        String title,
        String description,
        String coverImage,
        List<String> tags,
        String authorAvatar,
        String authorNickname,
        String tagJson,
        Long likeCount,
        Long favoriteCount,
        Boolean liked,
        Boolean faved,
        Boolean isTop,
        Boolean isPaid,
        Long priceFen,
        Boolean hasEntitlement
) {}