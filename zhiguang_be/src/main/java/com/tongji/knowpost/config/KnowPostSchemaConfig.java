package com.tongji.knowpost.config;

import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 启动时幂等补齐 know_posts.cover_url 字段，确保未手工执行迁移脚本的测试库与生产库可平滑升级。
 */
@Slf4j
@Configuration
@RequiredArgsConstructor
public class KnowPostSchemaConfig {

    private final JdbcTemplate jdbcTemplate;

    @PostConstruct
    public void ensureCoverUrlColumn() {
        try {
            Integer tableExists = jdbcTemplate.queryForObject(
                    """
                    SELECT COUNT(*)
                    FROM information_schema.TABLES
                    WHERE TABLE_SCHEMA = DATABASE()
                      AND TABLE_NAME = 'know_posts'
                    """,
                    Integer.class
            );
            if (tableExists == null || tableExists == 0) {
                return;
            }
            Integer colExists = jdbcTemplate.queryForObject(
                    """
                    SELECT COUNT(*)
                    FROM information_schema.COLUMNS
                    WHERE TABLE_SCHEMA = DATABASE()
                      AND TABLE_NAME = 'know_posts'
                      AND COLUMN_NAME = 'cover_url'
                    """,
                    Integer.class
            );
            if (colExists != null && colExists > 0) {
                return;
            }
            jdbcTemplate.execute(
                    "ALTER TABLE know_posts ADD COLUMN cover_url TEXT NULL COMMENT '独立封面图URL' AFTER img_urls"
            );
            jdbcTemplate.update(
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
                      AND JSON_LENGTH(img_urls) > 0
                    """
            );
            log.info("已自动补齐 know_posts.cover_url 字段并完成首图回填");
        } catch (Exception e) {
            log.warn("自动补齐 know_posts.cover_url 跳过: {}", e.getMessage());
        }
    }
}
