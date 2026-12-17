package com.tongji.common.web;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.MethodParameter;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.MediaType;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyAdvice;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyEmitter;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

/**
 * 在响应体序列化写入网络流之前注入 {@code Server-Timing} 响应头。
 *
 * <p>如果在 {@code Filter} 的 {@code doFilter} 返回后才写响应头，大体积 JSON 响应往往已刷新提交（committed），
 * 导致浏览器 F12 收不到头信息；通过 {@link ResponseBodyAdvice} 在 Jackson 写体前注入，可确保
 * 所有同步 JSON 接口稳定将数据库耗时传回 F12 Network → Timing 面板。异步流式响应（{@link ResponseBodyEmitter}、
 * {@link StreamingResponseBody}、SSE）自动跳过，避免跨线程时序问题。</p>
 */
@RestControllerAdvice
@Order(Ordered.LOWEST_PRECEDENCE)
public class ServerTimingResponseAdvice implements ResponseBodyAdvice<Object> {

    @Value("${zhiguang.sql-timing.enabled:true}")
    private boolean enabled;

    @Override
    public boolean supports(MethodParameter returnType, Class<? extends HttpMessageConverter<?>> converterType) {
        if (!enabled) {
            return false;
        }
        Class<?> paramType = returnType.getParameterType();
        return !ResponseBodyEmitter.class.isAssignableFrom(paramType)
                && !StreamingResponseBody.class.isAssignableFrom(paramType);
    }

    @Override
    public Object beforeBodyWrite(
            Object body,
            MethodParameter returnType,
            MediaType selectedContentType,
            Class<? extends HttpMessageConverter<?>> selectedConverterType,
            ServerHttpRequest request,
            ServerHttpResponse response
    ) {
        if (MediaType.TEXT_EVENT_STREAM.isCompatibleWith(selectedContentType)) {
            return body;
        }
        SqlTimingContext.Stats stats = SqlTimingContext.current();
        if (stats != null && !stats.isHeadersWritten()) {
            response.getHeaders().set(
                    ServerTimingFilter.HEADER_SERVER_TIMING,
                    SqlTimingContext.formatServerTimingHeader(stats, System.nanoTime())
            );
            response.getHeaders().set(ServerTimingFilter.HEADER_TIMING_ALLOW_ORIGIN, "*");
            stats.markHeadersWritten();
        }
        return body;
    }
}
