package com.tongji.geo;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.common.exception.BusinessException;
import com.tongji.common.exception.ErrorCode;
import com.tongji.knowpost.config.KnowPostSchemaConfig;
import com.tongji.knowpost.mapper.KnowPostMapper;
import com.tongji.knowpost.pojo.dto.KnowPostDetailRow;
import com.tongji.knowpost.pojo.dto.KnowPostFeedRow;
import com.tongji.knowpost.pojo.response.KnowPostDetailResponse;
import com.tongji.knowpost.service.KnowPostService;
import com.tongji.market.MarketReadPolicy;
import com.tongji.storage.OssStorageService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@Tag("unit")
class GeoServiceTest {

    @Mock
    private KnowPostMapper knowPostMapper;
    @Mock
    private KnowPostService knowPostService;
    @Mock
    private OssStorageService ossStorageService;
    @Mock
    private KnowPostSchemaConfig schemaConfig;
    @Mock
    private ObjectProvider<KnowPostSchemaConfig> schemaConfigProvider;

    private GeoService geoService;

    @BeforeEach
    void setUp() {
        lenient().when(schemaConfigProvider.getIfAvailable()).thenReturn(schemaConfig);
        lenient().when(schemaConfig.isCoverUrlAvailable()).thenReturn(true);
        geoService = new GeoService(
                knowPostMapper,
                knowPostService,
                ossStorageService,
                new ObjectMapper(),
                "https://web.chenmilin.xyz/",
                schemaConfigProvider
        );
    }

    @Test
    void buildSitemapXml_listsHomeAndPublicPosts() {
        KnowPostFeedRow row = new KnowPostFeedRow();
        row.setId(101L);
        row.setTitle("操作系统调度算法");
        row.setPublishTime(Instant.parse("2026-12-05T08:00:00Z"));
        when(knowPostMapper.listFeedPublic(500, 0)).thenReturn(List.of(row));

        String xml = geoService.buildSitemapXml();

        assertThat(xml).contains("<loc>https://web.chenmilin.xyz/</loc>");
        assertThat(xml).contains("<loc>https://web.chenmilin.xyz/post/101</loc>");
        assertThat(xml).contains("<lastmod>2026-12-05</lastmod>");
    }

    @Test
    void buildLlmsTxt_containsNavigationAndPostLinks() {
        KnowPostFeedRow row = new KnowPostFeedRow();
        row.setId(202L);
        row.setTitle("CFS 调度器深度解析");
        row.setDescription("详解 Linux CFS 虚拟运行时间与红黑树调度。");
        row.setTags("[\"操作系统\",\"Linux\"]");
        row.setAuthorNickname("陈米林");
        when(knowPostMapper.listFeedPublic(100, 0)).thenReturn(List.of(row));

        String txt = geoService.buildLlmsTxt();

        assertThat(txt).startsWith("# 知光");
        assertThat(txt).contains("https://web.chenmilin.xyz/post/202");
        assertThat(txt).contains("https://web.chenmilin.xyz/api/v1/geo/posts/202.md");
        assertThat(txt).contains("操作系统, Linux");
        assertThat(txt).contains("陈米林");
    }

    @Test
    void buildPostMarkdown_outputsBodyForFreePublicPost() {
        KnowPostDetailResponse detail = publicDetail("303", "时间片轮转与 CFS", true, null);
        when(knowPostService.getDetail(303L, null)).thenReturn(detail);

        KnowPostDetailRow row = new KnowPostDetailRow();
        row.setId(303L);
        row.setContentObjectKey("posts/303/content.md");
        when(knowPostMapper.findDetailById(303L)).thenReturn(row);
        when(ossStorageService.readObject("posts/303/content.md"))
                .thenReturn("## 核心结论\n\nCFS 通过 vruntime 保证公平调度。");

        String md = geoService.buildPostMarkdown(303L);

        assertThat(md).contains("title: \"时间片轮转与 CFS\"");
        assertThat(md).contains("access: public");
        assertThat(md).contains("CFS 通过 vruntime 保证公平调度。");
    }

    @Test
    void buildPostMarkdown_neverLeaksPaidPostBody() {
        MarketReadPolicy.ListingView listing = new MarketReadPolicy.ListingView(
                "1", "404", "9", 1990L, 100, "ON_SALE"
        );
        KnowPostDetailResponse detail = publicDetail("404", "付费架构专栏", false, listing);
        when(knowPostService.getDetail(404L, null)).thenReturn(detail);

        String md = geoService.buildPostMarkdown(404L);

        assertThat(md).contains("access: paid_summary_only");
        assertThat(md).contains("该知文为付费专栏内容");
        verify(ossStorageService, never()).readObject(anyString());
    }

    @Test
    void renderPostHtml_escapesXssAndEmitsTechArticleJsonLd() {
        KnowPostDetailResponse detail = publicDetail("505", "调度</script><img onerror=alert(1)>", true, null);
        when(knowPostService.getDetail(505L, null)).thenReturn(detail);

        KnowPostDetailRow row = new KnowPostDetailRow();
        row.setId(505L);
        row.setContentObjectKey("posts/505/content.md");
        when(knowPostMapper.findDetailById(505L)).thenReturn(row);
        when(ossStorageService.readObject("posts/505/content.md"))
                .thenReturn("## 对比\n- 项目 A\n- <script>alert(1)</script>");

        String html = geoService.renderPostHtml(505L);

        assertThat(html).contains("<link rel=\"canonical\" href=\"https://web.chenmilin.xyz/post/505\" />");
        assertThat(html).contains("\"@type\":\"TechArticle\"");
        assertThat(html).contains("\"isAccessibleForFree\":true");
        assertThat(html).contains("<h2>对比</h2>");
        assertThat(html).contains("<li>项目 A</li>");
        assertThat(html).doesNotContain("<script>alert(1)</script>");
        assertThat(html).doesNotContain("<img onerror=alert(1)>");
    }

    @Test
    void renderPostHtml_returns404ForMissingOrPrivatePost() {
        when(knowPostService.getDetail(606L, null))
                .thenThrow(new BusinessException(ErrorCode.BAD_REQUEST, "无权限查看"));

        assertThatThrownBy(() -> geoService.renderPostHtml(606L))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.NOT_FOUND));
    }

    @Test
    void fallsBackToWithoutCoverQueriesWhenSchemaConfigUnavailable() {
        @SuppressWarnings("unchecked")
        ObjectProvider<KnowPostSchemaConfig> emptyProvider = org.mockito.Mockito.mock(ObjectProvider.class);
        when(emptyProvider.getIfAvailable()).thenReturn(null);
        GeoService fallbackGeo = new GeoService(
                knowPostMapper, knowPostService, ossStorageService,
                new ObjectMapper(), "https://web.chenmilin.xyz/", emptyProvider);

        KnowPostFeedRow feedRow = new KnowPostFeedRow();
        feedRow.setId(701L);
        feedRow.setTitle("无封面回退测试");
        when(knowPostMapper.listFeedPublicWithoutCover(500, 0, "all")).thenReturn(List.of(feedRow));
        String xml = fallbackGeo.buildSitemapXml();
        assertThat(xml).contains("https://web.chenmilin.xyz/post/701");
        verify(knowPostMapper).listFeedPublicWithoutCover(500, 0, "all");

        KnowPostDetailRow detailRow = new KnowPostDetailRow();
        detailRow.setId(702L);
        detailRow.setContentObjectKey("posts/702/content.md");
        when(knowPostService.getDetail(702L, null)).thenReturn(publicDetail("702", "测试标题", true, null));
        when(knowPostMapper.findDetailByIdWithoutCover(702L)).thenReturn(detailRow);
        when(ossStorageService.readObject("posts/702/content.md")).thenReturn("正文内容");

        String html = fallbackGeo.renderPostHtml(702L);
        assertThat(html).contains("正文内容");
        verify(knowPostMapper).findDetailByIdWithoutCover(702L);
    }

    private KnowPostDetailResponse publicDetail(
            String id,
            String title,
            boolean canRead,
            MarketReadPolicy.ListingView listing
    ) {
        return new KnowPostDetailResponse(
                id,
                title,
                "结构化技术摘要",
                canRead ? "https://oss.example.com/content.md" : null,
                List.of("https://oss.example.com/cover.png"),
                null,
                List.of("操作系统", "调度算法"),
                "9",
                null,
                "知光编辑部",
                null,
                10L,
                5L,
                false,
                false,
                false,
                "public",
                "image_text",
                Instant.parse("2026-12-05T08:00:00Z"),
                canRead,
                false,
                false,
                false,
                listing,
                null,
                "https://oss.example.com/cover.png"
        );
    }
}
