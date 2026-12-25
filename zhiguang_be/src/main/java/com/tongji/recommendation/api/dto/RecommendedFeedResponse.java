package com.tongji.recommendation.api.dto;

import com.tongji.knowpost.pojo.response.FeedItemResponse;
import io.swagger.v3.oas.annotations.media.Schema;

import java.util.List;

public record RecommendedFeedResponse(
        List<FeedItemResponse> items,
        @Schema(description = "下一页游标，列表结束时为空", nullable = true) String nextCursor
) {}
