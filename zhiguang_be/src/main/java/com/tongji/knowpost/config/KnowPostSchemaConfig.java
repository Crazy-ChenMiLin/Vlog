package com.tongji.knowpost.config;

import jakarta.annotation.PostConstruct;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.annotation.Configuration;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 启动时只读探测 know_posts.cover_url 字段是否已迁移；
 * 未迁移时供查询路径降级兼容旧表结构，写入独立封面时明确拒绝而非静默丢弃。
 */
@Slf4j
@Configuration
public class KnowPostSchemaConfig {

    private static final String TABLE_CHECK_SQL = """
            SELECT COUNT(*)
            FROM information_schema.TABLES
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = 'know_posts'
            """;
    private static final String COLUMN_CHECK_SQL = """
            SELECT COUNT(*)
            FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = 'know_posts'
              AND COLUMN_NAME = 'cover_url'
            """;

    private volatile boolean coverUrlAvailable;
    private final JdbcTemplate jdbcTemplate;

    public KnowPostSchemaConfig(ObjectProvider<JdbcTemplate> jdbcTemplateProvider) {
        this.jdbcTemplate = jdbcTemplateProvider.getIfAvailable();
    }

    @PostConstruct
    public void detectCoverUrlColumn() {
        if (jdbcTemplate == null) {
            coverUrlAvailable = false;
            return;
        }
        try {
            Integer tableExists = jdbcTemplate.queryForObject(TABLE_CHECK_SQL, Integer.class);
            if (tableExists == null || tableExists == 0) {
                coverUrlAvailable = false;
                return;
            }
            Integer colExists = jdbcTemplate.queryForObject(COLUMN_CHECK_SQL, Integer.class);
            coverUrlAvailable = colExists != null && colExists > 0;
            if (!coverUrlAvailable) {
                log.warn("未检测到 know_posts.cover_url 列，读请求将回退首图，设置独立封面将提示先执行 docs/sql/add_know_posts_cover_url.sql");
            }
        } catch (DataAccessException e) {
            coverUrlAvailable = false;
            log.warn("探测 know_posts.cover_url 列失败，将降级兼容旧表结构：{}", e.getMessage());
        }
    }

    public boolean isCoverUrlAvailable() {
        return coverUrlAvailable;
    }

    public static boolean isCoverUrlAvailable(KnowPostSchemaConfig config) {
        return config == null || config.isCoverUrlAvailable();
    }
}
