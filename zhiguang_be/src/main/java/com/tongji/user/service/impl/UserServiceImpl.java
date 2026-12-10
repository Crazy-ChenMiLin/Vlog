package com.tongji.user.service.impl;

import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

import com.tongji.user.service.UserService;
import com.tongji.user.mapper.UserMapper;
import com.tongji.user.domain.User;

@Service
@RequiredArgsConstructor
public class UserServiceImpl implements UserService {

    private static final Logger log = LoggerFactory.getLogger(UserServiceImpl.class);

    private final UserMapper userMapper;

    /** role 列是否可用；旧库没迁移时首次查询失败后就降级，避免每次请求重复报错。 */
    private volatile boolean roleColumnAvailable = true;

    /**
     * 根据手机号查询用户。
     *
     * @param phone 手机号。
     * @return 用户 Optional。
     */
    @Transactional(readOnly = true)
    public Optional<User> findByPhone(String phone) {
        return Optional.ofNullable(userMapper.findByPhone(phone));
    }

    /**
     * 根据邮箱查询用户。
     *
     * @param email 邮箱地址。
     * @return 用户 Optional。
     */
    @Transactional(readOnly = true)
    public Optional<User> findByEmail(String email) {
        return Optional.ofNullable(userMapper.findByEmail(email));
    }

    /**
     * 根据 ID 查询用户。
     *
     * @param id 用户 ID。
     * @return 用户 Optional。
     */
    @Transactional(readOnly = true)
    public Optional<User> findById(long id) {
        return Optional.ofNullable(userMapper.findById(id));
    }

    /**
     * 查询持久化角色。
     * <p>
     * 兼容尚未执行 role 列迁移的旧库：列不存在时查询会抛 DataAccessException，
     * 此处降级为空，让配置白名单仍可作为管理员来源。
     */
    @Transactional(readOnly = true)
    public Optional<String> findRole(long id) {
        if (!roleColumnAvailable) {
            return Optional.empty();
        }
        try {
            return Optional.ofNullable(userMapper.findRoleById(id));
        } catch (DataAccessException missingRoleColumn) {
            roleColumnAvailable = false;
            log.warn("users.role 列不存在，管理员角色查询降级为配置白名单；如需数据库角色请执行 docs/sql/add_admin_role.sql");
            return Optional.empty();
        }
    }

    /**
     * 判断手机号是否存在。
     *
     * @param phone 手机号。
     * @return 是否存在。
     */
    @Transactional(readOnly = true)
    public boolean existsByPhone(String phone) {
        return userMapper.existsByPhone(phone);
    }

    /**
     * 判断邮箱是否存在。
     *
     * @param email 邮箱地址。
     * @return 是否存在。
     */
    @Transactional(readOnly = true)
    public boolean existsByEmail(String email) {
        return userMapper.existsByEmail(email);
    }

    /**
     * 创建用户，写入创建与更新时间并持久化。
     *
     * @param user 待创建的用户实体。
     * @return 持久化后的用户实体。
     */
    @Transactional
    public User createUser(User user) {
        Instant now = Instant.now();
        user.setCreatedAt(now);
        user.setUpdatedAt(now);
        userMapper.insert(user);
        return user;
    }

    /**
     * 根据 GitHub 用户 ID 查询用户。
     *
     * @param githubId GitHub 用户 ID。
     * @return 用户 Optional。
     */
    @Transactional(readOnly = true)
    public Optional<User> findByGithubId(String githubId) {
        return Optional.ofNullable(userMapper.findByGithubId(githubId));
    }

    /**
     * 根据 GitHub 用户 ID 查用户，不存在则自动创建（首次 GitHub 登录场景）。
     * <p>
     * 新用户无手机号/邮箱/密码，仅设置 githubId 与随机昵称；用户后续可补充资料。
     *
     * @param githubId GitHub 用户 ID。
     * @return 已存在或新建的用户实体。
     */
    @Transactional
    public User findOrCreateByGithubId(String githubId) {
        return findByGithubId(githubId).orElseGet(() -> {
            User newUser = User.builder()
                    .githubId(githubId)
                    .nickname("知光用户" + UUID.randomUUID().toString().substring(0, 8))
                    .tagsJson("[]")
                    .build();
            return createUser(newUser);
        });
    }

    /**
     * 根据校园认证用户 ID 查询用户。
     *
     * @param campusId 校园认证用户 ID（OIDC sub）。
     * @return 用户 Optional。
     */
    @Transactional(readOnly = true)
    public Optional<User> findByCampusId(String campusId) {
        return Optional.ofNullable(userMapper.findByCampusId(campusId));
    }

    /**
     * 根据校园认证用户 ID 查用户，不存在则自动创建（首次校园登录场景）。
     * <p>
     * 新用户无手机号/密码，仅设置 campusId 与随机昵称；用户后续可补充资料。
     *
     * @param campusId 校园认证用户 ID（OIDC sub）。
     * @return 已存在或新建的用户实体。
     */
    @Transactional
    public User findOrCreateByCampusId(String campusId) {
        return findByCampusId(campusId).orElseGet(() -> {
            User newUser = User.builder()
                    .campusId(campusId)
                    .nickname("知光用户" + UUID.randomUUID().toString().substring(0, 8))
                    .tagsJson("[]")
                    .build();
            return createUser(newUser);
        });
    }

    /**
     * 更新用户密码哈希并写入更新时间。
     *
     * @param user 用户实体（需包含 ID 与新的 passwordHash）。
     */
    @Transactional
    public void updateProfile(User user) {
        userMapper.updateProfile(user);
    }

    @Transactional
    public void updatePassword(User user) {
        user.setUpdatedAt(Instant.now());
        userMapper.updatePassword(user.getId(), user.getPasswordHash());
    }
}
