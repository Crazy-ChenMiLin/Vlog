package com.tongji.mcp.service;

import com.fasterxml.jackson.databind.JsonNode;

/**
 * MCP（Model Context Protocol）服务接口：处理 JSON-RPC 请求并执行工具调用。
 */
public interface McpService {

    /**
     * 处理一次 JSON-RPC 请求。
     *
     * @param request JSON-RPC 2.0 请求体
     * @return 响应体；通知类请求（无 id / notifications/*）返回 null，表示无需响应
     */
    JsonNode handle(JsonNode request);
}
