-- 市集消息已读位置：支持跨设备一致的未读数与新消息判定
-- 每个用户一行，记录已读到的 market_listing_log_line.id（雪花 ID，单调递增）
CREATE TABLE IF NOT EXISTS market_notice_read (
    viewer       BIGINT UNSIGNED NOT NULL COMMENT '用户ID',
    last_read_id BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '已读到的市场日志ID',
    updated_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
    PRIMARY KEY (viewer)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = '市集消息已读位置';
