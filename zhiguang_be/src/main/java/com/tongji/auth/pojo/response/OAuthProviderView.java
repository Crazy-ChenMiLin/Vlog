package com.tongji.auth.pojo.response;

/**
 * 单个可用的第三方登录方式。
 *
 * @param type 渠道 key（前端调接口时用）
 * @param name 按钮文案
 * @param icon 图标标识
 */
public record OAuthProviderView(
        String type,
        String name,
        String icon
) {
}
