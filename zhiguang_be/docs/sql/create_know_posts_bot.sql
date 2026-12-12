-- 抓取资讯表：机器人帖子，独立于用户知文 know_posts
-- 设计动机：抓取内容需要独立做数据分析/二次加工，不污染用户帖子表
-- 去重：同一频道同一消息只入库一次（uk_channel_message）
CREATE TABLE IF NOT EXISTS know_posts_bot (
    id             BIGINT       NOT NULL COMMENT '雪花 ID',
    channel        VARCHAR(128) NOT NULL COMMENT '来源频道名（如 TestFlightCN）',
    message_id     VARCHAR(64)  NOT NULL COMMENT '频道内消息 ID，用于去重',
    title          VARCHAR(300) NOT NULL COMMENT '标题',
    description    VARCHAR(1000) NULL COMMENT '摘要',
    content        LONGTEXT     NULL COMMENT '正文（Markdown）',
    source_url     VARCHAR(1024) NULL COMMENT '原文链接（t.me/s/<channel>/<message_id>）',
    published_at   DATETIME     NULL COMMENT '原文发布时间',
    status         VARCHAR(16)  NOT NULL DEFAULT 'published' COMMENT '状态：published=已发布，deleted=已删除',
    create_time    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '入库时间',
    update_time    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (id),
    UNIQUE KEY uk_channel_message (channel, message_id),
    KEY idx_status_published (status, published_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = '抓取资讯（机器人帖子）';
