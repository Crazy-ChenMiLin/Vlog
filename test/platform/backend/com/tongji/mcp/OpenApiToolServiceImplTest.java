package com.tongji.mcp.service.impl;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

@Tag("unit")
class OpenApiToolServiceImplTest {

    private static final String DOCS = """
            {
              "openapi": "3.0.1",
              "paths": {
                "/api/v1/demo/{id}": {
                  "get": {
                    "operationId": "getDemo",
                    "tags": ["演示"],
                    "summary": "读演示",
                    "description": "公开调用",
                    "parameters": [
                      {"name": "id", "in": "path", "required": true, "schema": {"type": "string"}},
                      {"name": "verbose", "in": "query", "required": false, "schema": {"type": "boolean"}},
                      {"name": "limit", "in": "query", "required": false, "schema": {"type": "integer", "minimum": 1}}
                    ],
                    "responses": {"200": {"description": "OK", "content": {"application/json": {"schema": {"type": "object"}}}}}
                  }
                },
                "/api/v1/demo": {
                  "post": {
                    "operationId": "createDemo",
                    "tags": ["演示"],
                    "summary": "创建演示",
                    "requestBody": {
                      "required": true,
                      "content": {"application/json": {"schema": {"$ref": "#/components/schemas/DemoCreate"}}}
                    },
                    "responses": {"200": {"description": "OK", "content": {"application/json": {"schema": {"type": "object"}}}}}
                  }
                },
                "/api/v1/stream": {
                  "post": {
                    "operationId": "sseDemo",
                    "responses": {"200": {"description": "OK", "content": {"text/event-stream": {"schema": {"type": "string"}}}}}
                  }
                },
                "/api/v1/mcp": {
                  "post": {
                    "operationId": "rpc",
                    "responses": {"200": {"description": "OK"}}
                  }
                },
                "/api/v1/secret": {
                  "get": {
                    "operationId": "secretInfo",
                    "parameters": [],
                    "responses": {"200": {"description": "OK"}}
                  }
                }
              },
              "components": {
                "schemas": {
                  "DemoCreate": {
                    "type": "object",
                    "required": ["name"],
                    "properties": {
                      "name": {"type": "string", "description": "名称"},
                      "age": {"type": "integer"},
                      "nested": {"$ref": "#/components/schemas/DemoNested"}
                    }
                  },
                  "DemoNested": {
                    "type": "object",
                    "properties": {"flag": {"type": "boolean"}}
                  }
                }
              }
            }
            """;

    private final ObjectMapper mapper = new ObjectMapper();
    private HttpServer server;
    private OpenApiToolServiceImpl service;

    @BeforeEach
    void setUp() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v3/api-docs", ex -> respondJson(ex, 200, DOCS));
        server.createContext("/api/v1/demo", this::echo);
        server.createContext("/api/v1/secret", ex -> respondJson(ex, 401, "{\"code\":\"UNAUTHORIZED\",\"message\":\"需要登录\"}"));
        server.start();
        service = new OpenApiToolServiceImpl(mapper, "http://127.0.0.1:" + server.getAddress().getPort());
    }

    @AfterEach
    void tearDown() {
        server.stop(0);
    }

    private void respondJson(HttpExchange ex, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().add("Content-Type", "application/json");
        ex.sendResponseHeaders(status, bytes.length);
        ex.getResponseBody().write(bytes);
        ex.close();
    }

    private void echo(HttpExchange ex) throws IOException {
        String body = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        ObjectNode out = mapper.createObjectNode();
        out.put("method", ex.getRequestMethod());
        out.put("path", ex.getRequestURI().getRawPath());
        out.put("query", ex.getRequestURI().getRawQuery());
        out.put("body", body);
        out.put("authorization", ex.getRequestHeaders().getFirst("Authorization"));
        out.put("internal", ex.getRequestHeaders().getFirst("X-Agent-Internal-Token"));
        respondJson(ex, 200, mapper.writeValueAsString(out));
    }

    @Test
    void definitionsExcludeSelfAndSseAndResolveBodySchema() {
        List<JsonNode> defs = service.toolDefinitions();
        List<String> names = defs.stream().map(d -> d.path("name").asText()).toList();
        assertEquals(List.of("getDemo", "createDemo", "secretInfo"), names);
        assertFalse(service.hasTool("sseDemo"));
        assertFalse(service.hasTool("rpc"));

        JsonNode create = defs.stream().filter(d -> "createDemo".equals(d.path("name").asText())).findFirst().orElseThrow();
        JsonNode schema = create.path("inputSchema");
        assertTrue(schema.path("required").toString().contains("body"));
        JsonNode body = schema.path("properties").path("body");
        assertEquals("string", body.path("properties").path("name").path("type").asText());
        assertEquals("boolean", body.path("properties").path("nested").path("properties").path("flag").path("type").asText());
        assertTrue(schema.path("properties").has("accessToken"));
    }

    @Test
    void callForwardsPathQueryBodyAndToken() throws Exception {
        JsonNode args = mapper.readTree("""
                {"path":{"id":"a b"},"query":{"limit":3,"verbose":true},"accessToken":"tok-1"}
                """);
        JsonNode result = service.callTool("getDemo", args, null, null);
        assertFalse(result.path("isError").asBoolean());
        JsonNode echo = mapper.readTree(result.path("content").get(0).path("text").asText());
        assertEquals("GET", echo.path("method").asText());
        assertEquals("/api/v1/demo/a%20b", echo.path("path").asText());
        assertTrue(echo.path("query").asText().contains("limit=3"));
        assertTrue(echo.path("query").asText().contains("verbose=true"));
        assertEquals("Bearer tok-1", echo.path("authorization").asText());

        JsonNode args2 = mapper.readTree("""
                {"body":{"name":"x","age":2,"nested":{"flag":true}}}
                """);
        JsonNode created = service.callTool("createDemo", args2, "Bearer header-tok", "int-tok");
        assertFalse(created.path("isError").asBoolean());
        JsonNode echo2 = mapper.readTree(created.path("content").get(0).path("text").asText());
        assertEquals("POST", echo2.path("method").asText());
        assertEquals("/api/v1/demo", echo2.path("path").asText());
        assertTrue(echo2.path("body").asText().contains("\"name\":\"x\""));
        assertEquals("Bearer header-tok", echo2.path("authorization").asText());
        assertEquals("int-tok", echo2.path("internal").asText());
    }

    @Test
    void missingPathParamAndHttpErrorBecomeToolErrors() throws Exception {
        JsonNode missing = service.callTool("getDemo", mapper.readTree("{\"query\":{}}"), null, null);
        assertTrue(missing.path("isError").asBoolean());
        assertTrue(missing.path("content").get(0).path("text").asText().contains("缺少路径参数：id"));

        JsonNode unauthorized = service.callTool("secretInfo", mapper.readTree("{}"), null, null);
        assertTrue(unauthorized.path("isError").asBoolean());
        assertTrue(unauthorized.path("content").get(0).path("text").asText().startsWith("HTTP 401："));

        JsonNode unknown = service.callTool("nope", mapper.readTree("{}"), null, null);
        assertTrue(unknown.path("isError").asBoolean());
        assertTrue(unknown.path("content").get(0).path("text").asText().contains("未知工具"));
    }
}
