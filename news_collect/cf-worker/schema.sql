-- Cloudflare D1：资讯采集落地表
-- 与站内 MySQL 的 know_posts_bot 一一对应；D1 只做「采集暂存」，内网侧再拉取入库。
CREATE TABLE IF NOT EXISTS news (
    id           INTEGER PRIMARY KEY AUTOINCREMENT, -- 单调递增，供拉取侧做游标
    channel      TEXT    NOT NULL,                  -- 频道名，如 TestFlightCN
    message_id   TEXT    NOT NULL,                  -- 频道内消息 ID
    title        TEXT    NOT NULL,
    description  TEXT,
    content      TEXT,
    source_url   TEXT,
    published_at TEXT,                              -- ISO-8601 UTC
    created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
    UNIQUE (channel, message_id)                    -- 同一频道同一条消息只落一次
);

CREATE INDEX IF NOT EXISTS idx_news_id ON news (id);
CREATE INDEX IF NOT EXISTS idx_news_published_at ON news (published_at);

-- 每次 cron 跑批的统计，便于排查「跑了但没数据」
CREATE TABLE IF NOT EXISTS sync_run (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at TEXT NOT NULL DEFAULT (datetime('now')),
    channels   INTEGER NOT NULL DEFAULT 0,
    fetched    INTEGER NOT NULL DEFAULT 0,
    inserted   INTEGER NOT NULL DEFAULT 0,
    errors     TEXT
);
