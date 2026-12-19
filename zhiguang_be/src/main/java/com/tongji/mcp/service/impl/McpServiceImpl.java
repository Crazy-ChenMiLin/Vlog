package com.tongji.mcp.service.impl;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.tongji.botpost.service.BotPostFeedService;
import com.tongji.geo.GeoService;
import com.tongji.knowpost.service.KnowPostFeedService;
import com.tongji.knowpost.service.KnowPostService;
import com.tongji.mcp.service.McpService;
import com.tongji.mcp.service.OpenApiToolService;
import com.tongji.search.service.SearchService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Set;

/**
 * MCP 服务实现：JSON-RPC 2.0 分发。
 * 工具分两类：
 * 1) 内置精选只读工具（7 个，直接调用领域服务，面向匿名检索阅读）；
 * 2) OpenAPI 全量代理工具（由 OpenApiToolService 按 /v3/api-docs 自动生成，覆盖除 SSE/MCP 自身外的全部接口，
 *    支持 Authorization / X-Agent-Internal-Token 透传与 accessToken 参数）。
 */
@Service
@RequiredArgsConstructor
public class McpServiceImpl implements McpService {

    private static final String PROTOCOL_VERSION = "2025-06-18";
    private static final List<String> SUPPORTED_VERSIONS = List.of("2025-06-18", "2025-03-26", "2024-11-05");
    private static final String SERVER_NAME = "zhiguang";
    private static final String SERVER_VERSION = "1.0.0";
    private static final String INSTRUCTIONS =
            "知光是一个知识社区。内置工具：搜索知文、按 ID 读取知文详情或 Markdown 原文、读取首页知文流、读取抓取的资讯 Feed 与来源频道、读取站点目录。"
                    + "另有全部后端接口对应的工具（名称即 operationId，参数为 path/query/body/accessToken），需登录的接口请先在 MCP 连接上配置 Authorization 头或先在 arguments.accessToken 传 accessToken。";
    private static final Set<String> FRIENDLY_TOOLS = Set.of(
            "search_posts", "get_post", "get_post_markdown", "get_feed",
            "list_news", "list_news_channels", "get_site_directory");

    private final ObjectMapper objectMapper;
    private final SearchService searchService;
    private final KnowPostService knowPostService;
    private final KnowPostFeedService knowPostFeedService;
    private final BotPostFeedService botPostFeedService;
    private final GeoService geoService;
    private final OpenApiToolService openApiToolService;

    @Override
    public JsonNode handle(JsonNode request, String authorization, String internalToken) {
        if (request == null || !request.isObject()) {
            return error(null, -32600, "Invalid Request");
        }
        JsonNode id = request.has("id") ? request.get("id") : null;
        String method = request.path("method").asText(null);
        if (method == null || method.isBlank()) {
            return error(id, -32600, "Invalid Request: method required");
        }
        if (method.startsWith("notifications/")) {
            return null;
        }
        JsonNode params = request.path("params");
        return switch (method) {
            case "initialize" -> success(id, initialize(params));
            case "ping" -> success(id, objectMapper.createObjectNode());
            case "tools/list" -> success(id, resultOfTools());
            case "tools/call" -> callTool(id, params, authorization, internalToken);
            default -> error(id, -32601, "Method not found: " + method);
        };
    }

    private ObjectNode initialize(JsonNode params) {
        String requested = params.path("protocolVersion").asText("");
        String version = SUPPORTED_VERSIONS.contains(requested) ? requested : PROTOCOL_VERSION;
        ObjectNode result = objectMapper.createObjectNode();
        result.put("protocolVersion", version);
        result.set("capabilities", objectMapper.valueToTree(MapHolder.of("tools", MapHolder.of("listChanged", false))));
        result.set("serverInfo", objectMapper.valueToTree(MapHolder.of("name", SERVER_NAME, "version", SERVER_VERSION)));
        result.put("instructions", INSTRUCTIONS);
        return result;
    }

    private ObjectNode callTool(JsonNode id, JsonNode params, String authorization, String internalToken) {
        String name = params.path("name").asText(null);
        if (name == null || name.isBlank()) {
            return error(id, -32602, "Invalid params: name required");
        }
        JsonNode arguments = params.path("arguments");
        if (FRIENDLY_TOOLS.contains(name)) {
            return success(id, executeFriendly(name, arguments));
        }
        if (openApiToolService.hasTool(name)) {
            return success(id, openApiToolService.callTool(name, arguments, authorization, internalToken));
        }
        return success(id, errorResult("工具执行失败：未知工具：" + name));
    }

    private ObjectNode executeFriendly(String name, JsonNode arguments) {
        try {
            Object result = execute(name, arguments);
            String text = result instanceof String s ? s : writeJson(result);
            return toolResult(text, false);
        } catch (RuntimeException e) {
            String message = e.getMessage() == null || e.getMessage().isBlank()
                    ? e.getClass().getSimpleName() : e.getMessage();
            return errorResult("工具执行失败：" + message);
        }
    }

    private ObjectNode toolResult(String text, boolean isError) {
        ObjectNode result = objectMapper.createObjectNode();
        ObjectNode item = result.putArray("content").addObject();
        item.put("type", "text");
        item.put("text", text == null ? "" : text);
        result.put("isError", isError);
        return result;
    }

    private ObjectNode errorResult(String text) {
        return toolResult(text, true);
    }

    private Object execute(String name, JsonNode args) {
        return switch (name) {
            case "search_posts" -> {
                String query = requiredString(args, "query");
                int size = clamp(intArg(args, "size", 5), 1, 20);
                String tags = optionalString(args, "tags");
                String priceType = optionalString(args, "priceType");
                yield searchService.search(query, size, tags, null,
                        priceType == null ? "all" : priceType, null);
            }
            case "get_post" -> knowPostService.getDetail(longArg(args, "postId"), null);
            case "get_post_markdown" -> geoService.buildPostMarkdown(longArg(args, "postId"));
            case "get_feed" -> {
                int page = Math.max(intArg(args, "page", 1), 1);
                int size = clamp(intArg(args, "size", 10), 1, 50);
                String priceType = optionalString(args, "priceType");
                yield knowPostFeedService.getPublicFeed(page, size,
                        priceType == null ? "all" : priceType, null);
            }
            case "list_news" -> {
                int page = Math.max(intArg(args, "page", 1), 1);
                int size = clamp(intArg(args, "size", 20), 1, 50);
                yield botPostFeedService.getFeed(page, size, optionalString(args, "channel"));
            }
            case "list_news_channels" -> botPostFeedService.getChannels();
            case "get_site_directory" -> geoService.buildLlmsTxt();
            default -> throw new IllegalArgumentException("未知工具：" + name);
        };
    }

    private ObjectNode resultOfTools() {
        ObjectNode result = objectMapper.createObjectNode();
        ArrayNode tools = result.putArray("tools");
        tools.add(tool("search_posts", "在知光社区搜索公开知文。",
                obj("type", "object",
                        "properties", obj(
                                "query", obj("type", "string", "description", "搜索关键词"),
                                "size", obj("type", "integer", "minimum", 1, "maximum", 20,
                                        "description", "返回条数，默认 5"),
                                "tags", obj("type", "string", "description", "标签过滤，逗号分隔，可选"),
                                "priceType", obj("type", "string", "enum", List.of("all", "free", "paid"),
                                        "description", "价格筛选，默认 all")),
                        "required", List.of("query"))));
        tools.add(tool("get_post", "按 ID 读取知文详情；付费知文仅返回标题与摘要。",
                obj("type", "object",
                        "properties", obj("postId", obj("type", "integer", "description", "知文 ID")),
                        "required", List.of("postId"))));
        tools.add(tool("get_post_markdown", "按 ID 读取公开知文 Markdown 原文；付费未解锁只返回摘要。",
                obj("type", "object",
                        "properties", obj("postId", obj("type", "integer", "description", "知文 ID")),
                        "required", List.of("postId"))));
        tools.add(tool("get_feed", "分页读取知光首页公开知文流。",
                obj("type", "object",
                        "properties", obj(
                                "page", obj("type", "integer", "minimum", 1, "description", "页码，默认 1"),
                                "size", obj("type", "integer", "minimum", 1, "maximum", 50, "description", "每页条数，默认 10"),
                                "priceType", obj("type", "string", "enum", List.of("all", "free", "paid"),
                                        "description", "价格筛选，默认 all")))));
        tools.add(tool("list_news", "分页读取抓取的资讯 Feed。",
                obj("type", "object",
                        "properties", obj(
                                "page", obj("type", "integer", "minimum", 1, "description", "页码，默认 1"),
                                "size", obj("type", "integer", "minimum", 1, "maximum", 50, "description", "每页条数，默认 20"),
                                "channel", obj("type", "string", "description", "来源频道，可选")))));
        tools.add(tool("list_news_channels", "读取资讯来源频道及各自条数。",
                obj("type", "object", "properties", obj())));
        tools.add(tool("get_site_directory", "读取 llmstxt.org 格式的站点目录（站点介绍与最新公开知文）。",
                obj("type", "object", "properties", obj())));
        List<JsonNode> generated = openApiToolService.toolDefinitions();
        if (generated != null) {
            for (JsonNode extra : generated) {
                tools.add(extra);
            }
        }
        return result;
    }

    private ObjectNode tool(String name, String description, ObjectNode inputSchema) {
        ObjectNode tool = objectMapper.createObjectNode();
        tool.put("name", name);
        tool.put("description", description);
        tool.set("inputSchema", inputSchema);
        return tool;
    }

    private ObjectNode obj(Object... keyValues) {
        ObjectNode node = objectMapper.createObjectNode();
        for (int i = 0; i + 1 < keyValues.length; i += 2) {
            node.set(String.valueOf(keyValues[i]), objectMapper.valueToTree(keyValues[i + 1]));
        }
        return node;
    }

    private ObjectNode success(JsonNode id, JsonNode result) {
        ObjectNode response = base(id);
        response.set("result", result);
        return response;
    }

    private ObjectNode error(JsonNode id, int code, String message) {
        ObjectNode response = base(id);
        ObjectNode err = response.putObject("error");
        err.put("code", code);
        err.put("message", message);
        return response;
    }

    private ObjectNode base(JsonNode id) {
        ObjectNode response = objectMapper.createObjectNode();
        response.put("jsonrpc", "2.0");
        if (id != null) {
            response.set("id", id);
        }
        return response;
    }

    private String writeJson(Object value) {
        try {
            return objectMapper.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("序列化结果失败", e);
        }
    }

    private static String requiredString(JsonNode args, String field) {
        JsonNode node = args.path(field);
        if (!node.isTextual() || node.asText().isBlank()) {
            throw new IllegalArgumentException("参数 " + field + " 必须是非空字符串");
        }
        return node.asText().trim();
    }

    private static String optionalString(JsonNode args, String field) {
        JsonNode node = args.path(field);
        if (node.isMissingNode() || node.isNull()) {
            return null;
        }
        String value = node.asText("");
        return value.isBlank() ? null : value.trim();
    }

    private static long longArg(JsonNode args, String field) {
        JsonNode node = args.path(field);
        if (node.isIntegralNumber()) {
            return node.asLong();
        }
        if (node.isTextual() && !node.asText().isBlank()) {
            try {
                return Long.parseLong(node.asText().trim());
            } catch (NumberFormatException ignored) {
                // fall through
            }
        }
        throw new IllegalArgumentException("参数 " + field + " 必须是整数");
    }

    private static int intArg(JsonNode args, String field, int defaultValue) {
        JsonNode node = args.path(field);
        if (node.isMissingNode() || node.isNull()) {
            return defaultValue;
        }
        if (node.isIntegralNumber()) {
            return node.asInt();
        }
        if (node.isTextual() && !node.asText().isBlank()) {
            try {
                return Integer.parseInt(node.asText().trim());
            } catch (NumberFormatException ignored) {
                // fall through
            }
        }
        throw new IllegalArgumentException("参数 " + field + " 必须是整数");
    }

    private static int clamp(int value, int min, int max) {
        return Math.min(Math.max(value, min), max);
    }

    /** 仅用于组装少量固定结构的静态 map，避免 Map.of 的泛型推断问题。 */
    private static final class MapHolder {
        private MapHolder() {
        }

        static java.util.Map<String, Object> of(String k1, Object v1) {
            java.util.Map<String, Object> map = new java.util.LinkedHashMap<>();
            map.put(k1, v1);
            return map;
        }

        static java.util.Map<String, Object> of(String k1, Object v1, String k2, Object v2) {
            java.util.Map<String, Object> map = of(k1, v1);
            map.put(k2, v2);
            return map;
        }
    }
}
