package com.tongji.user.service;

import com.tongji.user.domain.User;
import com.tongji.user.domain.UserIdentity;

import java.util.List;
import java.util.Optional;
import java.util.function.Supplier;

/**
 * 第三方身份绑定服务。
 * <p>
 * 把「第三方账号 → 本地用户」的映射集中到一张表里，新增登录渠道不需要再往 users 加列。
 */
public interface UserIdentityService {

    /**
     * 查某个第三方账号绑定的本地用户 ID。
     */
    Optional<Long> findUserId(String provider, String openId);

    /**
     * 建立绑定关系。
     */
    void bind(String provider, String openId, String unionId, long userId, String rawProfile);

    /**
     * 查/建：命中绑定返回老用户，未命中则用 creator 造一个新用户并绑定。
     *
     * @param provider 渠道 key
     * @param openId   渠道内唯一标识
     * @param unionId  跨应用唯一标识，可空
     * @param rawProfile 原始资料 JSON，可空
     * @param creator  首次登录时的建号逻辑
     * @return 本地用户
     */
    User resolveUser(String provider, String openId, String unionId, String rawProfile, Supplier<User> creator);

    /**
     * 列出某个用户绑定的所有渠道。
     */
    List<UserIdentity> listByUserId(long userId);
}
