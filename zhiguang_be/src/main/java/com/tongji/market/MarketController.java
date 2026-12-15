package com.tongji.market;

import com.tongji.auth.tokenservice.JwtService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import java.util.Map;
import java.util.List;

@RestController
@RequestMapping("/api/v1")
@RequiredArgsConstructor
@Tag(name = "市集 · 商品与订单", description = "知文商品的上架申请、订单与审批回调接口")
public class MarketController {
    private final MarketService service;
    private final JwtService jwtService;

    public record ListingStatusRequest(@NotNull @Pattern(regexp = "ON_SALE|OFF_SALE") String status) {}

    @Operation(summary = "获取市集申请规则", description = "需登录访问，返回上架商品需遵循的申请规则说明。")
    @GetMapping("/market/application-rules")
    public MarketService.ApplicationRules applicationRules(@AuthenticationPrincipal Jwt jwt) {
        user(jwt);
        return service.applicationRules();
    }

    @Operation(summary = "轮询市集公告", description = "需登录；按 after 游标增量返回公告，供外部轮询（前端已改为只读消息页）。")
    @GetMapping("/market/notice-reads")
    public List<MarketRepository.Notice> nextNotice(@AuthenticationPrincipal Jwt jwt,
                                                   @RequestParam(defaultValue = "0") long after) {
        return service.nextNotice(user(jwt), after);
    }

    public record MarkNoticesReadRequest(String lastReadId) {}

    @Operation(summary = "分页查询我的消息", description = "需登录；倒序返回市集消息，支持按消息类型、未读状态与关键词筛选，含总条数、未读数与已读位置。")
    @GetMapping("/market/notice-reads/page")
    public MarketService.NoticePage notices(@AuthenticationPrincipal Jwt jwt,
                                            @RequestParam(required = false) String event,
                                            @RequestParam(required = false) Boolean unreadOnly,
                                            @RequestParam(required = false) String keyword,
                                            @RequestParam(defaultValue = "1") int page,
                                            @RequestParam(defaultValue = "20") int size) {
        return service.notices(user(jwt), event, unreadOnly, keyword, page, size);
    }

    @Operation(summary = "查询消息未读数", description = "需登录；返回未读消息数与已读位置，用于导航红点。")
    @GetMapping("/market/notice-reads/status")
    public MarketService.NoticeStatus noticeStatus(@AuthenticationPrincipal Jwt jwt) {
        return service.noticeStatus(user(jwt));
    }

    @Operation(summary = "标记消息已读", description = "需登录；传 lastReadId 推进到指定消息，不传则全部标记为已读。")
    @PostMapping("/market/notice-reads/read")
    public MarketService.NoticeStatus markNoticesRead(@AuthenticationPrincipal Jwt jwt,
                                                      @RequestBody(required = false) MarkNoticesReadRequest request) {
        Long lastReadId = null;
        if (request != null && request.lastReadId() != null && !request.lastReadId().isBlank()) {
            try {
                lastReadId = Long.parseLong(request.lastReadId().trim());
            } catch (NumberFormatException e) {
                throw new IllegalArgumentException("lastReadId 必须是数字");
            }
        }
        return service.markNoticesRead(user(jwt), lastReadId);
    }

    @Operation(summary = "提交商品上架申请", description = "需登录；为指定知文提交上架市集的申请并返回申请视图。")
    @PostMapping("/knowposts/{postId}/apply-lines")
    public MarketReadPolicy.ApplicationView apply(@PathVariable long postId, @Valid @RequestBody MarketApplyRequest request,
                                                   @AuthenticationPrincipal Jwt jwt) {
        return service.apply(postId, user(jwt), request);
    }


    @Operation(summary = "查询我的市集作品", description = "需登录；不传 page/size 时返回数组，传分页参数时返回分页结果。")
    @GetMapping("/market/listings/mine")
    public ResponseEntity<?> myWorks(@AuthenticationPrincipal Jwt jwt,
                                     @RequestParam(required = false) Integer page,
                                     @RequestParam(required = false) Integer size) {
        long userId = user(jwt);
        // 不传分页参数时保持旧的数组响应，兼容已有调用方与回归测试。
        if (page == null || size == null) {
            return ResponseEntity.ok(service.myWorks(userId));
        }
        return ResponseEntity.ok(service.myWorks(userId, page, size));
    }

    @Operation(summary = "统计待处理申请数", description = "需登录；返回本人待处理上架申请的条数。")
    @GetMapping("/market/listing-apply-lines/pending-count")
    public Map<String, Long> pendingApplicationCount(@AuthenticationPrincipal Jwt jwt) {
        return Map.of("count", service.pendingApplicationCount(user(jwt)));
    }

    @Operation(summary = "分页查询我的申请", description = "需登录；可按审批状态、上架状态与关键词筛选，默认第 1 页、每页 20 条。")
    @GetMapping("/market/listing-apply-lines")
    public MarketService.MyApplicationPage myApplications(@AuthenticationPrincipal Jwt jwt,
                                                          @RequestParam(required = false) String approvalStatus,
                                                          @RequestParam(required = false) String listingStatus,
                                                          @RequestParam(required = false) String keyword,
                                                          @RequestParam(defaultValue = "1") int page,
                                                          @RequestParam(defaultValue = "20") int size) {
        return service.myApplications(user(jwt), approvalStatus, listingStatus, keyword, page, size);
    }

    @Operation(summary = "分页查询我的订单", description = "需登录；可按订单状态与关键词筛选，默认第 1 页、每页 20 条。")
    @GetMapping("/market/listing-order-lines")
    public MarketService.MyOrderPage myOrders(@AuthenticationPrincipal Jwt jwt,
                                              @RequestParam(required = false) String status,
                                              @RequestParam(required = false) String keyword,
                                              @RequestParam(defaultValue = "1") int page,
                                              @RequestParam(defaultValue = "20") int size) {
        return service.myOrders(user(jwt), status, keyword, page, size);
    }

    @Operation(summary = "接收审批网关回调", description = "公开回调；校验时间戳与签名请求头，重复回调按幂等处理。")
    @PostMapping("/webhooks/approval-gateway")
    public Map<String, Boolean> approval(@RequestHeader("X-Approval-Timestamp") String timestamp,
                                         @RequestHeader("X-Approval-Signature") String signature,
                                         @RequestBody byte[] body) {
        return Map.of("received", true, "duplicate", service.receive(timestamp, signature, body));
    }

    @Operation(summary = "创建商品订单", description = "需登录；对指定商品下单并返回订单视图。")
    @PostMapping("/market/listings/{listingId}/order-lines")
    public MarketService.OrderView order(@PathVariable long listingId, @AuthenticationPrincipal Jwt jwt) {
        return service.order(listingId, user(jwt));
    }

    @Operation(summary = "查询订单详情", description = "需登录；按订单号返回本人订单视图。")
    @GetMapping("/market/order-lines/{orderNo}")
    public MarketService.OrderView readOrder(@PathVariable String orderNo, @AuthenticationPrincipal Jwt jwt) {
        return service.readOrder(orderNo, user(jwt));
    }

    @Operation(summary = "刷新订单状态", description = "需登录；按订单号重新拉取最新订单状态。")
    @PostMapping("/market/order-lines/{orderNo}/refresh")
    public MarketService.OrderView refresh(@PathVariable String orderNo, @AuthenticationPrincipal Jwt jwt) {
        return service.refresh(orderNo, user(jwt));
    }

    @Operation(summary = "切换商品上下架", description = "需登录；仅支持在 ON_SALE 与 OFF_SALE 之间切换。")
    @PatchMapping("/market/listings/{listingId}/status")
    public MarketService.ListingStatusView changeStatus(@PathVariable long listingId,
            @Valid @RequestBody ListingStatusRequest request, @AuthenticationPrincipal Jwt jwt) {
        return service.changeListingStatus(listingId, user(jwt), request.status());
    }

    private long user(Jwt jwt) {
        if (jwt == null || !"access".equals(jwt.getClaimAsString("token_type"))) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录");
        }
        return jwtService.extractUserId(jwt);
    }
}
