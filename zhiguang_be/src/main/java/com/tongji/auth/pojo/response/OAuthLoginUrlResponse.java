package com.tongji.auth.pojo.response;

/**
 * 通用 OAuth 授权链接响应。
 *
 * @param code     业务码
 * @param message  提示
 * @param loginUrl 授权页地址
 */
public record OAuthLoginUrlResponse(
        int code,
        String message,
        String loginUrl
) {
}
