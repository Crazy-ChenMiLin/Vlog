package com.tongji.common.web;

import lombok.extern.slf4j.Slf4j;
import org.apache.ibatis.executor.Executor;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.MappedStatement;
import org.apache.ibatis.mapping.ParameterMapping;
import org.apache.ibatis.mapping.ParameterMode;
import org.apache.ibatis.plugin.Interceptor;
import org.apache.ibatis.plugin.Intercepts;
import org.apache.ibatis.plugin.Invocation;
import org.apache.ibatis.plugin.Plugin;
import org.apache.ibatis.plugin.Signature;
import org.apache.ibatis.reflection.MetaObject;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.ResultHandler;
import org.apache.ibatis.session.RowBounds;
import org.apache.ibatis.type.TypeHandlerRegistry;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.text.DateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;

/**
 * MyBatis SQL 耗时拦截器。
 *
 * <p>统计每次查询/更新的实际耗时（毫秒）：
 * <ul>
 *   <li>若处于 HTTP 请求线程中，将次数与耗时累加到 {@link SqlTimingContext}，供浏览器 F12 {@code Server-Timing} 展示；</li>
 *   <li>若单条 SQL 耗时超过阈值（默认 {@code 100ms}），输出带真实参数的慢 SQL 警告日志（含所属 Mapper 与请求 URI）。</li>
 * </ul>
 * 仅在超阈值时才组装参数化 SQL 字符串，避免对正常请求带来额外内存或字符串拼接开销。</p>
 */
@Slf4j
@Component
@Intercepts({
        @Signature(type = Executor.class, method = "update", args = {MappedStatement.class, Object.class}),
        @Signature(type = Executor.class, method = "query", args = {MappedStatement.class, Object.class, RowBounds.class, ResultHandler.class})
})
public class SqlTimingMyBatisInterceptor implements Interceptor {

    private static final int MAX_SQL_LOG_LENGTH = 800;
    private static final int MAX_PARAM_LOG_LENGTH = 60;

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
                String sql = extractSqlSafely(ms, parameter);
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

    private String extractSqlSafely(MappedStatement ms, Object parameter) {
        try {
            BoundSql boundSql = ms.getBoundSql(parameter);
            String sql = formatBoundSql(ms.getConfiguration(), boundSql);
            if (sql.length() > MAX_SQL_LOG_LENGTH) {
                return sql.substring(0, MAX_SQL_LOG_LENGTH) + "...(truncated)";
            }
            return sql;
        } catch (Exception ex) {
            return "<sql-format-error: " + ex.getMessage() + ">";
        }
    }

    static String formatBoundSql(Configuration configuration, BoundSql boundSql) {
        String sql = boundSql.getSql().replaceAll("\\s+", " ").trim();
        List<ParameterMapping> parameterMappings = boundSql.getParameterMappings();
        if (parameterMappings == null || parameterMappings.isEmpty()) {
            return sql;
        }
        Object parameterObject = boundSql.getParameterObject();
        TypeHandlerRegistry typeHandlerRegistry = configuration != null ? configuration.getTypeHandlerRegistry() : null;
        MetaObject metaObject = (configuration != null && parameterObject != null)
                ? configuration.newMetaObject(parameterObject)
                : null;

        for (ParameterMapping mapping : parameterMappings) {
            if (mapping.getMode() == ParameterMode.OUT) {
                continue;
            }
            Object value = resolveParameterValue(boundSql, mapping.getProperty(), parameterObject, typeHandlerRegistry, metaObject);
            sql = sql.replaceFirst("\\?", Matcher.quoteReplacement(formatParamValue(value)));
        }
        return sql;
    }

    private static Object resolveParameterValue(
            BoundSql boundSql,
            String propertyName,
            Object parameterObject,
            TypeHandlerRegistry typeHandlerRegistry,
            MetaObject metaObject
    ) {
        if (boundSql.hasAdditionalParameter(propertyName)) {
            return boundSql.getAdditionalParameter(propertyName);
        }
        if (parameterObject == null) {
            return null;
        }
        if (typeHandlerRegistry != null && typeHandlerRegistry.hasTypeHandler(parameterObject.getClass())) {
            return parameterObject;
        }
        if (metaObject != null && metaObject.hasGetter(propertyName)) {
            return metaObject.getValue(propertyName);
        }
        return null;
    }

    private static String formatParamValue(Object obj) {
        if (obj == null) {
            return "NULL";
        }
        if (obj instanceof Number || obj instanceof Boolean) {
            return obj.toString();
        }
        String text;
        if (obj instanceof Date date) {
            text = DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.MEDIUM, Locale.ROOT).format(date);
        } else {
            text = obj.toString();
        }
        if (text.length() > MAX_PARAM_LOG_LENGTH) {
            text = text.substring(0, MAX_PARAM_LOG_LENGTH) + "...";
        }
        return "'" + text.replace("'", "''") + "'";
    }
}
