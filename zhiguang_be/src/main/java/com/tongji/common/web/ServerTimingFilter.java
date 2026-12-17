package com.tongji.common.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Locale;

/**
 * 请求级耗时统计与浏览器 F12 {@code Server-Timing} 兜底过滤器。
 *
 * <p>职责：
 * <ol>
 *   <li>在同步请求进入前初始化 {@link SqlTimingContext}，结束后立即清理，防止线程复用污染；</li>
 *   <li>对于 {@link ServerTimingResponseAdvice} 未覆盖的空响应体或异常短路响应，在同步响应未提交时兜底写入
 *       {@code Server-Timing} 与 {@code Timing-Allow-Origin}（若请求已转入 Servlet 异步派发则跳过写头，
 *       避免与异步线程竞态）；</li>
 *   <li>若单次请求累计查库耗时过长或查询次数过多（典型如循环查库 N+1），输出汇总警告日志。</li>
 * </ol>
 * 注意：绝不在 {@link com.tongji.auth.config.SecurityConfig} 中重复注册该过滤器。</p>
 */
@Slf4j
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
public class ServerTimingFilter extends OncePerRequestFilter {

    public static final String HEADER_SERVER_TIMING = "Server-Timing";
    public static final String HEADER_TIMING_ALLOW_ORIGIN = "Timing-Allow-Origin";

    @Value("${zhiguang.sql-timing.enabled:true}")
    private boolean enabled;

    @Value("${zhiguang.sql-timing.slow-request-db-ms:200}")
    private long slowRequestDbMs;

    @Value("${zhiguang.sql-timing.many-queries-threshold:15}")
    private int manyQueriesThreshold;

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        if (!enabled) {
            return true;
        }
        String uri = request.getRequestURI();
        return uri.startsWith("/actuator") || uri.startsWith("/swagger-ui") || uri.startsWith("/v3/api-docs");
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        SqlTimingContext.Stats stats = SqlTimingContext.start(request.getMethod() + " " + request.getRequestURI());
        try {
            filterChain.doFilter(request, response);
        } finally {
            try {
                long nowNanos = System.nanoTime();
                if (!request.isAsyncStarted() && !stats.isHeadersWritten() && !response.isCommitted()) {
                    response.setHeader(HEADER_SERVER_TIMING, SqlTimingContext.formatServerTimingHeader(stats, nowNanos));
                    response.setHeader(HEADER_TIMING_ALLOW_ORIGIN, "*");
                    stats.markHeadersWritten();
                }
                logSlowOrChattyRequestIfNeeded(stats, nowNanos);
            } finally {
                SqlTimingContext.clear();
            }
        }
    }

    private void logSlowOrChattyRequestIfNeeded(SqlTimingContext.Stats stats, long nowNanos) {
        long dbMs = stats.getTotalSqlNanos() / 1_000_000L;
        if (dbMs < slowRequestDbMs && stats.getSqlCount() < manyQueriesThreshold) {
            return;
        }
        double totalMs = Math.max(0L, nowNanos - stats.getRequestStartNanos()) / 1_000_000.0;
        double exactDbMs = stats.getTotalSqlNanos() / 1_000_000.0;
        double maxMs = stats.getSlowestSqlNanos() / 1_000_000.0;
        log.warn(
                "[SLOW-DB-REQUEST] uri={} total={}ms db={}ms queries={} slowest={}({}ms)",
                stats.getRequestUri(),
                String.format(Locale.ROOT, "%.1f", totalMs),
                String.format(Locale.ROOT, "%.1f", exactDbMs),
                stats.getSqlCount(),
                stats.getSlowestMapperMethod(),
                String.format(Locale.ROOT, "%.1f", maxMs)
        );
    }
}
