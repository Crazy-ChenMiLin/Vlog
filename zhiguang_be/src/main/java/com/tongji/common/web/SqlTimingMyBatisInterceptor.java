package com.tongji.common.web;

import lombok.extern.slf4j.Slf4j;
import org.apache.ibatis.executor.Executor;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.MappedStatement;
import org.apache.ibatis.plugin.Interceptor;
import org.apache.ibatis.plugin.Intercepts;
import org.apache.ibatis.plugin.Invocation;
import org.apache.ibatis.plugin.Plugin;
import org.apache.ibatis.plugin.Signature;
import org.apache.ibatis.session.ResultHandler;
import org.apache.ibatis.session.RowBounds;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * MyBatis SQL 耗时拦截器。
 *
 * <p>统计每次查询/更新的实际耗时（毫秒）：
 * <ul>
 *   <li>若处于 HTTP 请求线程中，将次数与耗时累加到 {@link SqlTimingContext}，供浏览器 F12 {@code Server-Timing} 展示；</li>
 *   <li>若单条 SQL 耗时超过阈值（默认 {@code 100ms}），输出脱敏的参数化慢 SQL 警告日志（含所属 Mapper 与请求 URI）。</li>
 * </ul>
 * 仅记录参数化 SQL 模板（保留 {@code ?} 占位符），绝不把明文参数（密码、令牌、手机号等）写入日志。</p>
 */
@Slf4j
@Component
@Intercepts({
        @Signature(type = Executor.class, method = "update", args = {MappedStatement.class, Object.class}),
        @Signature(type = Executor.class, method = "query", args = {MappedStatement.class, Object.class, RowBounds.class, ResultHandler.class})
})
public class SqlTimingMyBatisInterceptor implements Interceptor {

    private static final int MAX_SQL_LOG_LENGTH = 800;

    @Value("${zhiguang.sql-timing.enabled:true}")
    private boolean enabled;

    @Value("${zhiguang.sql-timing.slow-ms:100}")
    private long slowMs;

    @Override
    public Object intercept(Invocation invocation) throws Throwable {
        if (!enabled) {
            return invocation.proceed();
        }
        Object[] args = invocation.getArgs();
        MappedStatement ms = (MappedStatement) args[0];
        Object parameter = args.length > 1 ? args[1] : null;
        String shortMapper = shortenMapperId(ms.getId());

        long startNanos = System.nanoTime();
        try {
            return invocation.proceed();
        } finally {
            long elapsedNanos = System.nanoTime() - startNanos;
            SqlTimingContext.Stats stats = SqlTimingContext.current();
            if (stats != null) {
                stats.recordSql(elapsedNanos, shortMapper);
            }
            long elapsedMs = elapsedNanos / 1_000_000L;
            if (elapsedMs >= slowMs) {
                String uri = stats != null ? stats.getRequestUri() : "background";
                String sql = extractParameterizedSql(ms, parameter);
                log.warn("[SLOW-SQL] {}ms uri={} mapper={} sql={}", elapsedMs, uri, shortMapper, sql);
            }
        }
    }

    @Override
    public Object plugin(Object target) {
        return target instanceof Executor ? Plugin.wrap(target, this) : target;
    }

    static String shortenMapperId(String id) {
        if (id == null || id.isEmpty()) {
            return "unknown";
        }
        int lastDot = id.lastIndexOf('.');
        if (lastDot <= 0) {
            return id;
        }
        int prevDot = id.lastIndexOf('.', lastDot - 1);
        return prevDot >= 0 ? id.substring(prevDot + 1) : id;
    }

    static String normalizeSql(BoundSql boundSql) {
        String sql = boundSql.getSql().replaceAll("\\s+", " ").trim();
        if (sql.length() > MAX_SQL_LOG_LENGTH) {
            return sql.substring(0, MAX_SQL_LOG_LENGTH) + "...(truncated)";
        }
        return sql;
    }

    private String extractParameterizedSql(MappedStatement ms, Object parameter) {
        try {
            return normalizeSql(ms.getBoundSql(parameter));
        } catch (Exception ex) {
            return "<sql-extract-error: " + ex.getMessage() + ">";
        }
    }
}
