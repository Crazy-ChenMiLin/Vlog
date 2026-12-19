package com.tongji.mcp.service.impl;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.tongji.mcp.service.OpenApiToolService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 读取本机 /v3/api-docs，把每个非流式 HTTP 操作包装成 MCP 工具；
 * 工具调用按 operationId 还原路径/查询/请求体后转发到本机后端，鉴权头由调用方透传。
 */
@Service
public class OpenApiToolServiceImpl implements OpenApiToolService {

    private static final Logger log = LoggerFactory.getLogger(OpenApiToolServiceImpl.class);

    private static final Set<String> METHODS = Set.of("get", "post", "put", "patch", "delete");
    private static final Set<String> DROP_SCHEMA_KEYS = Set.of(
            "nullable", "readOnly", "writeOnly", "deprecated", "xml", "example", "externalDocs");
    private static final String SELF_PATH = "/api/v1/mcp";
    private static final Duration HTTP_TIMEOUT = Duration.ofSeconds(60);

    private final ObjectMapper mapper;
    private final String baseUrl;
    private final HttpClient http;
    private volatile Map<String, ToolSpec> tools;

    public OpenApiToolServiceImpl(ObjectMapper mapper, @Value("${server.port:18080}") int port) {
        this.mapper = mapper;
        this.baseUrl = "http://127.0.0.1:" + port;
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    }

    /** 测试用：指定后端基址（如本地假 HTTP 服务）。 */
    OpenApiToolServiceImpl(ObjectMapper mapper, String baseUrl) {
        this.mapper = mapper;
        this.baseUrl = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    }

    @Override
    public boolean hasTool(String name) {
        return name != null && registry().containsKey(name);
    }

    @Override
    public List<JsonNode> toolDefinitions() {
        List<JsonNode> out = new ArrayList<>();
        for (ToolSpec spec : registry().values()) {
            out.add(definition(spec));
        }
        return out;
    }

    @Override
    public JsonNode callTool(String name, JsonNode arguments, String authorization, String internalToken) {
        ToolSpec spec = registry().get(name);
        if (spec == null) {
            return toolResult("工具执行失败：未知工具：" + name, true);
        }
        JsonNode args = arguments == null || !arguments.isObject() ? mapper.createObjectNode() : arguments;
        try {
            HttpResult result = forward(spec, args, authorization, internalToken);
            if (result.status() >= 400) {
                return toolResult("HTTP " + result.status() + "：" + truncate(result.body(), 4000), true);
            }
            return toolResult(result.body(), false);
        } catch (Exception e) {
            String message = e.getMessage() == null || e.getMessage().isBlank()
                    ? e.getClass().getSimpleName() : e.getMessage();
            return toolResult("工具执行失败：" + message, true);
        }
    }

    private HttpResult forward(ToolSpec spec, JsonNode args, String authorization, String internalToken)
            throws IOException, InterruptedException {
        ObjectNode pathArgs = args.path("path").isObject() ? (ObjectNode) args.path("path") : mapper.createObjectNode();
        ObjectNode queryArgs = args.path("query").isObject() ? (ObjectNode) args.path("query") : mapper.createObjectNode();
        JsonNode body = args.get("body");

        String path = spec.pathTemplate;
        for (String p : spec.pathParams) {
            JsonNode v = pathArgs.get(p);
            if (v == null || v.isNull()) {
                throw new IllegalArgumentException("缺少路径参数：" + p);
            }
            path = path.replace("{" + p + "}", encodePath(v.asText()));
        }
        StringBuilder url = new StringBuilder(baseUrl).append(path);
        String sep = "?";
        Iterator<Map.Entry<String, JsonNode>> fields = queryArgs.fields();
        while (fields.hasNext()) {
            Map.Entry<String, JsonNode> f = fields.next();
            JsonNode value = f.getValue();
            if (value == null || value.isNull()) {
                continue;
            }
            List<String> values = new ArrayList<>();
            if (value.isArray()) {
                value.forEach(v -> values.add(v.asText()));
            } else {
                values.add(value.asText());
            }
            for (String v : values) {
                url.append(sep).append(encodeQuery(f.getKey())).append('=').append(encodeQuery(v));
                sep = "&";
            }
        }

        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(url.toString())).timeout(HTTP_TIMEOUT);
        HttpRequest.BodyPublisher publisher = HttpRequest.BodyPublishers.noBody();
        if (body != null && !body.isNull()) {
            publisher = HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body));
            builder.header("Content-Type", "application/json");
        }
        builder.method(spec.method, publisher);
        builder.header("Accept", "*/*");

        String token = args.path("accessToken").asText(null);
        if (token != null && !token.isBlank()) {
            builder.header("Authorization", token.startsWith("Bearer ") ? token : "Bearer " + token.trim());
        } else if (authorization != null && !authorization.isBlank()) {
            builder.header("Authorization", authorization);
        }
        if (internalToken != null && !internalToken.isBlank()) {
            builder.header("X-Agent-Internal-Token", internalToken);
        }
        HttpResponse<String> response = http.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        return new HttpResult(response.statusCode(), response.body());
    }

    private ObjectNode definition(ToolSpec spec) {
        ObjectNode tool = mapper.createObjectNode();
        tool.put("name", spec.name);
        tool.put("description", spec.description);
        ObjectNode schema = tool.putObject("inputSchema");
        schema.put("type", "object");
        ObjectNode properties = schema.putObject("properties");
        ArrayNode required = mapper.createArrayNode();
        if (!spec.pathParams.isEmpty()) {
            ObjectNode pathSchema = properties.putObject("path");
            pathSchema.put("type", "object");
            pathSchema.put("description", "路径参数");
            pathSchema.set("properties", spec.pathProperties);
            if (!spec.pathParams.isEmpty()) {
                pathSchema.set("required", mapper.valueToTree(spec.pathParams));
            }
            required.add("path");
        }
        if (!spec.queryProperties.isEmpty() || !spec.queryParams.isEmpty()) {
            ObjectNode querySchema = properties.putObject("query");
            querySchema.put("type", "object");
            querySchema.put("description", "查询参数");
            querySchema.set("properties", spec.queryProperties);
            if (!spec.queryParams.isEmpty()) {
                querySchema.set("required", mapper.valueToTree(spec.queryParams));
            }
        }
        if (spec.bodySchema != null) {
            properties.set("body", spec.bodySchema);
            if (spec.bodyRequired) {
                required.add("body");
            }
        }
        ObjectNode tokenSchema = properties.putObject("accessToken");
        tokenSchema.put("type", "string");
        tokenSchema.put("description", "可选；Bearer 访问令牌，覆盖 MCP 连接上的 Authorization 头（先调 login 或 token/refresh 获取）");
        if (!required.isEmpty()) {
            schema.set("required", required);
        }
        return tool;
    }

    private ObjectNode toolResult(String text, boolean isError) {
        ObjectNode result = mapper.createObjectNode();
        ObjectNode item = result.putArray("content").addObject();
        item.put("type", "text");
        item.put("text", text == null ? "" : text);
        result.put("isError", isError);
        return result;
    }

    private Map<String, ToolSpec> registry() {
        Map<String, ToolSpec> loaded = tools;
        if (loaded != null) {
            return loaded;
        }
        synchronized (this) {
            if (tools != null) {
                return tools;
            }
            tools = loadRegistry();
            return tools;
        }
    }

    private Map<String, ToolSpec> loadRegistry() {
        Map<String, ToolSpec> out = new LinkedHashMap<>();
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(baseUrl + "/v3/api-docs"))
                    .timeout(Duration.ofSeconds(15)).GET().build();
            HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (resp.statusCode() != 200) {
                log.warn("加载 OpenAPI 失败，状态码 {}，仅保留内置工具", resp.statusCode());
                return Collections.emptyMap();
            }
            JsonNode doc = mapper.readTree(resp.body());
            JsonNode paths = doc.path("paths");
            JsonNode components = doc.path("components").path("schemas");
            Iterator<Map.Entry<String, JsonNode>> pathIt = paths.fields();
            while (pathIt.hasNext()) {
                Map.Entry<String, JsonNode> pe = pathIt.next();
                String path = pe.getKey();
                if (SELF_PATH.equals(path)) {
                    continue;
                }
                Iterator<Map.Entry<String, JsonNode>> opIt = pe.getValue().fields();
                while (opIt.hasNext()) {
                    Map.Entry<String, JsonNode> oe = opIt.next();
                    String method = oe.getKey();
                    if (!METHODS.contains(method)) {
                        continue;
                    }
                    ToolSpec spec = buildSpec(path, method, oe.getValue(), components, doc);
                    if (spec != null) {
                        out.putIfAbsent(spec.name, spec);
                    }
                }
            }
            log.info("MCP OpenAPI 工具注册 {} 个", out.size());
        } catch (Exception e) {
            log.warn("加载 OpenAPI 失败：{}", String.valueOf(e.getMessage()));
            return Collections.emptyMap();
        }
        return out;
    }

    private ToolSpec buildSpec(String path, String method, JsonNode op, JsonNode components, JsonNode doc) {
        String operationId = op.path("operationId").asText("");
        if (operationId.isBlank()) {
            return null;
        }
        if (isStreaming(op)) {
            return null;
        }
        List<String> pathParams = new ArrayList<>();
        List<String> queryParams = new ArrayList<>();
        ObjectNode pathProps = mapper.createObjectNode();
        ObjectNode queryProps = mapper.createObjectNode();
        for (JsonNode param : op.path("parameters")) {
            String in = param.path("in").asText("");
            String name = param.path("name").asText("");
            if (name.isBlank()) {
                continue;
            }
            JsonNode schema = resolveSchema(param.path("schema"), components, new LinkedHashSet<>(), 0);
            if (!param.path("description").asText("").isBlank() && schema.isObject() && !schema.has("description")) {
                ((ObjectNode) schema).put("description", param.path("description").asText());
            }
            if ("path".equals(in)) {
                pathParams.add(name);
                pathProps.set(name, schema);
            } else if ("query".equals(in)) {
                if (param.path("required").asBoolean(false)) {
                    queryParams.add(name);
                }
                queryProps.set(name, schema);
            }
        }
        JsonNode bodySchema = null;
        boolean bodyRequired = false;
        JsonNode requestBody = op.path("requestBody");
        if (requestBody.isObject()) {
            JsonNode json = requestBody.path("content").path("application/json").path("schema");
            if (!json.isMissingNode() && !json.isNull()) {
                bodySchema = resolveSchema(json, components, new LinkedHashSet<>(), 0);
                bodyRequired = requestBody.path("required").asBoolean(false);
            }
        }
        String tag = op.path("tags").isArray() && !op.path("tags").isEmpty()
                ? op.path("tags").get(0).asText("") : "";
        String summary = op.path("summary").asText("");
        String description = op.path("description").asText("");
        StringBuilder desc = new StringBuilder();
        if (!tag.isBlank()) {
            desc.append("[").append(tag).append("] ");
        }
        if (!summary.isBlank()) {
            desc.append(summary);
        }
        if (!description.isBlank()) {
            if (!summary.isBlank()) {
                desc.append(" — ");
            }
            desc.append(description);
        }
        desc.append(" （").append(method.toUpperCase()).append(" ").append(path);
        if (bodySchema == null && requestBody.isObject()) {
            desc.append("；非 JSON 请求体，本工具不支持提交");
        }
        desc.append("）");
        return new ToolSpec(operationId, method.toUpperCase(), path, desc.toString(),
                List.copyOf(pathParams), List.copyOf(queryParams), pathProps, queryProps, bodySchema, bodyRequired);
    }

    private boolean isStreaming(JsonNode op) {
        JsonNode responses = op.path("responses");
        Iterator<Map.Entry<String, JsonNode>> it = responses.fields();
        while (it.hasNext()) {
            JsonNode content = it.next().getValue().path("content");
            if (content.has("text/event-stream")) {
                return true;
            }
        }
        return false;
    }

    private JsonNode resolveSchema(JsonNode schema, JsonNode components, Set<String> seen, int depth) {
        if (schema == null || schema.isMissingNode() || schema.isNull()) {
            return mapper.createObjectNode();
        }
        if (depth > 6) {
            return mapper.createObjectNode();
        }
        if (schema.has("$ref")) {
            String ref = schema.get("$ref").asText("");
            String prefix = "#/components/schemas/";
            if (ref.startsWith(prefix)) {
                String key = ref.substring(prefix.length());
                if (seen.contains(key)) {
                    return mapper.createObjectNode();
                }
                JsonNode target = components.path(key);
                if (target.isMissingNode() || target.isNull()) {
                    return mapper.createObjectNode();
                }
                Set<String> next = new LinkedHashSet<>(seen);
                next.add(key);
                return resolveSchema(target, components, next, depth + 1);
            }
            return mapper.createObjectNode();
        }
        if (schema.isArray()) {
            ArrayNode arr = mapper.createArrayNode();
            for (JsonNode item : schema) {
                arr.add(resolveSchema(item, components, seen, depth + 1));
            }
            return arr;
        }
        if (schema.isObject()) {
            ObjectNode out = mapper.createObjectNode();
            Iterator<Map.Entry<String, JsonNode>> it = schema.fields();
            while (it.hasNext()) {
                Map.Entry<String, JsonNode> e = it.next();
                if (DROP_SCHEMA_KEYS.contains(e.getKey())) {
                    continue;
                }
                String key = e.getKey();
                if ("properties".equals(key) && e.getValue().isObject()) {
                    ObjectNode props = mapper.createObjectNode();
                    Iterator<Map.Entry<String, JsonNode>> pit = e.getValue().fields();
                    while (pit.hasNext()) {
                        Map.Entry<String, JsonNode> pe = pit.next();
                        props.set(pe.getKey(), resolveSchema(pe.getValue(), components, seen, depth + 1));
                    }
                    out.set("properties", props);
                } else if ("items".equals(key) || "additionalProperties".equals(key) || "not".equals(key)
                        || "allOf".equals(key) || "oneOf".equals(key) || "anyOf".equals(key)) {
                    out.set(key, resolveSchema(e.getValue(), components, seen, depth + 1));
                } else {
                    out.set(key, e.getValue().deepCopy());
                }
            }
            return out;
        }
        return schema.deepCopy();
    }

    private static String encodePath(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20");
    }

    private static String encodeQuery(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }

    private static String truncate(String s, int max) {
        if (s == null) {
            return "";
        }
        return s.length() <= max ? s : s.substring(0, max) + "…（已截断）";
    }

    private record HttpResult(int status, String body) {}

    private record ToolSpec(
            String name,
            String method,
            String pathTemplate,
            String description,
            List<String> pathParams,
            List<String> queryParams,
            ObjectNode pathProperties,
            ObjectNode queryProperties,
            JsonNode bodySchema,
            boolean bodyRequired) {}
}
