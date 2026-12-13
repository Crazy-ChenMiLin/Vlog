package com.tongji.payment;

import com.fasterxml.jackson.databind.JsonNode;
import com.tongji.auth.tokenservice.JwtService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

@RestController
@RequestMapping("/api/v1/payment")
@RequiredArgsConstructor
@Tag(name = "支付 · 权益查询", description = "支付宝 Vibe 商品信息与当前用户购买权益的查询接口")
public class VibePayController {
    private final VibePayService vibePayService;
    private final JwtService jwtService;

    @Operation(summary = "查询 Vibe 商品信息", description = "需登录（access 令牌）；透传支付宝商品名称、能力状态与计费模式，支付未配置时返回 503。")
    @GetMapping("/product")
    public JsonNode product(@AuthenticationPrincipal Jwt jwt) {
        requireAccess(jwt);
        return vibePayService.product();
    }

    @Operation(summary = "查询当前用户购买权益", description = "需登录；按当前用户查询支付宝权益决策，待购买时附带购买链接或二维码。")
    @GetMapping("/consult")
    public JsonNode consult(@AuthenticationPrincipal Jwt jwt) {
        requireAccess(jwt);
        return vibePayService.consult(jwtService.extractUserId(jwt));
    }

    private void requireAccess(Jwt jwt) {
        if (jwt == null || !"access".equals(jwt.getClaimAsString("token_type"))) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录");
        }
    }
}
