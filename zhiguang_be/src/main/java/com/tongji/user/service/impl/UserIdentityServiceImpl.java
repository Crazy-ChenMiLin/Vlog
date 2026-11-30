package com.tongji.user.service.impl;

import com.tongji.user.domain.User;
import com.tongji.user.domain.UserIdentity;
import com.tongji.user.mapper.UserIdentityMapper;
import com.tongji.user.mapper.UserMapper;
import com.tongji.user.service.UserIdentityService;
import com.tongji.user.service.UserService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Optional;
import java.util.function.Supplier;

/**
 * 第三方身份绑定实现。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class UserIdentityServiceImpl implements UserIdentityService {

    private final UserIdentityMapper userIdentityMapper;
    private final UserMapper userMapper;
    private final UserService userService;

    @Override
    @Transactional(readOnly = true)
    public Optional<Long> findUserId(String provider, String openId) {
        UserIdentity identity = userIdentityMapper.findByProviderAndOpenId(provider, openId);
        return Optional.ofNullable(identity).map(UserIdentity::getUserId);
    }

    @Override
    @Transactional
    public void bind(String provider, String openId, String unionId, long userId, String rawProfile) {
        UserIdentity identity = UserIdentity.builder()
                .userId(userId)
                .provider(provider)
                .openId(openId)
                .unionId(unionId)
                .rawProfile(rawProfile)
                .build();
        userIdentityMapper.insert(identity);
        syncLegacyColumns(provider, openId, userId);
    }

    @Override
    @Transactional
    public User resolveUser(String provider, String openId, String unionId, String rawProfile, Supplier<User> creator) {
        UserIdentity identity = userIdentityMapper.findByProviderAndOpenId(provider, openId);
        if (identity != null) {
            Optional<User> existing = userService.findById(identity.getUserId());
            if (existing.isPresent()) {
                if (rawProfile != null && !rawProfile.isBlank()) {
                    userIdentityMapper.updateRawProfile(provider, openId, rawProfile);
                }
                return existing.get();
            }
            // 绑定还在但用户被删了：留一条告警，走重建流程
            log.warn("identity 指向的用户不存在 provider={} openId={} userId={}", provider, openId, identity.getUserId());
        }
        User created = creator.get();
        bind(provider, openId, unionId, created.getId(), rawProfile);
        return created;
    }

    @Override
    @Transactional(readOnly = true)
    public List<UserIdentity> listByUserId(long userId) {
        return userIdentityMapper.findByUserId(userId);
    }

    /**
     * 兼容旧的 users.github_id / users.campus_id 列。
     * <p>
     * 其它模块（个人主页、资料页）仍可能读这两列，绑定成功后顺带补齐，
     * 已有值时不动，避免覆盖。
     */
    private void syncLegacyColumns(String provider, String openId, long userId) {
        String githubId = "github".equals(provider) ? openId : null;
        String campusId = "campus".equals(provider) ? openId : null;
        if (githubId == null && campusId == null) {
            return;
        }
        userMapper.updateOAuthBindingIfAbsent(userId, githubId, campusId);
    }
}
