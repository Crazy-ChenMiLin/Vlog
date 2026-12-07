package com.tongji.geo;

import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

/**
 * 面向搜索引擎与生成式 AI 引擎（GEO）的公开内容端点。
 */
@RestController
@RequiredArgsConstructor
public class GeoController {

    private static final MediaType APPLICATION_XML_UTF8 = new MediaType("application", "xml", StandardCharsets.UTF_8);
    private static final MediaType TEXT_PLAIN_UTF8 = new MediaType("text", "plain", StandardCharsets.UTF_8);
    private static final MediaType TEXT_MARKDOWN_UTF8 = new MediaType("text", "markdown", StandardCharsets.UTF_8);
    private static final MediaType TEXT_HTML_UTF8 = new MediaType("text", "html", StandardCharsets.UTF_8);
    private static final CacheControl PUBLIC_CACHE = CacheControl.maxAge(5, TimeUnit.MINUTES).cachePublic();

    private final GeoService geoService;

    @GetMapping({"/sitemap.xml", "/api/v1/geo/sitemap.xml"})
    public ResponseEntity<String> sitemap() {
        return ResponseEntity.ok()
                .cacheControl(PUBLIC_CACHE)
                .contentType(APPLICATION_XML_UTF8)
                .body(geoService.buildSitemapXml());
    }

    @GetMapping({"/llms.txt", "/api/v1/geo/llms.txt"})
    public ResponseEntity<String> llmsTxt() {
        return ResponseEntity.ok()
                .cacheControl(PUBLIC_CACHE)
                .contentType(TEXT_PLAIN_UTF8)
                .body(geoService.buildLlmsTxt());
    }

    @GetMapping("/api/v1/geo/posts/{id}.md")
    public ResponseEntity<String> postMarkdown(@PathVariable("id") long id) {
        return ResponseEntity.ok()
                .cacheControl(PUBLIC_CACHE)
                .contentType(TEXT_MARKDOWN_UTF8)
                .body(geoService.buildPostMarkdown(id));
    }

    @GetMapping("/api/v1/geo/render/post/{id}")
    public ResponseEntity<String> renderPostForBot(@PathVariable("id") long id) {
        return ResponseEntity.ok()
                .cacheControl(PUBLIC_CACHE)
                .contentType(TEXT_HTML_UTF8)
                .body(geoService.renderPostHtml(id));
    }
}
