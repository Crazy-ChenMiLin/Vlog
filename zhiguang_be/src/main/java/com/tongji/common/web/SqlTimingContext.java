package com.tongji.common.web;

import java.util.Locale;

/**
 * 请求级 SQL 耗时上下文（基于 {@link ThreadLocal}）。
 *
 * <p>配合 {@link ServerTimingFilter}、{@link SqlTimingMyBatisInterceptor} 与
 * {@link ServerTimingResponseAdvice} 使用：在单次 HTTP 请求生命周期内汇总所有 MyBatis SQL 的
 * 执行次数、累计耗时与最慢单条 SQL，最终通过 W3C {@code Server-Timing} 响应头透传给浏览器 F12。</p>
 */
public final class SqlTimingContext {

    private static final ThreadLocal<Stats> HOLDER = new ThreadLocal<>();

    private SqlTimingContext() {
    }

    /**
     * 为当前请求线程开启耗时统计上下文。
     */
    public static Stats start(String requestUri) {
        Stats stats = new Stats(System.nanoTime(), requestUri);
        HOLDER.set(stats);
        return stats;
    }

    /**
     * 获取当前线程的耗时统计；非 HTTP 请求线程（如定时任务、Kafka 消费线程）返回 {@code null}。
     */
    public static Stats current() {
        return HOLDER.get();
    }

    /**
     * 清理当前线程上下文，防止线程池复用导致的脏数据或内存泄漏。
     */
    public static void clear() {
        HOLDER.remove();
    }

    /**
     * 格式化符合 W3C Server-Timing 规范的响应头值，供浏览器 DevTools Network → Timing 面板直接渲染。
     */
    public static String formatServerTimingHeader(Stats stats, long nowNanos) {
        double totalMs = Math.max(0L, nowNanos - stats.getRequestStartNanos()) / 1_000_000.0;
        double dbMs = stats.getTotalSqlNanos() / 1_000_000.0;
        StringBuilder sb = new StringBuilder(128);
        sb.append(String.format(Locale.ROOT, "total;dur=%.1f", totalMs));
        sb.append(String.format(Locale.ROOT, ", db;dur=%.1f;desc=\"%d queries\"", dbMs, stats.getSqlCount()));
        if (stats.getSqlCount() > 0 && stats.getSlowestMapperMethod() != null) {
            double maxMs = stats.getSlowestSqlNanos() / 1_000_000.0;
            String safeDesc = sanitizeDesc(stats.getSlowestMapperMethod());
            sb.append(String.format(Locale.ROOT, ", db-max;dur=%.1f;desc=\"%s\"", maxMs, safeDesc));
        }
        return sb.toString();
    }

    private static String sanitizeDesc(String raw) {
        return raw.replace('"', '\'').replace('\r', ' ').replace('\n', ' ');
    }

    /**
     * 单次 HTTP 请求的 SQL 耗时统计对象（仅在请求线程内读写）。
     */
    public static final class Stats {
        private final long requestStartNanos;
        private final String requestUri;
        private int sqlCount;
        private long totalSqlNanos;
        private long slowestSqlNanos;
        private String slowestMapperMethod;
        private boolean headersWritten;

        private Stats(long requestStartNanos, String requestUri) {
            this.requestStartNanos = requestStartNanos;
            this.requestUri = requestUri;
        }

        public void recordSql(long elapsedNanos, String mapperMethod) {
            this.sqlCount++;
            this.totalSqlNanos += elapsedNanos;
            if (elapsedNanos >= this.slowestSqlNanos) {
                this.slowestSqlNanos = elapsedNanos;
                this.slowestMapperMethod = mapperMethod;
            }
        }

        public long getRequestStartNanos() {
            return requestStartNanos;
        }

        public String getRequestUri() {
            return requestUri;
        }

        public int getSqlCount() {
            return sqlCount;
        }

        public long getTotalSqlNanos() {
            return totalSqlNanos;
        }

        public long getSlowestSqlNanos() {
            return slowestSqlNanos;
        }

        public String getSlowestMapperMethod() {
            return slowestMapperMethod;
        }

        public boolean isHeadersWritten() {
            return headersWritten;
        }

        public void markHeadersWritten() {
            this.headersWritten = true;
        }
    }
}
