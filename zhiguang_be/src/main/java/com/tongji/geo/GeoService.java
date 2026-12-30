package com.tongji.geo;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.common.exception.BusinessException;
import com.tongji.knowpost.config.KnowPostSchemaConfig;
import com.tongji.knowpost.mapper.KnowPostMapper;
import com.tongji.knowpost.pojo.dto.KnowPostDetailRow;
import com.tongji.knowpost.pojo.dto.KnowPostFeedRow;
import com.tongji.knowpost.pojo.response.KnowPostDetailResponse;
import com.tongji.knowpost.service.KnowPostService;
import com.tongji.storage.OssStorageService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.HtmlUtils;

import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * GEO（生成式引擎优化）与 SEO 内容输出服务。
 *
 * <p>为搜索引擎及 AI 爬虫提供：</p>
 * <ul>
 *     <li>动态 {@code /sitemap.xml} 索引所有公开已发布知文；</li>
 *     <li>符合 llmstxt.org 规范的 {@code /llms.txt} 站点目录；</li>
 *     <li>面向大模型消费的干净 Markdown（{@code /api/v1/geo/posts/{id}.md}）；</li>
 *     <li>面向不支持 JS 爬虫的服务端直出语义化 HTML + JSON-LD（{@code /api/v1/geo/render/post/{id}}）。</li>
 * </ul>
 *
 * <p>所有文章读取均复用 {@link KnowPostService#getDetail(long, Long)} 的匿名权限判定，
 * 严格禁止泄露未发布、非公开或付费未解锁知文的正文内容。</p>
 */
@Slf4j
@Service
public class GeoService {

    private static final String SITE_NAME = "知光";
    private static final String SITE_TITLE = "知光 - 让知识发光";
    private static final String SITE_DESCRIPTION =
            "知光是面向开发者与学习者的原创知识与技术专栏社区，汇聚操作系统、计算机网络、系统架构与 AI 工程实践等结构化知文，并内置 AI 智能检索问答助手。";
    private static final int SITEMAP_LIMIT = 500;
    private static final int LLMS_LIMIT = 100;
    private static final int MAX_MARKDOWN_CHARS = 120_000;
    private static final DateTimeFormatter ISO_DATE = DateTimeFormatter.ISO_LOCAL_DATE.withZone(ZoneOffset.UTC);
    private static final Pattern CODE_FENCE = Pattern.compile("```[\\s\\S]*?```");
    private static final Pattern MD_IMAGE = Pattern.compile("!\\[[^\\]]*\\]\\([^)]*\\)");
    private static final Pattern MD_LINK = Pattern.compile("\\[([^\\]]+)\\]\\([^)]*\\)");
    private static final Pattern HTML_TAG = Pattern.compile("<[^>]+>");
    private static final Pattern MD_SYNTAX = Pattern.compile("[#>*_`~|-]+");

    private final KnowPostMapper knowPostMapper;
    private final KnowPostService knowPostService;
    private final OssStorageService ossStorageService;
    private final ObjectMapper objectMapper;
    private final String siteUrl;
    private final KnowPostSchemaConfig schemaConfig;

    public GeoService(
            KnowPostMapper knowPostMapper,
            KnowPostService knowPostService,
            OssStorageService ossStorageService,
            ObjectMapper objectMapper,
            String siteUrl
    ) {
        this(knowPostMapper, knowPostService, ossStorageService, objectMapper, siteUrl, (KnowPostSchemaConfig) null);
    }

    @Autowired
    public GeoService(
            KnowPostMapper knowPostMapper,
            KnowPostService knowPostService,
            OssStorageService ossStorageService,
            ObjectMapper objectMapper,
            @Value("${zhiguang.geo.site-url:https://web.chenmilin.xyz}") String siteUrl,
            ObjectProvider<KnowPostSchemaConfig> schemaConfigProvider
    ) {
        this(knowPostMapper, knowPostService, ossStorageService, objectMapper, siteUrl,
                schemaConfigProvider != null ? schemaConfigProvider.getIfAvailable() : null);
    }

    GeoService(
            KnowPostMapper knowPostMapper,
            KnowPostService knowPostService,
            OssStorageService ossStorageService,
            ObjectMapper objectMapper,
            String siteUrl,
            KnowPostSchemaConfig schemaConfig
    ) {
        this.knowPostMapper = knowPostMapper;
        this.knowPostService = knowPostService;
        this.ossStorageService = ossStorageService;
        this.objectMapper = objectMapper;
        this.siteUrl = trimTrailingSlash(StringUtils.hasText(siteUrl) ? siteUrl : "https://web.chenmilin.xyz");
        this.schemaConfig = schemaConfig;
    }

    /**
     * 生成公开已发布知文的动态 Sitemap XML。
     */
    public String buildSitemapXml() {
        List<KnowPostFeedRow> rows = safePublicFeed(SITEMAP_LIMIT);
        StringBuilder xml = new StringBuilder(2048);
        xml.append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
        xml.append("<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n");

        appendUrlEntry(xml, siteUrl + "/", latestPublishTime(rows), "daily", "1.0");
        for (KnowPostFeedRow row : rows) {
            if (row == null || row.getId() == null) continue;
            appendUrlEntry(xml, siteUrl + "/post/" + row.getId(), row.getPublishTime(), "weekly", "0.8");
        }

        xml.append("</urlset>\n");
        return xml.toString();
    }

    /**
     * 生成符合 llmstxt.org 规范的站点目录，供 AI 搜索引擎与 Agent 快速理解全站结构与精选知文。
     */
    public String buildLlmsTxt() {
        List<KnowPostFeedRow> rows = safePublicFeed(LLMS_LIMIT);
        StringBuilder md = new StringBuilder(4096);
        md.append("# ").append(SITE_NAME).append("\n\n");
        md.append("> ").append(SITE_DESCRIPTION).append("\n\n");

        md.append("## 站点导航\n\n");
        md.append("- [知光首页](").append(siteUrl).append("/): 最新公开原创技术知文与知识专栏\n");
        md.append("- [站内搜索](").append(siteUrl).append("/search): 按关键词或标签检索知文\n");
        md.append("- [Sitemap](").append(siteUrl).append("/sitemap.xml): 全站公开知文索引\n\n");

        md.append("## 最新公开知文\n\n");
        if (rows.isEmpty()) {
            md.append("暂无公开知文。\n");
            return md.toString();
        }

        for (KnowPostFeedRow row : rows) {
            if (row == null || row.getId() == null) continue;
            String title = StringUtils.hasText(row.getTitle()) ? row.getTitle().trim() : ("知文 #" + row.getId());
            String postUrl = siteUrl + "/post/" + row.getId();
            String mdUrl = siteUrl + "/api/v1/geo/posts/" + row.getId() + ".md";
            List<String> tags = parseStringList(row.getTags());
            String summary = buildExcerpt(row.getDescription(), 120);

            md.append("- [").append(escapeMarkdownText(title)).append("](").append(postUrl).append(")");
            if (StringUtils.hasText(summary)) {
                md.append(": ").append(summary);
            }
            if (!tags.isEmpty()) {
                md.append(" [标签: ").append(String.join(", ", tags)).append("]");
            }
            if (StringUtils.hasText(row.getAuthorNickname())) {
                md.append(" (作者: ").append(row.getAuthorNickname().trim()).append(")");
            }
            md.append(" · [Markdown](").append(mdUrl).append(")\n");
        }
        return md.toString();
    }

    /**
     * 输出单篇公开知文的干净 Markdown（带 YAML Frontmatter），便于大模型直接抓取引用。
     */
    public String buildPostMarkdown(long id) {
        KnowPostDetailResponse detail = loadPublicDetailOr404(id);
        boolean freeReadable = isPubliclyReadableBody(detail);
        String body = freeReadable ? readPublicMarkdownBody(id) : "";

        String title = StringUtils.hasText(detail.title()) ? detail.title().trim() : ("知文 #" + id);
        String postUrl = siteUrl + "/post/" + id;
        String author = StringUtils.hasText(detail.authorNickname()) ? detail.authorNickname().trim() : "知光作者";
        List<String> tags = detail.tags() != null ? detail.tags() : Collections.emptyList();

        StringBuilder md = new StringBuilder(2048);
        md.append("---\n");
        md.append("title: ").append(yamlQuote(title)).append("\n");
        md.append("site: ").append(yamlQuote(SITE_NAME)).append("\n");
        md.append("url: ").append(yamlQuote(postUrl)).append("\n");
        md.append("author: ").append(yamlQuote(author)).append("\n");
        if (detail.publishTime() != null) {
            md.append("published: ").append(yamlQuote(detail.publishTime().toString())).append("\n");
        }
        if (!tags.isEmpty()) {
            md.append("tags: [");
            for (int i = 0; i < tags.size(); i++) {
                if (i > 0) md.append(", ");
                md.append(yamlQuote(tags.get(i)));
            }
            md.append("]\n");
        }
        md.append("access: ").append(freeReadable ? "public" : "paid_summary_only").append("\n");
        md.append("---\n\n");

        md.append("# ").append(title).append("\n\n");
        if (StringUtils.hasText(detail.description())) {
            md.append("> ").append(detail.description().trim().replace("\r\n", "\n").replace("\n", "\n> ")).append("\n\n");
        }
        if (freeReadable && StringUtils.hasText(body)) {
            md.append(body.trim()).append("\n");
        } else if (!freeReadable) {
            md.append("该知文为付费专栏内容，请前往原文页面查看完整介绍与获取方式：").append(postUrl).append("\n");
        }
        return md.toString();
    }

    /**
     * 为搜索引擎与不支持 JS 的 AI 爬虫渲染语义化 HTML + TechArticle JSON-LD。
     */
    public String renderPostHtml(long id) {
        KnowPostDetailResponse detail = loadPublicDetailOr404(id);
        boolean freeReadable = isPubliclyReadableBody(detail);
        String bodyMarkdown = freeReadable ? readPublicMarkdownBody(id) : "";

        String title = StringUtils.hasText(detail.title()) ? detail.title().trim() : ("知文 #" + id);
        String pageTitle = title + " - " + SITE_NAME;
        String postUrl = siteUrl + "/post/" + id;
        String mdUrl = siteUrl + "/api/v1/geo/posts/" + id + ".md";
        String author = StringUtils.hasText(detail.authorNickname()) ? detail.authorNickname().trim() : "知光作者";
        List<String> tags = detail.tags() != null ? detail.tags() : Collections.emptyList();
        String coverImage = StringUtils.hasText(detail.coverUrl())
                ? detail.coverUrl().trim()
                : ((detail.images() != null && !detail.images().isEmpty() && StringUtils.hasText(detail.images().get(0)))
                        ? detail.images().get(0).trim()
                        : (siteUrl + "/favicon-192x192.png"));

        String description = buildExcerpt(detail.description(), 160);
        if (!StringUtils.hasText(description)) {
            description = buildExcerpt(bodyMarkdown, 160);
        }
        if (!StringUtils.hasText(description)) {
            description = SITE_DESCRIPTION;
        }

        String jsonLd = buildArticleJsonLd(detail, title, description, postUrl, author, coverImage, freeReadable);

        StringBuilder html = new StringBuilder(4096);
        html.append("<!doctype html>\n<html lang=\"zh-CN\">\n<head>\n");
        html.append("  <meta charset=\"UTF-8\" />\n");
        html.append("  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\" />\n");
        html.append("  <title>").append(HtmlUtils.htmlEscape(pageTitle)).append("</title>\n");
        html.append("  <meta name=\"description\" content=\"").append(HtmlUtils.htmlEscape(description)).append("\" />\n");
        html.append("  <meta name=\"robots\" content=\"index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1\" />\n");
        html.append("  <link rel=\"canonical\" href=\"").append(HtmlUtils.htmlEscape(postUrl)).append("\" />\n");
        if (freeReadable) {
            html.append("  <link rel=\"alternate\" type=\"text/markdown\" title=\"Markdown\" href=\"")
                    .append(HtmlUtils.htmlEscape(mdUrl)).append("\" />\n");
        }
        html.append("  <link rel=\"icon\" type=\"image/png\" sizes=\"48x48\" href=\"")
                .append(HtmlUtils.htmlEscape(siteUrl + "/favicon-48x48.png")).append("\" />\n");
        html.append("  <meta property=\"og:type\" content=\"article\" />\n");
        html.append("  <meta property=\"og:site_name\" content=\"").append(SITE_NAME).append("\" />\n");
        html.append("  <meta property=\"og:locale\" content=\"zh_CN\" />\n");
        html.append("  <meta property=\"og:title\" content=\"").append(HtmlUtils.htmlEscape(pageTitle)).append("\" />\n");
        html.append("  <meta property=\"og:description\" content=\"").append(HtmlUtils.htmlEscape(description)).append("\" />\n");
        html.append("  <meta property=\"og:url\" content=\"").append(HtmlUtils.htmlEscape(postUrl)).append("\" />\n");
        html.append("  <meta property=\"og:image\" content=\"").append(HtmlUtils.htmlEscape(coverImage)).append("\" />\n");
        html.append("  <meta name=\"twitter:card\" content=\"summary_large_image\" />\n");
        html.append("  <meta name=\"twitter:title\" content=\"").append(HtmlUtils.htmlEscape(pageTitle)).append("\" />\n");
        html.append("  <meta name=\"twitter:description\" content=\"").append(HtmlUtils.htmlEscape(description)).append("\" />\n");
        html.append("  <meta name=\"twitter:image\" content=\"").append(HtmlUtils.htmlEscape(coverImage)).append("\" />\n");
        html.append("  <script type=\"application/ld+json\">").append(jsonLd).append("</script>\n");
        html.append("</head>\n<body>\n");
        html.append("  <header>\n");
        html.append("    <nav aria-label=\"面包屑\"><a href=\"").append(HtmlUtils.htmlEscape(siteUrl + "/"))
                .append("\">").append(SITE_TITLE).append("</a> &gt; <span>")
                .append(HtmlUtils.htmlEscape(title)).append("</span></nav>\n");
        html.append("  </header>\n");
        html.append("  <main>\n");
        html.append("    <article>\n");
        html.append("      <h1>").append(HtmlUtils.htmlEscape(title)).append("</h1>\n");
        html.append("      <p>作者：").append(HtmlUtils.htmlEscape(author));
        if (detail.publishTime() != null) {
            html.append(" · 发布时间：<time datetime=\"")
                    .append(HtmlUtils.htmlEscape(detail.publishTime().toString())).append("\">")
                    .append(HtmlUtils.htmlEscape(ISO_DATE.format(detail.publishTime()))).append("</time>");
        }
        html.append("</p>\n");
        if (!tags.isEmpty()) {
            html.append("      <p>标签：");
            for (int i = 0; i < tags.size(); i++) {
                if (i > 0) html.append(" / ");
                html.append("<span>").append(HtmlUtils.htmlEscape(tags.get(i))).append("</span>");
            }
            html.append("</p>\n");
        }
        if (StringUtils.hasText(detail.description())) {
            html.append("      <section aria-label=\"摘要\"><p>")
                    .append(HtmlUtils.htmlEscape(detail.description().trim())).append("</p></section>\n");
        }
        html.append("      <section aria-label=\"正文\">\n");
        if (freeReadable && StringUtils.hasText(bodyMarkdown)) {
            html.append(renderSafeMarkdownHtml(bodyMarkdown));
        } else if (!freeReadable) {
            html.append("        <p>该知文为付费专栏内容，请访问原文页面查看详情。</p>\n");
        }
        html.append("      </section>\n");
        html.append("    </article>\n");
        html.append("  </main>\n");
        html.append("</body>\n</html>\n");
        return html.toString();
    }

    private KnowPostDetailResponse loadPublicDetailOr404(long id) {
        try {
            KnowPostDetailResponse detail = knowPostService.getDetail(id, null);
            if (detail == null || !"public".equals(detail.visible())) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "内容不存在或未公开");
            }
            return detail;
        } catch (BusinessException e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "内容不存在或未公开", e);
        }
    }

    private boolean isPubliclyReadableBody(KnowPostDetailResponse detail) {
        return Boolean.TRUE.equals(detail.canRead()) && detail.listing() == null;
    }

    private String readPublicMarkdownBody(long id) {
        KnowPostDetailRow row = KnowPostSchemaConfig.isCoverUrlAvailable(schemaConfig)
                ? knowPostMapper.findDetailById(id)
                : knowPostMapper.findDetailByIdWithoutCover(id);
        if (row == null || !StringUtils.hasText(row.getContentObjectKey())) {
            return "";
        }
        String key = row.getContentObjectKey();
        if (OssStorageService.isPrivateContent(key)) {
            return "";
        }
        try {
            String raw = ossStorageService.readObject(key);
            if (!StringUtils.hasText(raw)) return "";
            return raw.length() > MAX_MARKDOWN_CHARS ? raw.substring(0, MAX_MARKDOWN_CHARS) : raw;
        } catch (Exception e) {
            log.warn("GEO read markdown failed, postId={}, key={}", id, key, e);
            return "";
        }
    }

    private List<KnowPostFeedRow> safePublicFeed(int limit) {
        List<KnowPostFeedRow> rows = KnowPostSchemaConfig.isCoverUrlAvailable(schemaConfig)
                ? knowPostMapper.listFeedPublic(limit, 0)
                : knowPostMapper.listFeedPublicWithoutCover(limit, 0, "all");
        return rows == null ? Collections.emptyList() : rows;
    }

    private Instant latestPublishTime(List<KnowPostFeedRow> rows) {
        Instant latest = null;
        for (KnowPostFeedRow row : rows) {
            if (row != null && row.getPublishTime() != null) {
                if (latest == null || row.getPublishTime().isAfter(latest)) {
                    latest = row.getPublishTime();
                }
            }
        }
        return latest;
    }

    private void appendUrlEntry(StringBuilder xml, String loc, Instant lastmod, String changefreq, String priority) {
        xml.append("  <url>\n");
        xml.append("    <loc>").append(escapeXml(loc)).append("</loc>\n");
        if (lastmod != null) {
            xml.append("    <lastmod>").append(ISO_DATE.format(lastmod)).append("</lastmod>\n");
        }
        xml.append("    <changefreq>").append(changefreq).append("</changefreq>\n");
        xml.append("    <priority>").append(priority).append("</priority>\n");
        xml.append("  </url>\n");
    }

    private String buildArticleJsonLd(
            KnowPostDetailResponse detail,
            String title,
            String description,
            String postUrl,
            String author,
            String coverImage,
            boolean isFree
    ) {
        Map<String, Object> article = new LinkedHashMap<>();
        article.put("@type", "TechArticle");
        article.put("@id", postUrl + "#article");
        article.put("headline", title);
        article.put("description", description);
        article.put("url", postUrl);
        article.put("mainEntityOfPage", Map.of("@type", "WebPage", "@id", postUrl));
        article.put("inLanguage", "zh-CN");
        article.put("image", List.of(coverImage));
        article.put("isAccessibleForFree", isFree);
        if (detail.publishTime() != null) {
            article.put("datePublished", detail.publishTime().toString());
        }
        if (detail.tags() != null && !detail.tags().isEmpty()) {
            article.put("keywords", String.join(", ", detail.tags()));
        }
        article.put("author", Map.of("@type", "Person", "name", author));
        article.put("publisher", Map.of(
                "@type", "Organization",
                "@id", siteUrl + "/#organization",
                "name", SITE_NAME,
                "logo", Map.of("@type", "ImageObject", "url", siteUrl + "/favicon-192x192.png")
        ));

        Map<String, Object> breadcrumb = new LinkedHashMap<>();
        breadcrumb.put("@type", "BreadcrumbList");
        breadcrumb.put("itemListElement", List.of(
                Map.of("@type", "ListItem", "position", 1, "name", SITE_NAME, "item", siteUrl + "/"),
                Map.of("@type", "ListItem", "position", 2, "name", title, "item", postUrl)
        ));

        Map<String, Object> root = new LinkedHashMap<>();
        root.put("@context", "https://schema.org");
        root.put("@graph", List.of(article, breadcrumb));
        try {
            return objectMapper.writeValueAsString(root)
                    .replace("<", "\\u003c")
                    .replace(">", "\\u003e")
                    .replace("&", "\\u0026");
        } catch (Exception e) {
            log.warn("Failed to serialize JSON-LD for post {}", detail.id(), e);
            return "{}";
        }
    }

    /**
     * 轻量、零依赖且 100% XSS 安全的 Markdown 到语义化 HTML 转换（面向爬虫抓取）。
     */
    static String renderSafeMarkdownHtml(String markdown) {
        if (!StringUtils.hasText(markdown)) return "";
        String[] lines = markdown.replace("\r\n", "\n").split("\n", -1);
        StringBuilder out = new StringBuilder(markdown.length() + 256);
        boolean inCodeBlock = false;
        boolean inList = false;

        for (String line : lines) {
            String trimmed = line.trim();
            if (trimmed.startsWith("```")) {
                if (inList) {
                    out.append("        </ul>\n");
                    inList = false;
                }
                if (!inCodeBlock) {
                    out.append("        <pre><code>");
                    inCodeBlock = true;
                } else {
                    out.append("</code></pre>\n");
                    inCodeBlock = false;
                }
                continue;
            }
            if (inCodeBlock) {
                out.append(HtmlUtils.htmlEscape(line)).append("\n");
                continue;
            }
            if (trimmed.isEmpty()) {
                if (inList) {
                    out.append("        </ul>\n");
                    inList = false;
                }
                continue;
            }
            if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
                if (!inList) {
                    out.append("        <ul>\n");
                    inList = true;
                }
                out.append("          <li>").append(HtmlUtils.htmlEscape(trimmed.substring(2).trim())).append("</li>\n");
                continue;
            }
            if (inList) {
                out.append("        </ul>\n");
                inList = false;
            }
            if (trimmed.startsWith("### ")) {
                out.append("        <h3>").append(HtmlUtils.htmlEscape(trimmed.substring(4).trim())).append("</h3>\n");
            } else if (trimmed.startsWith("## ")) {
                out.append("        <h2>").append(HtmlUtils.htmlEscape(trimmed.substring(3).trim())).append("</h2>\n");
            } else if (trimmed.startsWith("# ")) {
                out.append("        <h2>").append(HtmlUtils.htmlEscape(trimmed.substring(2).trim())).append("</h2>\n");
            } else if (trimmed.startsWith("> ")) {
                out.append("        <blockquote><p>")
                        .append(HtmlUtils.htmlEscape(trimmed.substring(2).trim())).append("</p></blockquote>\n");
            } else {
                out.append("        <p>").append(HtmlUtils.htmlEscape(trimmed)).append("</p>\n");
            }
        }
        if (inList) {
            out.append("        </ul>\n");
        }
        if (inCodeBlock) {
            out.append("</code></pre>\n");
        }
        return out.toString();
    }

    private List<String> parseStringList(String json) {
        if (!StringUtils.hasText(json)) return Collections.emptyList();
        try {
            List<String> list = objectMapper.readValue(json, new TypeReference<>() {});
            return list == null ? Collections.emptyList() : list;
        } catch (Exception ignored) {
            return Collections.emptyList();
        }
    }

    private String buildExcerpt(String raw, int maxLength) {
        if (!StringUtils.hasText(raw)) return "";
        String text = CODE_FENCE.matcher(raw).replaceAll(" ");
        text = MD_IMAGE.matcher(text).replaceAll(" ");
        text = MD_LINK.matcher(text).replaceAll("$1");
        text = HTML_TAG.matcher(text).replaceAll(" ");
        text = MD_SYNTAX.matcher(text).replaceAll(" ");
        text = text.replaceAll("\\s+", " ").trim();
        if (text.isEmpty()) return "";
        return text.length() > maxLength ? text.substring(0, maxLength - 1).trim() + "…" : text;
    }

    private String escapeXml(String value) {
        return value
                .replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&apos;");
    }

    private String escapeMarkdownText(String value) {
        return value.replace("[", "\\[").replace("]", "\\]");
    }

    private String yamlQuote(String value) {
        String safe = value.replace("\\", "\\\\").replace("\"", "\\\"").replace("\r", " ").replace("\n", " ");
        return "\"" + safe + "\"";
    }

    private String trimTrailingSlash(String value) {
        return value.replaceAll("/+$", "");
    }
}
