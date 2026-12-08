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

import java.util.Map;
import java.util.List;

@RestController
@RequestMapping("/api/v1")
@RequiredArgsConstructor
public class MarketController {
    private final MarketService service;
    private final JwtService jwtService;

    public record ListingStatusRequest(@NotNull @Pattern(regexp = "ON_SALE|OFF_SALE") String status) {}

    @GetMapping("/market/application-rules")
    public MarketService.ApplicationRules applicationRules(@AuthenticationPrincipal Jwt jwt) {
        user(jwt);
        return service.applicationRules();
    }

    @GetMapping("/market/notices")
    public List<MarketRepository.Notice> nextNotice(@AuthenticationPrincipal Jwt jwt,
                                                   @RequestParam(defaultValue = "0") long after) {
        return service.nextNotice(user(jwt), after);
    }

    @PostMapping("/knowposts/{postId}/apply-lines")
    public MarketReadPolicy.ApplicationView apply(@PathVariable long postId, @Valid @RequestBody MarketApplyRequest request,
                                                   @AuthenticationPrincipal Jwt jwt) {
        return service.apply(postId, user(jwt), request);
    }


    @GetMapping("/market/my-works")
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

    @GetMapping("/market/my-applications/pending-count")
    public Map<String, Long> pendingApplicationCount(@AuthenticationPrincipal Jwt jwt) {
        return Map.of("count", service.pendingApplicationCount(user(jwt)));
    }

    @GetMapping("/market/my-applications")
    public MarketService.MyApplicationPage myApplications(@AuthenticationPrincipal Jwt jwt,
                                                          @RequestParam(required = false) String approvalStatus,
                                                          @RequestParam(required = false) String listingStatus,
                                                          @RequestParam(required = false) String keyword,
                                                          @RequestParam(defaultValue = "1") int page,
                                                          @RequestParam(defaultValue = "20") int size) {
        return service.myApplications(user(jwt), approvalStatus, listingStatus, keyword, page, size);
    }

    @GetMapping("/market/my-orders")
    public MarketService.MyOrderPage myOrders(@AuthenticationPrincipal Jwt jwt,
                                              @RequestParam(required = false) String status,
                                              @RequestParam(required = false) String keyword,
                                              @RequestParam(defaultValue = "1") int page,
                                              @RequestParam(defaultValue = "20") int size) {
        return service.myOrders(user(jwt), status, keyword, page, size);
    }

    @PostMapping("/webhooks/approval-gateway")
    public Map<String, Boolean> approval(@RequestHeader("X-Approval-Timestamp") String timestamp,
                                         @RequestHeader("X-Approval-Signature") String signature,
                                         @RequestBody byte[] body) {
        return Map.of("received", true, "duplicate", service.receive(timestamp, signature, body));
    }

    @PostMapping("/market/listings/{listingId}/order-lines")
    public MarketService.OrderView order(@PathVariable long listingId, @AuthenticationPrincipal Jwt jwt) {
        return service.order(listingId, user(jwt));
    }

    @GetMapping("/market/order-lines/{orderNo}")
    public MarketService.OrderView readOrder(@PathVariable String orderNo, @AuthenticationPrincipal Jwt jwt) {
        return service.readOrder(orderNo, user(jwt));
    }

    @PostMapping("/market/order-lines/{orderNo}/refresh")
    public MarketService.OrderView refresh(@PathVariable String orderNo, @AuthenticationPrincipal Jwt jwt) {
        return service.refresh(orderNo, user(jwt));
    }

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
