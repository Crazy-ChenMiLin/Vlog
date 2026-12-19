package com.tongji.mcp.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.tongji.mcp.service.McpService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * MCP（Model Context Protocol）服务入口：Streamable HTTP，单次 POST 完成 JSON-RPC 交互。
 * 公开只读工具，供外部 AI 客户端检索与读取知光公开内容。
 */
@RestController
@RequestMapping("/api/v1/mcp")
@RequiredArgsConstructor
@Tag(name = "MCP · 模型上下文协议", description = "面向外部 AI 客户端的 MCP 服务：知文搜索、详情、Markdown、Feed 与资讯读取")
public class McpController {

    private final McpService mcpService;

    @Operation(summary = "MCP JSON-RPC 入口",
            description = "公开访问、无需鉴权；支持 initialize、ping、tools/list、tools/call（含全部 OpenAPI 操作代理），通知类请求返回 202；Authorization 请求头会透传给代理工具。")
    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<JsonNode> rpc(@RequestBody JsonNode request,
                                       @RequestHeader(value = "Authorization", required = false) String authorization,
                                       @RequestHeader(value = "X-Agent-Internal-Token", required = false) String internalToken) {
        JsonNode response = mcpService.handle(request, authorization, internalToken);
        if (response == null) {
            return ResponseEntity.accepted().build();
        }
        return ResponseEntity.ok(response);
    }
}
