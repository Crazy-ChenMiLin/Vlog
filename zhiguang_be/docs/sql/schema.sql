-- MySQL 8.0 schema for ZhiGuang authentication service

CREATE TABLE IF NOT EXISTS users (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '用户ID',
    phone VARCHAR(32) NULL COMMENT '手机号',
    email VARCHAR(128) NULL COMMENT '邮箱',
    password_hash VARCHAR(128) NULL COMMENT '密码哈希',
    nickname VARCHAR(64) NOT NULL COMMENT '昵称',
    avatar TEXT NULL COMMENT '头像地址',
    bio VARCHAR(512) NULL COMMENT '个人简介',
    zg_id VARCHAR(64) NULL COMMENT '知光账号标识',
    gender VARCHAR(16) NULL COMMENT '性别',
    birthday DATE NULL COMMENT '出生日期',
    school VARCHAR(128) NULL COMMENT '学校',
    tags_json JSON NULL COMMENT '用户标签',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (id),
    UNIQUE KEY uk_users_phone (phone),
    UNIQUE KEY uk_users_email (email),
    UNIQUE KEY uk_users_zg_id (zg_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci; COMMENT='用户信息';

CREATE TABLE IF NOT EXISTS user_identity (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '身份绑定ID',
    user_id BIGINT UNSIGNED NOT NULL COMMENT '本地用户ID',
    provider VARCHAR(32) NOT NULL COMMENT '第三方登录渠道',
    open_id VARCHAR(191) NOT NULL COMMENT '渠道内用户唯一标识',
    union_id VARCHAR(191) NULL COMMENT '跨应用用户唯一标识',
    raw_profile JSON NULL COMMENT '第三方返回的原始资料',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (id),
    UNIQUE KEY uk_identity_provider_openid (provider, open_id),
    KEY idx_identity_user (user_id),
    CONSTRAINT fk_identity_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci; COMMENT='第三方登录身份绑定';

CREATE TABLE IF NOT EXISTS login_logs (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '日志ID',
    user_id BIGINT UNSIGNED NULL COMMENT '用户ID',
    identifier VARCHAR(128) NOT NULL COMMENT '登录标识',
    channel VARCHAR(32) NOT NULL COMMENT '登录渠道',
    ip VARCHAR(45) NULL COMMENT '客户端IP地址',
    user_agent VARCHAR(512) NULL COMMENT '客户端User-Agent',
    status VARCHAR(16) NOT NULL COMMENT '登录状态',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    PRIMARY KEY (id),
    KEY ix_login_logs_user_created_at (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci; COMMENT='登录日志';

-- 知文（KnowPost）主表
-- 说明：
-- - id 使用雪花算法在业务层生成（非自增）；
-- - tags、img_urls 使用 JSON 存储，兼容多标签/多图片；
-- - content 存储在 OSS，仅记录 URL 与校验信息；
-- - 一期类型仅 image_text，可扩展；
-- - 状态包含草稿/审核中/已发布，预留 rejected/deleted；
CREATE TABLE IF NOT EXISTS know_posts (
    id BIGINT UNSIGNED NOT NULL COMMENT '知文ID',
    tag_id BIGINT UNSIGNED NULL COMMENT '主分类/内容分类ID',
    tags JSON NULL COMMENT '标签名数组，例如 ["java","编程"]',
    title VARCHAR(256) NULL COMMENT '标题',
    description VARCHAR(50) NULL COMMENT '摘要/描述，最多50字',
    content_url TEXT NULL COMMENT '正文存储于OSS的访问URL或签名URL',
    content_object_key VARCHAR(512) NULL COMMENT 'OSS对象Key',
    content_etag VARCHAR(128) NULL COMMENT 'OSS ETag（用于校验）',
    content_size BIGINT UNSIGNED NULL COMMENT '正文字节大小',
    content_sha256 CHAR(64) NULL COMMENT '正文SHA-256哈希（hex）',
    creator_id BIGINT UNSIGNED NOT NULL COMMENT '作者用户ID',
    is_top TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否置顶：0否，1是',
    type VARCHAR(32) NOT NULL DEFAULT 'image_text' COMMENT '内容类型',
    visible VARCHAR(32) NOT NULL DEFAULT 'public' COMMENT '可见范围',
    img_urls JSON NULL COMMENT '图片URL数组或对象数组',
    video_url TEXT NULL COMMENT '视频URL（一期不使用）',
    status VARCHAR(16) NOT NULL DEFAULT 'draft' COMMENT '发布状态',
    create_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    update_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    publish_time TIMESTAMP NULL DEFAULT NULL COMMENT '发布时间',
    PRIMARY KEY (id),
    KEY ix_know_posts_creator_ct (creator_id, create_time),
    KEY ix_know_posts_status_ct (status, create_time),
    KEY ix_know_posts_tag_ct (tag_id, create_time),
    KEY ix_know_posts_top_ct (is_top, create_time),
    KEY ix_know_posts_creator_status_pub (creator_id, status, publish_time),
    CONSTRAINT fk_know_posts_creator FOREIGN KEY (creator_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci; COMMENT='知文发布信息';

CREATE TABLE IF NOT EXISTS outbox (
    id BIGINT UNSIGNED NOT NULL COMMENT '消息ID',
    aggregate_type VARCHAR(64) NOT NULL COMMENT '聚合类型',
    aggregate_id BIGINT UNSIGNED NULL COMMENT '聚合ID',
    type VARCHAR(64) NOT NULL COMMENT '事件类型',
    payload JSON NOT NULL COMMENT '事件内容',
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    PRIMARY KEY (id),
    KEY ix_outbox_agg (aggregate_type, aggregate_id),
    KEY ix_outbox_ct (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci; COMMENT='事务消息发件箱';

CREATE TABLE IF NOT EXISTS following (
    id BIGINT UNSIGNED NOT NULL COMMENT '关系ID',
    from_user_id BIGINT UNSIGNED NOT NULL COMMENT '关注者用户ID',
    to_user_id BIGINT UNSIGNED NOT NULL COMMENT '被关注者用户ID',
    rel_status TINYINT NOT NULL DEFAULT 1 COMMENT '关系状态',
    created_at DATETIME(3) NOT NULL COMMENT '创建时间',
    updated_at DATETIME(3) NOT NULL COMMENT '更新时间',
    PRIMARY KEY (id),
    UNIQUE KEY uk_from_to (from_user_id, to_user_id),
    KEY idx_from_created (from_user_id, created_at, to_user_id, rel_status),
    KEY idx_to (to_user_id, from_user_id, rel_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci; COMMENT='用户关注关系：关注者视角';

CREATE TABLE IF NOT EXISTS follower (
    id BIGINT UNSIGNED NOT NULL COMMENT '关系ID',
    to_user_id BIGINT UNSIGNED NOT NULL COMMENT '被关注者用户ID',
    from_user_id BIGINT UNSIGNED NOT NULL COMMENT '关注者用户ID',
    rel_status TINYINT NOT NULL DEFAULT 1 COMMENT '关系状态',
    created_at DATETIME(3) NOT NULL COMMENT '创建时间',
    updated_at DATETIME(3) NOT NULL COMMENT '更新时间',
    PRIMARY KEY (id),
    UNIQUE KEY uk_to_from (to_user_id, from_user_id),
    KEY idx_to_created (to_user_id, created_at, from_user_id, rel_status),
    KEY idx_from (from_user_id, to_user_id, rel_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci; COMMENT='用户关注关系：粉丝视角';

CREATE TABLE IF NOT EXISTS rag_conversation (
    id BIGINT UNSIGNED NOT NULL COMMENT '会话ID',
    user_id BIGINT UNSIGNED NOT NULL COMMENT '所属用户ID',
    scope VARCHAR(16) NOT NULL COMMENT '会话范围',
    post_id BIGINT UNSIGNED NULL COMMENT '关联知文ID',
    title VARCHAR(128) NULL COMMENT '会话标题',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
    PRIMARY KEY (id),
    KEY ix_rag_conversation_user_updated (user_id, updated_at),
    KEY ix_rag_conversation_user_scope_updated (user_id, scope, updated_at),
    KEY ix_rag_conversation_user_post_updated (user_id, post_id, updated_at),
    CONSTRAINT fk_rag_conversation_user FOREIGN KEY (user_id) REFERENCES users(id),
    CONSTRAINT fk_rag_conversation_post FOREIGN KEY (post_id) REFERENCES know_posts(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci; COMMENT='知识问答会话';

-- 文章评论表
CREATE TABLE IF NOT EXISTS comments (
    id BIGINT UNSIGNED NOT NULL COMMENT '雪花算法生成',
    post_id BIGINT UNSIGNED NOT NULL COMMENT '关联知文ID',
    user_id BIGINT UNSIGNED NOT NULL COMMENT '评论者用户ID',
    content VARCHAR(1024) NOT NULL COMMENT '评论内容',
    create_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    PRIMARY KEY (id),
    KEY ix_comments_post_ct (post_id, create_time),
    CONSTRAINT fk_comments_post FOREIGN KEY (post_id) REFERENCES know_posts(id),
    CONSTRAINT fk_comments_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci; COMMENT='知文评论';

CREATE TABLE IF NOT EXISTS rag_message (
    id BIGINT UNSIGNED NOT NULL COMMENT '消息ID',
    conversation_id BIGINT UNSIGNED NOT NULL COMMENT '所属会话ID',
    user_id BIGINT UNSIGNED NOT NULL COMMENT '所属用户ID',
    role VARCHAR(16) NOT NULL COMMENT '消息角色',
    content MEDIUMTEXT NOT NULL COMMENT '消息内容',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    PRIMARY KEY (id),
    KEY ix_rag_message_conversation_created (conversation_id, created_at),
    KEY ix_rag_message_user_created (user_id, created_at),
    CONSTRAINT fk_rag_message_conversation FOREIGN KEY (conversation_id) REFERENCES rag_conversation(id) ON DELETE CASCADE,
    CONSTRAINT fk_rag_message_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci; COMMENT='知识问答消息';
