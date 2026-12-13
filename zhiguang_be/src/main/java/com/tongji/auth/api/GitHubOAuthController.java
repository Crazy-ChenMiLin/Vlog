package com.tongji.auth.api;

import com.tongji.auth.pojo.response.AuthResponse;
import com.tongji.auth.pojo.response.GitHubLoginUrlResponse;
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
 * GitHub OAuth 登录 API 控制器。
 * <p>
 * 两个接口：
 * - GET /github/login-url → 返回 GitHub 授权页 URL，前端跳转；
 * - GET /github/callback?code=xxx → 用 code 换 token → 发 JWT，返回 AuthResponse。
 * <p>
 * 前端流程：
 * 1. 调 GET /github/login-url → 拿 loginUrl → window.location.href 跳 GitHub 授权页；
 * 2. 用户在 GitHub 点 Authorize → GitHub 跳回 redirect_uri（http://47.108.66.230/callback?code=xxx）；
 * 3. 前端回调页取 code → 调 GET /github/callback?code=xxx → 拿 JWT → 存 localStorage。
 * <p>
 * 内部统一走 {@link AuthService}；GitHub 渠道现在由 auth.oauth.providers.github 配置驱动，
 * 新渠道请直接用 {@link OAuthController} 的通用接口。
 */
@RestController
@RequestMapping("/api/v1/auth/github")
@Tag(name = "认证 · GitHub 登录", description = "GitHub OAuth 授权登录（兼容旧接口，新渠道请用通用 OAuth 接口）")
@RequiredArgsConstructor
public class GitHubOAuthController {

    private final AuthService authService;

    /**
     * 获取 GitHub 授权页 URL。
     *
     * @return 引导响应，code=10001 + loginUrl。
     */
    @Operation(summary = "获取 GitHub 授权页地址", description = "公开接口；返回 GitHub 授权页 URL，前端跳转授权后由 GitHub 回调带回 code。")
    @GetMapping("/login-url")
    public GitHubLoginUrlResponse getLoginUrl() {
        return new GitHubLoginUrlResponse(10001, "需要 GitHub 授权", authService.getOAuthLoginUrl("github"));
    }

    /**
     * GitHub 回调：用授权码换 token → 发 JWT。
     *
     * @param code       GitHub 回调带来的授权码。
     * @param httpRequest 用于解析客户端信息。
     * @return 认证响应（与验证码登录格式一致）。
     */
    @Operation(summary = "用授权码登录 GitHub 账号", description = "公开接口；code 必填，换取 JWT 后返回与验证码登录一致的认证响应。")
    @GetMapping("/callback")
    public AuthResponse callback(@RequestParam String code, HttpServletRequest httpRequest) {
        if (!StringUtils.hasText(code)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "缺少 code 参数");
        }
        LoginCommand cmd = new LoginCommand(
                "github",
                null, null, null, null,
                code, null,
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
