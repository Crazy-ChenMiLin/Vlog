package com.tongji.mcp.service;

import com.fasterxml.jackson.databind.JsonNode;

import java.util.List;

/**
 * 把后端全部 OpenAPI 操作自动包装成 MCP 工具（JSON-RPC tools/call 转发到本机 HTTP 接口）。
 */
public interface OpenApiToolService {

    /** 是否包含该工具（operationId）。 */
    boolean hasTool(String name);

    /** 生成 tools/list 中对应的工具定义（MCP inputSchema）。 */
    List<JsonNode> toolDefinitions();

    /**
     * 执行一次工具调用。
     *
     * @param name           operationId
     * @param arguments      MCP arguments：path / query / body / accessToken
     * @param authorization  调用方传入的 Authorization 头（可空）
     * @param internalToken  调用方传入的 X-Agent-Internal-Token 头（可空）
     * @return {content:[...], isError} 结构的 MCP 工具结果
     */
    JsonNode callTool(String name, JsonNode arguments, String authorization, String internalToken);
}
