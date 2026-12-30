package com.tongji.knowpost.config;

import jakarta.annotation.PostConstruct;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.annotation.Configuration;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 启动时只读探测 know_posts.cover_url 字段是否已迁移；
 * 未迁移时降级兼容旧表结构（查询回退首图、跳过写 cover_url），避免未执行 DDL 时线上接口报错。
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

    private static volatile boolean coverUrlAvailable;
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
                log.warn("未检测到 know_posts.cover_url 列，将降级兼容旧表结构；请执行 zhiguang_be/docs/sql/add_know_posts_cover_url.sql 完成正式迁移");
            }
        } catch (DataAccessException e) {
            coverUrlAvailable = false;
            log.warn("探测 know_posts.cover_url 列失败，将降级兼容旧表结构：{}", e.getMessage());
        }
    }

    public static boolean isCoverUrlAvailable() {
        return coverUrlAvailable;
    }

    public static void setCoverUrlAvailableForTest(boolean available) {
        coverUrlAvailable = available;
    }
}
