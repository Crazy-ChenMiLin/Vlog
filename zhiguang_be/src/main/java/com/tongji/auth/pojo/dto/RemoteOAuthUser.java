package com.tongji.auth.pojo.dto;

/**
 * 第三方登录返回的用户信息（与具体渠道无关）。
 *
 * @param provider 渠道 key
 * @param openId   渠道内唯一标识
 * @param unionId  跨应用唯一标识（QQ 的 unionid 等，可为空）
 * @param nickname 昵称
 * @param email    邮箱
 * @param avatar   头像地址
 * @param username 审计用的账号名
 * @param rawJson  原始用户信息 JSON，便于排查与后续字段扩展
 */
public record RemoteOAuthUser(
        String provider,
        String openId,
        String unionId,
        String nickname,
        String email,
        String avatar,
        String username,
        String rawJson
) {
}
