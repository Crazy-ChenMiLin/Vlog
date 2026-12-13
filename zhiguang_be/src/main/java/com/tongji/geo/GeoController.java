package com.tongji.geo;

import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

/**
 * 面向搜索引擎与生成式 AI 引擎（GEO）的公开内容端点。
 */
@RestController
@RequiredArgsConstructor
@Tag(name = "GEO · 内容输出", description = "面向搜索引擎与生成式 AI 引擎的公开内容端点，输出 Sitemap、llms.txt 与知文 Markdown/HTML")
public class GeoController {

    private static final MediaType APPLICATION_XML_UTF8 = new MediaType("application", "xml", StandardCharsets.UTF_8);
    private static final MediaType TEXT_PLAIN_UTF8 = new MediaType("text", "plain", StandardCharsets.UTF_8);
    private static final MediaType TEXT_MARKDOWN_UTF8 = new MediaType("text", "markdown", StandardCharsets.UTF_8);
    private static final MediaType TEXT_HTML_UTF8 = new MediaType("text", "html", StandardCharsets.UTF_8);
    private static final CacheControl PUBLIC_CACHE = CacheControl.maxAge(5, TimeUnit.MINUTES).cachePublic();

    private final GeoService geoService;

    @Operation(summary = "输出站点地图 XML", description = "公开访问、无需鉴权；仅收录已公开发布的知文，响应缓存 5 分钟。")
    @GetMapping({"/sitemap.xml", "/api/v1/geo/sitemap.xml"})
    public ResponseEntity<String> sitemap() {
        return ResponseEntity.ok()
                .cacheControl(PUBLIC_CACHE)
                .contentType(APPLICATION_XML_UTF8)
                .body(geoService.buildSitemapXml());
    }

    @Operation(summary = "输出 llms.txt 站点目录", description = "公开访问、无需鉴权；按 llmstxt.org 规范输出站点导航与最新公开知文，响应缓存 5 分钟。")
    @GetMapping({"/llms.txt", "/api/v1/geo/llms.txt"})
    public ResponseEntity<String> llmsTxt() {
        return ResponseEntity.ok()
                .cacheControl(PUBLIC_CACHE)
                .contentType(TEXT_PLAIN_UTF8)
                .body(geoService.buildLlmsTxt());
    }

    @Operation(summary = "输出知文 Markdown 原文", description = "公开访问、无需鉴权；非公开知文返回 404，付费未解锁仅输出摘要与获取提示。")
    @GetMapping("/api/v1/geo/posts/{id}.md")
    public ResponseEntity<String> postMarkdown(@PathVariable("id") long id) {
        return ResponseEntity.ok()
                .cacheControl(PUBLIC_CACHE)
                .contentType(TEXT_MARKDOWN_UTF8)
                .body(geoService.buildPostMarkdown(id));
    }

    @Operation(summary = "输出爬虫直出 HTML", description = "公开访问、无需鉴权；服务端渲染语义化 HTML 并内嵌 TechArticle JSON-LD，响应缓存 5 分钟。")
    @GetMapping("/api/v1/geo/render/post/{id}")
    public ResponseEntity<String> renderPostForBot(@PathVariable("id") long id) {
        return ResponseEntity.ok()
                .cacheControl(PUBLIC_CACHE)
                .contentType(TEXT_HTML_UTF8)
                .body(geoService.renderPostHtml(id));
    }
}
