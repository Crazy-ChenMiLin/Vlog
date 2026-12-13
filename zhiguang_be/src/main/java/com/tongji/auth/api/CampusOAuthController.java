package com.tongji.auth.api;

import com.tongji.auth.pojo.response.AuthResponse;
import com.tongji.auth.pojo.response.CampusLoginUrlResponse;
import com.tongji.auth.pojo.dto.ClientInfo;
import com.tongji.auth.pojo.cmd.LoginCommand;
import com.tongji.auth.authservice.AuthService;
import com.tongji.common.exception.BusinessException;
import com.tongji.common.exception.ErrorCode;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

/**
 * 校园账号（CQUT-Auth OIDC）登录 API 控制器。
 * <p>
 * 两个接口：
 * - GET /campus/login-url → 返回校园认证授权页 URL，前端跳转；
 * - GET /campus/callback?code=xxx&state=xxx → 用 code 换 token → 发 JWT。
 * <p>
 * 前端流程：
 * 1. 调 GET /campus/login-url → 拿 loginUrl → window.location.href 跳校园认证授权页；
 * 2. 用户授权后回跳 redirect_uri（/callback/campus?code=xxx&state=xxx）；
 * 3. 前端回调页取 code + state → 调 GET /campus/callback → 拿 JWT → 存 localStorage。
 * <p>
 * 内部统一走 {@link AuthService}，校园网认证逻辑在 CampusLoginChannelServiceImpl 渠道中。
 */
@RestController
@RequestMapping("/api/v1/auth/campus")
@Tag(name = "认证 · 校园账号登录", description = "CQUT-Auth OIDC 校园账号授权登录（兼容旧接口）")
@RequiredArgsConstructor
public class CampusOAuthController {

    private final AuthService authService;

    /**
     * 获取校园认证授权页 URL。
     *
     * @return 引导响应，code=10001 + loginUrl。
     */
    @Operation(summary = "获取校园授权页地址", description = "公开接口；返回校园认证授权页 URL，前端需跳转该地址发起 OIDC 授权。")
    @GetMapping("/login-url")
    public CampusLoginUrlResponse getLoginUrl() {
        return new CampusLoginUrlResponse(10001, "需要校园账号授权", authService.getOAuthLoginUrl("campus"));
    }

    /**
     * 校园认证回调：用授权码 + state 换 token → 发 JWT。
     *
     * @param code        校园认证回调带来的授权码。
     * @param state       校园认证回调带回的 state。
     * @param httpRequest 用于解析客户端信息。
     * @return 认证响应（与验证码登录格式一致）。
     */
    @Operation(summary = "用授权码登录校园账号", description = "公开接口；code 与 state 均必填，换取令牌后返回与验证码登录一致的认证响应。")
    @GetMapping("/callback")
    public AuthResponse callback(@RequestParam String code,
                                 @RequestParam String state,
                                 HttpServletRequest httpRequest) {
        if (!StringUtils.hasText(code)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "缺少 code 参数");
        }
        if (!StringUtils.hasText(state)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "缺少 state 参数");
        }
        LoginCommand cmd = new LoginCommand(
                "campus",
                null, null, null, null,
                code, state,
                resolveClient(httpRequest)
        );
        return authService.login(cmd);
    }

    private ClientInfo resolveClient(HttpServletRequest request) {
        String ip = extractClientIp(request);
        String ua = request.getHeader("User-Agent");
        return new ClientInfo(ip, ua);
    }

    private String extractClientIp(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].trim();
        }
        String realIp = request.getHeader("X-Real-IP");
        if (realIp != null && !realIp.isBlank()) {
            return realIp.trim();
        }
        return request.getRemoteAddr();
    }
}
