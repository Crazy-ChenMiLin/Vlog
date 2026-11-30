package com.tongji.user.domain;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

/**
 * 第三方身份绑定（一个用户可绑定多个登录渠道）。
 * <p>
 * 取代早期 {@code users.github_id} / {@code users.campus_id} 一列一家的做法：
 * 新增登录渠道不再改 users 表结构，也不需要新写查询方法。
 * 唯一键 {@code (provider, open_id)} 保证同一第三方账号只会落到同一个本地用户。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UserIdentity {

    private Long id;

    /** 本地用户 ID。 */
    private Long userId;

    /** 登录渠道 key，如 github / cloudflare / campus。 */
    private String provider;

    /** 渠道内唯一标识：GitHub user id、OIDC sub、QQ openid 等。 */
    private String openId;

    /** 跨应用唯一标识（QQ unionid），可为空。 */
    private String unionId;

    /** 第三方返回的原始资料 JSON，便于排查与字段回溯。 */
    private String rawProfile;

    private Instant createdAt;

    private Instant updatedAt;
}
