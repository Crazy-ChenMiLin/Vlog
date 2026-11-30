package com.tongji.auth.util;

import com.tongji.auth.pojo.dto.ClientInfo;
import jakarta.servlet.http.HttpServletRequest;

/**
 * 从请求解析客户端信息（IP / UA），用于登录审计。
 */
public final class ClientInfoResolver {

    private ClientInfoResolver() {
    }

    public static ClientInfo from(HttpServletRequest request) {
        return new ClientInfo(resolveIp(request), request.getHeader("User-Agent"));
    }

    /**
     * 优先取代理头里的第一个地址，取不到再用连接地址。
     */
    public static String resolveIp(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].trim();
        }
        String realIp = request.getHeader("X-Real-IP");
        if (realIp != null && !realIp.isBlank()) {
            return realIp.trim();
        }
        return request.getRemoteAddr();
    }
}
