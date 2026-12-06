package com.tongji.market;

import com.tongji.auth.tokenservice.JwtService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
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

    public record GoodsStatusRequest(@NotNull @Pattern(regexp = "ON_SALE|OFF_SALE") String status) {}

    @GetMapping("/goods/application-rules")
    public MarketService.ApplicationRules applicationRules(@AuthenticationPrincipal Jwt jwt) {
        user(jwt);
        return service.applicationRules();
    }

    @GetMapping("/goods/notices")
    public List<MarketRepository.Notice> nextNotice(@AuthenticationPrincipal Jwt jwt,
                                                   @RequestParam(defaultValue = "0") long after) {
        return service.nextNotice(user(jwt), after);
    }

    @PostMapping("/knowposts/{postId}/goods-applies")
    public MarketReadPolicy.GoodsApplyView apply(@PathVariable long postId, @Valid @RequestBody MarketApplyRequest request,
                                                  @AuthenticationPrincipal Jwt jwt) {
        return service.apply(postId, user(jwt), request);
    }

    @PostMapping("/webhooks/approval-gateway")
    public Map<String, Boolean> approval(@RequestHeader("X-Approval-Timestamp") String timestamp,
                                         @RequestHeader("X-Approval-Signature") String signature,
                                         @RequestBody byte[] body) {
        return Map.of("received", true, "duplicate", service.receive(timestamp, signature, body));
    }

    @PostMapping("/goods/{goodsId}/goods-orders")
    public MarketService.OrderView order(@PathVariable long goodsId, @AuthenticationPrincipal Jwt jwt) {
        return service.order(goodsId, user(jwt));
    }

    @GetMapping("/goods-orders/{orderNo}")
    public MarketService.OrderView readOrder(@PathVariable String orderNo, @AuthenticationPrincipal Jwt jwt) {
        return service.readOrder(orderNo, user(jwt));
    }

    @PostMapping("/goods-orders/{orderNo}/refresh")
    public MarketService.OrderView refresh(@PathVariable String orderNo, @AuthenticationPrincipal Jwt jwt) {
        return service.refresh(orderNo, user(jwt));
    }

    @PatchMapping("/goods/{goodsId}/status")
    public MarketService.GoodsStatusView changeStatus(@PathVariable long goodsId,
            @Valid @RequestBody GoodsStatusRequest request, @AuthenticationPrincipal Jwt jwt) {
        return service.changeListingStatus(goodsId, user(jwt), request.status());
    }

    private long user(Jwt jwt) {
        if (jwt == null || !"access".equals(jwt.getClaimAsString("token_type"))) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录");
        }
        return jwtService.extractUserId(jwt);
    }
}
