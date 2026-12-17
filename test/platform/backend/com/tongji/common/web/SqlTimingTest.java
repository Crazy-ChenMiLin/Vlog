package com.tongji.common.web;

import jakarta.servlet.FilterChain;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.MappedStatement;
import org.apache.ibatis.mapping.ParameterMapping;
import org.apache.ibatis.mapping.SqlCommandType;
import org.apache.ibatis.plugin.Invocation;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SqlTimingTest {

    @AfterEach
    void tearDown() {
        SqlTimingContext.clear();
    }

    @Test
    void shouldAccumulateSqlTimingsAndFormatServerTimingHeader() {
        long startNanos = 1_000_000_000L;
        SqlTimingContext.Stats stats = SqlTimingContext.start("GET /api/v1/knowposts/feed");
        ReflectionTestUtils.setField(stats, "requestStartNanos", startNanos);

        stats.recordSql(12_500_000L, "KnowPostMapper.listFeedPublic");
        stats.recordSql(3_000_000L, "UserMapper.findById");

        String header = SqlTimingContext.formatServerTimingHeader(stats, startNanos + 25_000_000L);
        assertEquals(
                "total;dur=25.0, db;dur=15.5;desc=\"2 queries\", db-max;dur=12.5;desc=\"KnowPostMapper.listFeedPublic\"",
                header
        );
    }

    @Test
    void shouldSetServerTimingHeaderViaFilterAndClearThreadLocal() throws Exception {
        ServerTimingFilter filter = new ServerTimingFilter();
        ReflectionTestUtils.setField(filter, "enabled", true);
        ReflectionTestUtils.setField(filter, "slowRequestDbMs", 5000L);
        ReflectionTestUtils.setField(filter, "manyQueriesThreshold", 100);

        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/knowposts/feed");
        MockHttpServletResponse response = new MockHttpServletResponse();

        FilterChain chain = (req, res) -> {
            SqlTimingContext.Stats current = SqlTimingContext.current();
            current.recordSql(8_000_000L, "KnowPostMapper.listFeedPublic");
        };

        filter.doFilter(request, response, chain);

        String header = response.getHeader(ServerTimingFilter.HEADER_SERVER_TIMING);
        assertTrue(header != null && header.contains("db;dur="));
        assertTrue(header.contains("1 queries"));
        assertEquals("*", response.getHeader(ServerTimingFilter.HEADER_TIMING_ALLOW_ORIGIN));
        assertNull(SqlTimingContext.current());
    }

    @Test
    void shouldFormatBoundSqlParametersSafely() {
        Configuration cfg = new Configuration();
        List<ParameterMapping> mappings = List.of(
                new ParameterMapping.Builder(cfg, "status", String.class).build(),
                new ParameterMapping.Builder(cfg, "limit", Integer.class).build()
        );
        BoundSql boundSql = new BoundSql(
                cfg,
                "SELECT id FROM know_posts\n WHERE status = ? LIMIT ?",
                mappings,
                Map.of("status", "published", "limit", 20)
        );

        String formatted = SqlTimingMyBatisInterceptor.formatBoundSql(cfg, boundSql);
        assertEquals("SELECT id FROM know_posts WHERE status = 'published' LIMIT 20", formatted);
    }

    @Test
    void shouldRecordInvocationThroughMyBatisInterceptor() throws Throwable {
        SqlTimingMyBatisInterceptor interceptor = new SqlTimingMyBatisInterceptor();
        ReflectionTestUtils.setField(interceptor, "enabled", true);
        ReflectionTestUtils.setField(interceptor, "slowMs", 1000L);

        Configuration cfg = new Configuration();
        MappedStatement ms = new MappedStatement.Builder(
                cfg,
                "com.tongji.knowpost.mapper.KnowPostMapper.listFeedPublic",
                param -> new BoundSql(cfg, "SELECT 1", List.of(), param),
                SqlCommandType.SELECT
        ).build();

        SqlTimingContext.Stats stats = SqlTimingContext.start("GET /api/v1/knowposts/feed");
        DummyExecutor target = new DummyExecutor();
        Invocation invocation = new Invocation(
                target,
                DummyExecutor.class.getMethod("ping", MappedStatement.class, Object.class),
                new Object[]{ms, null}
        );

        Object result = interceptor.intercept(invocation);
        assertEquals("ok", result);
        assertEquals(1, stats.getSqlCount());
        assertEquals("KnowPostMapper.listFeedPublic", stats.getSlowestMapperMethod());
    }

    public static class DummyExecutor {
        public String ping(MappedStatement ms, Object param) {
            return "ok";
        }
    }
}
