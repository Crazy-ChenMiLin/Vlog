-- 第三方登录身份绑定表
-- 作用：把「渠道 + 第三方唯一标识」映射到本地用户，取代 users.github_id / users.campus_id 一列一家的做法。
-- 执行：mysql -u root -p <库名> < add_user_identity.sql
-- 幂等：可重复执行。

CREATE TABLE IF NOT EXISTS user_identity (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '身份绑定ID',
    user_id BIGINT UNSIGNED NOT NULL COMMENT '本地用户 ID',
    provider VARCHAR(32) NOT NULL COMMENT '渠道 key：github / cloudflare / campus ...',
    open_id VARCHAR(191) NOT NULL COMMENT '渠道内唯一标识：GitHub user id、OIDC sub、QQ openid',
    union_id VARCHAR(191) NULL COMMENT '跨应用唯一标识（QQ unionid 等）',
    raw_profile JSON NULL COMMENT '第三方返回的原始资料，便于排查',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (id),
    UNIQUE KEY uk_identity_provider_openid (provider, open_id),
    KEY idx_identity_user (user_id),
    CONSTRAINT fk_identity_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='第三方登录身份绑定';

-- 回填历史数据：老用户仍靠 users.github_id / users.campus_id 关联。
-- 若你的库里没有这两列，跳过对应语句即可（不影响新逻辑）。
INSERT IGNORE INTO user_identity (user_id, provider, open_id, created_at, updated_at)
SELECT u.id, 'github', u.github_id, NOW(), NOW()
FROM users u
WHERE u.github_id IS NOT NULL AND u.github_id <> '';

INSERT IGNORE INTO user_identity (user_id, provider, open_id, created_at, updated_at)
SELECT u.id, 'campus', u.campus_id, NOW(), NOW()
FROM users u
WHERE u.campus_id IS NOT NULL AND u.campus_id <> '';
