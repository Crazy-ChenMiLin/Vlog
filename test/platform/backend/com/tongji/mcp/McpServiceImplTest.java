package com.tongji.mcp;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.botpost.pojo.response.BotPostChannelsResponse;
import com.tongji.botpost.service.BotPostFeedService;
import com.tongji.geo.GeoService;
import com.tongji.knowpost.service.KnowPostFeedService;
import com.tongji.knowpost.service.KnowPostService;
import com.tongji.mcp.service.OpenApiToolService;
import com.tongji.mcp.service.impl.McpServiceImpl;
import com.tongji.search.api.dto.SearchResponse;
import com.tongji.search.service.SearchService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@Tag("unit")
class McpServiceImplTest {

    private final ObjectMapper mapper = new ObjectMapper();
    private SearchService searchService;
    private KnowPostService knowPostService;
    private KnowPostFeedService knowPostFeedService;
    private BotPostFeedService botPostFeedService;
    private GeoService geoService;
    private OpenApiToolService openApiToolService;
    private McpServiceImpl service;

    @BeforeEach
    void setUp() {
        searchService = mock(SearchService.class);
        knowPostService = mock(KnowPostService.class);
        knowPostFeedService = mock(KnowPostFeedService.class);
        botPostFeedService = mock(BotPostFeedService.class);
        geoService = mock(GeoService.class);
        openApiToolService = mock(OpenApiToolService.class);
        when(openApiToolService.toolDefinitions()).thenReturn(java.util.List.of());
        service = new McpServiceImpl(mapper, searchService, knowPostService, knowPostFeedService,
                botPostFeedService, geoService, openApiToolService);
    }

    private JsonNode rpc(String json) throws Exception {
        return service.handle(mapper.readTree(json), null, null);
    }

    @Test
    void initializeEchoesSupportedProtocolVersion() throws Exception {
        JsonNode resp = rpc("""
                {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26"}}
                """);
        assertEquals("2.0", resp.path("jsonrpc").asText());
        assertEquals(1, resp.path("id").asInt());
        assertEquals("2025-03-26", resp.path("result").path("protocolVersion").asText());
        assertTrue(resp.path("result").path("capabilities").has("tools"));
        assertEquals("zhiguang", resp.path("result").path("serverInfo").path("name").asText());
    }

    @Test
    void initializeFallsBackToLatestForUnknownVersion() throws Exception {
        JsonNode resp = rpc("""
                {"jsonrpc":"2.0","id":"abc","method":"initialize","params":{"protocolVersion":"1999-01-01"}}
                """);
        assertEquals("2025-06-18", resp.path("result").path("protocolVersion").asText());
        assertEquals("abc", resp.path("id").asText());
    }

    @Test
    void notificationsProduceNoResponse() throws Exception {
        assertNull(rpc("""
                {"jsonrpc":"2.0","method":"notifications/initialized"}
                """));
    }

    @Test
    void toolsListContainsAllReadTools() throws Exception {
        JsonNode resp = rpc("""
                {"jsonrpc":"2.0","id":2,"method":"tools/list"}
                """);
        JsonNode tools = resp.path("result").path("tools");
        assertEquals(7, tools.size());
        List<String> names = new java.util.ArrayList<>();
        tools.forEach(t -> names.add(t.path("name").asText()));
        assertTrue(names.containsAll(List.of(
                "search_posts", "get_post", "get_post_markdown", "get_feed",
                "list_news", "list_news_channels", "get_site_directory")));
    }

    @Test
    void toolsCallSearchPostsPassesArgumentsAndWrapsResult() throws Exception {
        when(searchService.search(eq("知光"), eq(3), isNull(), isNull(), eq("free"), isNull()))
                .thenReturn(new SearchResponse(List.of(), null, false));
        JsonNode resp = rpc("""
                {"jsonrpc":"2.0","id":3,"method":"tools/call","params":{
                  "name":"search_posts",
                  "arguments":{"query":"知光","size":3,"priceType":"free"}}}
                """);
        JsonNode result = resp.path("result");
        assertFalse(result.path("isError").asBoolean());
        assertEquals("text", result.path("content").get(0).path("type").asText());
        assertTrue(result.path("content").get(0).path("text").asText().contains("\"items\":[]"));
        verify(searchService).search(eq("知光"), eq(3), isNull(), isNull(), eq("free"), isNull());
    }

    @Test
    void toolsCallSizeIsClampedAndUnknownToolReturnsIsError() throws Exception {
        when(searchService.search(anyString(), anyInt(), any(), any(), anyString(), any()))
                .thenReturn(new SearchResponse(List.of(), null, false));
        rpc("""
                {"jsonrpc":"2.0","id":4,"method":"tools/call","params":{
                  "name":"search_posts","arguments":{"query":"x","size":999}}}
                """);
        verify(searchService).search(eq("x"), eq(20), isNull(), isNull(), eq("all"), isNull());

        JsonNode bad = rpc("""
                {"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"nope","arguments":{}}}
                """);
        assertTrue(bad.path("result").path("isError").asBoolean());
        assertTrue(bad.path("result").path("content").get(0).path("text").asText().contains("未知工具"));
    }

    @Test
    void toolsCallMissingRequiredArgumentReturnsIsError() throws Exception {
        JsonNode resp = rpc("""
                {"jsonrpc":"2.0","id":6,"method":"tools/call","params":{
                  "name":"get_post","arguments":{}}}
                """);
        assertTrue(resp.path("result").path("isError").asBoolean());
        assertTrue(resp.path("result").path("content").get(0).path("text").asText().contains("postId"));
    }

    @Test
    void listNewsChannelsAndGeoDirectoryWork() throws Exception {
        when(botPostFeedService.getChannels()).thenReturn(new BotPostChannelsResponse(List.of()));
        when(geoService.buildLlmsTxt()).thenReturn("# 知光\n");
        JsonNode channels = rpc("""
                {"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"list_news_channels"}}
                """);
        assertFalse(channels.path("result").path("isError").asBoolean());
        JsonNode dir = rpc("""
                {"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"get_site_directory"}}
                """);
        assertEquals("# 知光\n", dir.path("result").path("content").get(0).path("text").asText());
    }

    @Test
    void unknownMethodReturnsJsonRpcError() throws Exception {
        JsonNode resp = rpc("""
                {"jsonrpc":"2.0","id":9,"method":"nonexistent"}
                """);
        assertEquals(-32601, resp.path("error").path("code").asInt());
        assertNotNull(resp.path("error").path("message").asText());
    }

    @Test
    void openApiToolsAreListedAndDispatched() throws Exception {
        com.fasterxml.jackson.databind.node.ObjectNode extra = mapper.createObjectNode();
        extra.put("name", "login");
        extra.putObject("inputSchema").put("type", "object");
        when(openApiToolService.toolDefinitions()).thenReturn(java.util.List.of(extra));
        when(openApiToolService.hasTool("login")).thenReturn(true);
        com.fasterxml.jackson.databind.node.ObjectNode result = mapper.createObjectNode();
        result.putArray("content").addObject().put("type", "text").put("text", "{\"accessToken\":\"t\"}");
        result.put("isError", false);
        when(openApiToolService.callTool(eq("login"), any(), eq("Bearer uh"), eq(null))).thenReturn(result);

        JsonNode list = rpc("""
                {"jsonrpc":"2.0","id":10,"method":"tools/list"}
                """);
        assertEquals(8, list.path("result").path("tools").size());
        assertEquals("login", list.path("result").path("tools").get(7).path("name").asText());

        JsonNode called = service.handle(mapper.readTree("""
                {"jsonrpc":"2.0","id":11,"method":"tools/call","params":{"name":"login","arguments":{}}}
                """), "Bearer uh", null);
        assertEquals("{\"accessToken\":\"t\"}", called.path("result").path("content").get(0).path("text").asText());
        org.mockito.Mockito.verify(openApiToolService).callTool(eq("login"), any(), eq("Bearer uh"), eq(null));
    }
}
