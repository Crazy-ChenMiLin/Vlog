-- 修复知文表字段注释。请使用 UTF-8 打开并执行。
-- 执行前必须先运行 SHOW CREATE TABLE zhiguang_auth.know_posts，
-- 比对下方每个字段的完整定义；MODIFY COLUMN 会重写字段定义，若线上定义不同，
-- 请先按线上实际定义调整对应行，仅替换 COMMENT。请先备份表结构。
-- 本脚本依据 docs/sql/schema.sql 编写，不会修复已经损坏的业务数据。
SET NAMES utf8mb4;
ALTER TABLE zhiguang_auth.know_posts
    MODIFY COLUMN id BIGINT UNSIGNED NOT NULL COMMENT '知文ID',
    MODIFY COLUMN tag_id BIGINT UNSIGNED NULL COMMENT '主分类/内容分类ID',
    MODIFY COLUMN tags JSON NULL COMMENT '标签名数组，例如 ["java","编程"]',
    MODIFY COLUMN title VARCHAR(256) NULL COMMENT '标题',
    MODIFY COLUMN description VARCHAR(50) NULL COMMENT '摘要/描述，最多50字',
    MODIFY COLUMN content_url TEXT NULL COMMENT '正文存储于OSS的访问URL或签名URL',
    MODIFY COLUMN content_object_key VARCHAR(512) NULL COMMENT 'OSS对象Key',
    MODIFY COLUMN content_etag VARCHAR(128) NULL COMMENT 'OSS ETag（用于校验）',
    MODIFY COLUMN content_size BIGINT UNSIGNED NULL COMMENT '正文字节大小',
    MODIFY COLUMN content_sha256 CHAR(64) NULL COMMENT '正文SHA-256哈希（hex）',
    MODIFY COLUMN creator_id BIGINT UNSIGNED NOT NULL COMMENT '作者用户ID',
    MODIFY COLUMN is_top TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否置顶：0否，1是',
    MODIFY COLUMN type VARCHAR(32) NOT NULL DEFAULT 'image_text' COMMENT '内容类型',
    MODIFY COLUMN visible VARCHAR(32) NOT NULL DEFAULT 'public' COMMENT '可见范围',
    MODIFY COLUMN img_urls JSON NULL COMMENT '图片URL数组或对象数组',
    MODIFY COLUMN video_url TEXT NULL COMMENT '视频URL（一期不使用）',
    MODIFY COLUMN status VARCHAR(16) NOT NULL DEFAULT 'draft' COMMENT '发布状态',
    MODIFY COLUMN create_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    MODIFY COLUMN update_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    MODIFY COLUMN publish_time TIMESTAMP NULL DEFAULT NULL COMMENT '发布时间';
