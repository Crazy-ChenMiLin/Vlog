package com.tongji.knowpost.api;

import com.tongji.auth.tokenservice.JwtService;
import com.tongji.knowpost.pojo.request.KnowPostContentConfirmRequest;
import com.tongji.knowpost.pojo.response.KnowPostDraftCreateResponse;
import com.tongji.knowpost.pojo.request.KnowPostPatchRequest;
import com.tongji.knowpost.pojo.request.KnowPostTopPatchRequest;
import com.tongji.knowpost.pojo.request.KnowPostVisibilityPatchRequest;
import com.tongji.knowpost.pojo.response.FeedPageResponse;
import com.tongji.knowpost.service.KnowPostService;
import com.tongji.market.MarketApplyRequest;
import com.tongji.market.MarketService;
import com.tongji.knowpost.service.KnowPostFeedService;
import com.tongji.knowpost.pojo.response.KnowPostDetailResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Pattern;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

@RestController
@RequestMapping("/api/v1/knowposts")
@Validated
@RequiredArgsConstructor
@Tag(name = "知文 · 创作与发布", description = "知文草稿、内容确认、元数据、发布与详情查询接口")
public class KnowPostController {

    private final KnowPostService service;
    private final MarketService marketService;
    private final KnowPostFeedService feedService;
    private final JwtService jwtService;

    /**
     * 创建草稿，返回新 ID。默认类型为 image_text。
     */
    @Operation(summary = "创建知文草稿", description = "需登录；新建草稿并返回其 ID，默认类型为 image_text。")
    @PostMapping("/drafts")
    public KnowPostDraftCreateResponse createDraft(@AuthenticationPrincipal Jwt jwt) {
        long userId = jwtService.extractUserId(jwt);
        long id = service.createDraft(userId);
        return new KnowPostDraftCreateResponse(String.valueOf(id));
    }

    /**
     * 上传内容成功后回传确认，写入对象存储信息。
     */
    @Operation(summary = "确认内容上传结果", description = "需登录；上传成功后回传对象存储信息并写入记录，成功返回 204。")
    @PostMapping("/{id}/content/confirm")
    public ResponseEntity<Void> confirmContent(@PathVariable("id") long id,
                                               @Valid @RequestBody KnowPostContentConfirmRequest request,
                                               @AuthenticationPrincipal Jwt jwt) {
        long userId = jwtService.extractUserId(jwt);
        service.confirmContent(userId, id, request.objectKey(), request.etag(), request.size(), request.sha256());
        return ResponseEntity.noContent().build();
    }

    /**
     * 更新元数据（标题、标签、可见性、置顶、图片列表等）。
     */
    @Operation(summary = "更新知文元数据", description = "需登录；按字段增量更新标题、标签、可见性、置顶与媒体列表。")
    @PatchMapping("/{id}")
    public ResponseEntity<Void> patchMetadata(@PathVariable("id") long id,
                                              @Valid @RequestBody KnowPostPatchRequest request,
                                              @AuthenticationPrincipal Jwt jwt) {
        long userId = jwtService.extractUserId(jwt);
        service.updateMetadata(userId, id, request.title(), request.tagId(), request.tags(), request.imgUrls(), request.coverUrl(), request.videoUrl(), request.visible(), request.isTop(), request.description());
        return ResponseEntity.noContent().build();
    }

    /**
     * 发布帖子（状态置为 published）。
     */
    @Operation(summary = "发布知文", description = "需登录；状态置为 published，携带申请信息时同步提交市集上架申请。")
    @PostMapping("/{id}/publish")
    public ResponseEntity<?> publish(@PathVariable("id") long id,
                                     @Valid @RequestBody(required = false) MarketApplyRequest application,
                                     @AuthenticationPrincipal Jwt jwt) {
        if (application != null && (jwt == null || !"access".equals(jwt.getClaimAsString("token_type")))) {
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.UNAUTHORIZED, "请先登录");
        }
        long userId = jwtService.extractUserId(jwt);
        if (application != null) return ResponseEntity.ok(marketService.publishAndApply(id, userId, application));
        service.publish(userId, id);
        return ResponseEntity.noContent().build();
    }

    /**
     * 设置置顶状态。
     */
    @Operation(summary = "设置知文置顶", description = "需登录；更新指定知文的置顶状态，成功返回 204。")
    @PatchMapping("/{id}/top")
    public ResponseEntity<Void> patchTop(@PathVariable("id") long id,
                                         @Valid @RequestBody KnowPostTopPatchRequest request,
                                         @AuthenticationPrincipal Jwt jwt) {
        long userId = jwtService.extractUserId(jwt);
        service.updateTop(userId, id, request.isTop());
        return ResponseEntity.noContent().build();
    }

    /**
     * 设置可见性（权限）。
     */
    @Operation(summary = "设置知文可见性", description = "需登录；更新指定知文的可见性权限，成功返回 204。")
    @PatchMapping("/{id}/visibility")
    public ResponseEntity<Void> patchVisibility(@PathVariable("id") long id,
                                                @Valid @RequestBody KnowPostVisibilityPatchRequest request,
                                                @AuthenticationPrincipal Jwt jwt) {
        long userId = jwtService.extractUserId(jwt);
        service.updateVisibility(userId, id, request.visible());
        return ResponseEntity.noContent().build();
    }

    /**
     * 删除知文（软删除）。
     */
    @Operation(summary = "删除知文", description = "需登录；对指定知文做软删除，成功返回 204。")
    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable("id") long id,
                                       @AuthenticationPrincipal Jwt jwt) {
        long userId = jwtService.extractUserId(jwt);
        service.delete(userId, id);
        return ResponseEntity.noContent().build();
    }

    /**
     * 首页 Feed（公开、已发布）分页查询；默认每页 20，最大 50。
     */
    @Operation(summary = "查询首页知文流", description = "公开接口；返回已发布公开知文的分页流，默认每页 20、最大 50，支持按 priceType（all/free/paid）筛选公开与付费文章。")
    @GetMapping("/feed")
    public FeedPageResponse feed(@RequestParam(value = "page", defaultValue = "1") int page,
                                 @RequestParam(value = "size", defaultValue = "20") int size,
                                 @RequestParam(value = "priceType", defaultValue = "all") @Pattern(regexp = "all|free|paid") String priceType,
                                 @AuthenticationPrincipal Jwt jwt) {
        Long userId = (jwt == null) ? null : jwtService.extractUserId(jwt);
        return feedService.getPublicFeed(page, size, priceType, userId);
    }

    /**
     * 我的知文（当前用户已发布）分页查询；默认每页 20，最大 50。
     */
    @Operation(summary = "查询我的已发布知文", description = "需登录；分页返回当前用户已发布的知文，默认每页 20、最大 50。")
    @GetMapping("/mine")
    public FeedPageResponse mine(@RequestParam(value = "page", defaultValue = "1") int page,
                                 @RequestParam(value = "size", defaultValue = "20") int size,
                                 @AuthenticationPrincipal Jwt jwt) {
        long userId = jwtService.extractUserId(jwt);
        return feedService.getMyPublished(userId, page, size);
    }

    /**
     * 知文详情（公开：published+public；非公开需作者本人）。
     */
    @Operation(summary = "查询知文详情", description = "公开知文可匿名访问；非公开知文仅作者本人可见，响应头禁用缓存。")
    @GetMapping("/detail/{id}")
    public KnowPostDetailResponse detail(@PathVariable("id") long id,
                                         @AuthenticationPrincipal Jwt jwt,
                                         jakarta.servlet.http.HttpServletResponse response) {
        response.setHeader("Cache-Control", "private, no-store");
        Long userId = jwt == null || !"access".equals(jwt.getClaimAsString("token_type"))
                ? null : jwtService.extractUserId(jwt);
        return service.getDetail(id, userId);
    }
}
