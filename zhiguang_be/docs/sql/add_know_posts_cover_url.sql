-- 幂等添加独立封面字段 cover_url（兼容 MySQL 8.0，重复执行不报错）
SET @col_exists := (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'know_posts'
      AND COLUMN_NAME = 'cover_url'
);
SET @ddl := IF(
    @col_exists = 0,
    'ALTER TABLE know_posts ADD COLUMN cover_url TEXT NULL COMMENT ''独立封面图URL'' AFTER img_urls',
    'SELECT 1'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 仅回填首项为字符串或含 url 字符串字段的对象，避免将 JSON 对象文本写入 cover_url
UPDATE know_posts
SET cover_url = CASE
    WHEN JSON_TYPE(JSON_EXTRACT(img_urls, '$[0]')) = 'STRING'
        THEN NULLIF(TRIM(JSON_UNQUOTE(JSON_EXTRACT(img_urls, '$[0]'))), '')
    WHEN JSON_TYPE(JSON_EXTRACT(img_urls, '$[0]')) = 'OBJECT'
        AND JSON_TYPE(JSON_EXTRACT(img_urls, '$[0].url')) = 'STRING'
        THEN NULLIF(TRIM(JSON_UNQUOTE(JSON_EXTRACT(img_urls, '$[0].url'))), '')
    ELSE NULL
END
WHERE (cover_url IS NULL OR cover_url = '')
  AND img_urls IS NOT NULL
  AND JSON_LENGTH(img_urls) > 0;
