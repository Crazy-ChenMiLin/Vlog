package com.tongji.knowpost.config;

import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.annotation.Configuration;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 启动时幂等补齐 know_posts.cover_url 字段；仅在本次首次建列时对合法 JSON 首图执行一次性回填，失败即阻断启动。
 */
@Slf4j
@Configuration
@RequiredArgsConstructor
public class KnowPostSchemaConfig {

    private final JdbcTemplate jdbcTemplate;

    @PostConstruct
    public void ensureCoverUrlColumn() {
        if (!hasKnowPostsTable() || hasCoverUrlColumn()) {
            return;
        }
        boolean addedByThisInstance = false;
        try {
            jdbcTemplate.execute(
                    "ALTER TABLE know_posts ADD COLUMN cover_url TEXT NULL COMMENT '独立封面图URL' AFTER img_urls"
            );
            addedByThisInstance = true;
            log.info("已自动补齐 know_posts.cover_url 字段");
        } catch (DataAccessException e) {
            if (hasCoverUrlColumn()) {
                log.info("检测到并发实例已补齐 know_posts.cover_url 字段");
                return;
            }
            throw new IllegalStateException("自动补齐 know_posts.cover_url 字段失败", e);
        }

        if (addedByThisInstance) {
            try {
                int backfilled = jdbcTemplate.update(
                        """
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
                          AND JSON_VALID(img_urls) = 1
                          AND JSON_LENGTH(img_urls) > 0
                        """
                );
                log.info("已完成 know_posts.cover_url 历史首图回填，更新 {} 行", backfilled);
            } catch (DataAccessException e) {
                throw new IllegalStateException("回填 know_posts.cover_url 历史首图失败", e);
            }
        }
    }

    private boolean hasKnowPostsTable() {
        Integer count = jdbcTemplate.queryForObject(
                """
                SELECT COUNT(*)
                FROM information_schema.TABLES
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = 'know_posts'
                """,
                Integer.class
        );
        return count != null && count > 0;
    }

    private boolean hasCoverUrlColumn() {
        Integer count = jdbcTemplate.queryForObject(
                """
                SELECT COUNT(*)
                FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = 'know_posts'
                  AND COLUMN_NAME = 'cover_url'
                """,
                Integer.class
        );
        return count != null && count > 0;
    }
}
