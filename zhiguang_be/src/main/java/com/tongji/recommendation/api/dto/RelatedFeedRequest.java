package com.tongji.recommendation.api.dto;

import com.tongji.recommendation.constant.RecommendationConstant;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import lombok.Data;

@Data
public class RelatedFeedRequest {
    @Min(1)
    @Max(30)
    @Schema(type = "integer", format = "int32", defaultValue = "10")
    private int size = 10;

    // The service validates the cursor when resolving its snapshot and returns 410 if unusable.
    @Schema(pattern = RecommendationConstant.CURSOR_PATTERN)
    private String cursor;
}
