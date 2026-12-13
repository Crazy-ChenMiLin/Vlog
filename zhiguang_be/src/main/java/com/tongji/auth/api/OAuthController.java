package com.tongji.auth.api;

import com.tongji.auth.authservice.AuthService;
import com.tongji.auth.authservice.OAuthChannelService;
import com.tongji.auth.authservice.OAuthChannelRegistry;
import com.tongji.auth.pojo.cmd.LoginCommand;
import com.tongji.auth.pojo.response.AuthResponse;
import com.tongji.auth.pojo.response.OAuthLoginUrlResponse;
import com.tongji.auth.pojo.response.OAuthProviderView;
import com.tongji.auth.pojo.response.OAuthProvidersResponse;
import com.tongji.auth.util.ClientInfoResolver;
import com.tongji.common.exception.BusinessException;
import com.tongji.common.exception.ErrorCode;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import java.util.List;

/**
 * 通用第三方登录 API。
 * <p>
 * 与具体渠道无关，{provider} 由 {@code auth.oauth.providers} 里配置的 key 决定：
 * <ul>
 *   <li>{@code GET /providers} 列出已启用渠道，前端据此渲染登录按钮；</li>
 *   <li>{@code GET /{provider}/login-url} 返回授权页地址；</li>
 *   <li>{@code GET /{provider}/callback?code=&state=} 完成登录，返回与密码登录一致的令牌。</li>
 * </ul>
 * 老接口 /auth/github/** 与 /auth/campus/** 保留兼容，行为与这里等价。
 */
@RestController
@RequestMapping("/api/v1/auth/oauth")
@Tag(name = "认证 · 第三方登录", description = "按配置动态暴露第三方渠道列表、授权页地址与回调换令牌")
@RequiredArgsConstructor
public class OAuthController {

    private final AuthService authService;
    private final OAuthChannelRegistry oauthChannelRegistry;

    /**
     * 列出当前可用的第三方登录方式。
     */
    @Operation(summary = "列出可用登录渠道", description = "公开接口；返回 auth.oauth.providers 中已启用的渠道列表，前端据此渲染登录按钮。")
    @GetMapping("/providers")
    public OAuthProvidersResponse providers() {
        List<OAuthProviderView> providers = oauthChannelRegistry.all().stream()
                .map(this::toView)
                .toList();
        return new OAuthProvidersResponse(10001, "ok", providers);
    }

    /**
     * 获取指定渠道的授权页地址。
     */
    @Operation(summary = "获取指定渠道授权地址", description = "公开接口；provider 需为已启用渠道的 key，返回可直接跳转的授权页 URL。")
    @GetMapping("/{provider}/login-url")
    public OAuthLoginUrlResponse loginUrl(@PathVariable String provider) {
        return new OAuthLoginUrlResponse(10001, "需要授权", authService.getOAuthLoginUrl(provider));
    }

    /**
     * 授权回调：用 code 换本地令牌。
     */
    @Operation(summary = "用授权码完成登录", description = "公开接口；code 必填，state 透传给渠道校验，成功后返回与密码登录一致的令牌对。")
    @GetMapping("/{provider}/callback")
    public AuthResponse callback(@PathVariable String provider,
                                 @RequestParam(required = false) String code,
                                 @RequestParam(required = false) String state,
                                 HttpServletRequest httpRequest) {
        if (!StringUtils.hasText(code)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "缺少 code 参数");
        }
        LoginCommand cmd = new LoginCommand(
                provider,
                null, null, null, null,
                code, state,
                ClientInfoResolver.from(httpRequest)
        );
        return authService.login(cmd);
    }

    private OAuthProviderView toView(OAuthChannelService channel) {
        return new OAuthProviderView(channel.getType(), channel.getDisplayName(), channel.getIcon());
    }
}
