package com.tongji.recommendation.api.dto;

import com.tongji.recommendation.constant.RecommendationConstant;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Pattern;
import lombok.Data;

@Data
public class RecommendedFeedRequest {
    @Min(1)
    @Max(50)
    @Schema(type = "integer", format = "int32", defaultValue = "20")
    private int size = 20;

    @Pattern(regexp = "all|free|paid")
    @Schema(defaultValue = "all")
    private String priceType = "all";

    @Pattern(regexp = RecommendationConstant.CURSOR_PATTERN)
    private String cursor;
}
