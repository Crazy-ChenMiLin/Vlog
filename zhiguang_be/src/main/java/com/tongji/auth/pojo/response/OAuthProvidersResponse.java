package com.tongji.auth.pojo.response;

import java.util.List;

/**
 * 已启用的第三方登录方式列表响应。
 *
 * @param code      业务码
 * @param message   提示
 * @param providers 渠道列表
 */
public record OAuthProvidersResponse(
        int code,
        String message,
        List<OAuthProviderView> providers
) {
}
