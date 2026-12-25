package com.tongji.recommendation.api;

import com.tongji.auth.tokenservice.JwtService;
import com.tongji.recommendation.api.dto.RecommendedFeedRequest;
import com.tongji.recommendation.api.dto.RecommendedFeedResponse;
import com.tongji.recommendation.service.RecommendationService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springdoc.core.annotations.ParameterObject;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/knowposts/feed")
@RequiredArgsConstructor
@Tag(name = "推荐 · 知文发现", description = "首页个性化知文推荐与分页")
public class RecommendationController {
    private final JwtService jwtService;
    private final RecommendationService recommendationService;

    @Operation(summary = "查询推荐知文流", description = "需登录；结合关注关系、收藏标签、热度和发布时间排序，游标仅适用于同一账号和筛选条件。")
    @ApiResponse(responseCode = "200", description = "推荐知文页", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "410", description = "游标已失效，请从第一页重新加载", content = @Content)
    @GetMapping("/recommended")
    public ResponseEntity<RecommendedFeedResponse> getRecommendedFeed(
            @Valid @ModelAttribute @ParameterObject RecommendedFeedRequest request,
            @AuthenticationPrincipal Jwt jwt) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate())
                .body(recommendationService.getRecommendedFeed(jwtService.extractUserId(jwt), request.getSize(),
                        request.getPriceType(), request.getCursor()));
    }
}
