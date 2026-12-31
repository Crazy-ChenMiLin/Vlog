package com.tongji.knowpost;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.benmanes.caffeine.cache.Cache;
import com.tongji.auth.tokenservice.JwtService;
import com.tongji.cache.hotkey.HotKeyDetector;
import com.tongji.common.exception.BusinessException;
import com.tongji.config.EsProperties;
import com.tongji.counter.service.CounterReadService;
import com.tongji.counter.service.CounterWriteService;
import com.tongji.counter.service.UserCounterService;
import com.tongji.knowpost.mapper.KnowPostMapper;
import com.tongji.knowpost.pojo.dto.KnowPostDetailRow;
import com.tongji.knowpost.pojo.entity.KnowPost;
import com.tongji.knowpost.pojo.response.FeedPageResponse;
import com.tongji.knowpost.pojo.response.KnowPostDetailResponse;
import com.tongji.knowpost.service.impl.KnowPostServiceImpl;
import com.tongji.llm.searchService.RagIndexService;
import com.tongji.market.MarketReadPolicy;
import com.tongji.market.MarketService;
import com.tongji.relation.outbox.OutboxMapper;
import com.tongji.storage.OssStorageService;
import com.tongji.storage.api.StorageController;
import com.tongji.storage.api.dto.StoragePresignRequest;
import com.tongji.storage.api.dto.StoragePresignResponse;
import com.tongji.storage.config.OssProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.ai.vectorstore.VectorStore;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.security.oauth2.jwt.Jwt;

import java.util.List;
import java.util.function.Function;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class KnowPostInteractiveHtmlTest {

    private static final long OWNER_ID = 1001L;
    private static final long POST_ID = 9001L;

    private KnowPostMapper mapper;
    private OssStorageService ossStorageService;
    private MarketReadPolicy marketReadPolicy;
    private MarketService marketService;
    private JwtService jwtService;
    private RagIndexService ragIndexService;
    private OutboxMapper outboxMapper;
    private StringRedisTemplate redis;
    private KnowPostServiceImpl knowPostService;
    private StorageController storageController;

    @SuppressWarnings("unchecked")
    @BeforeEach
    void setUp() {
        mapper = mock(KnowPostMapper.class);
        ossStorageService = mock(OssStorageService.class);
        marketReadPolicy = mock(MarketReadPolicy.class);
        marketService = mock(MarketService.class);
        jwtService = mock(JwtService.class);
        ragIndexService = mock(RagIndexService.class);
        outboxMapper = mock(OutboxMapper.class);
        redis = mock(StringRedisTemplate.class);

        OssProperties ossProperties = new OssProperties();
        ossProperties.setBucket("zhiguang");
        ossProperties.setPublicDomain("https://cdn.example.com");

        knowPostService = new KnowPostServiceImpl(
                mapper,
                new com.tongji.knowpost.id.SnowflakeIdGenerator(),
                new ObjectMapper(),
                ossProperties,
                mock(CounterReadService.class),
                mock(CounterWriteService.class),
                mock(UserCounterService.class),
                redis,
                mock(Cache.class),
                mock(Cache.class),
                mock(HotKeyDetector.class),
                ragIndexService,
                outboxMapper,
                marketReadPolicy,
                ossStorageService,
                null
        );

        storageController = new StorageController(
                ossStorageService,
                jwtService,
                mapper,
                marketReadPolicy,
                marketService
        );
    }

    @Test
    void htmlPresignForcesPlainTextContentTypeAndNormalizesHtmExtension() {
        Jwt jwt = mock(Jwt.class);
        when(jwtService.extractUserId(jwt)).thenReturn(OWNER_ID);
        when(mapper.findById(POST_ID)).thenReturn(KnowPost.builder()
                .id(POST_ID).creatorId(OWNER_ID).status("draft").build());
        when(ossStorageService.privateContentEnabled()).thenReturn(false);
        when(marketReadPolicy.isPaid(POST_ID)).thenReturn(false);
        when(ossStorageService.generatePresignedPutUrl(anyString(), anyString(), anyInt()))
                .thenReturn("https://oss.example.com/put");
        when(ossStorageService.publicUrl(anyString()))
                .thenAnswer(inv -> "https://cdn.example.com/" + inv.getArgument(0));

        StoragePresignResponse resp = storageController.presign(
                new StoragePresignRequest("knowpost_content", String.valueOf(POST_ID), "text/html", ".htm"),
                jwt
        );

        assertThat(resp.objectKey()).isEqualTo("posts/" + POST_ID + "/content.html");
        assertThat(resp.headers()).containsEntry("Content-Type", OssStorageService.SAFE_HTML_CONTENT_TYPE);
        verify(ossStorageService).generatePresignedPutUrl(
                "posts/" + POST_ID + "/content.html",
                OssStorageService.SAFE_HTML_CONTENT_TYPE,
                600
        );
    }

    @Test
    void markdownPresignKeepsMarkdownContentType() {
        Jwt jwt = mock(Jwt.class);
        when(jwtService.extractUserId(jwt)).thenReturn(OWNER_ID);
        when(mapper.findById(POST_ID)).thenReturn(KnowPost.builder()
                .id(POST_ID).creatorId(OWNER_ID).status("draft").build());
        when(ossStorageService.privateContentEnabled()).thenReturn(false);
        when(marketReadPolicy.isPaid(POST_ID)).thenReturn(false);
        when(ossStorageService.generatePresignedPutUrl(anyString(), anyString(), anyInt()))
                .thenReturn("https://oss.example.com/put");
        when(ossStorageService.publicUrl(anyString()))
                .thenAnswer(inv -> "https://cdn.example.com/" + inv.getArgument(0));

        StoragePresignResponse resp = storageController.presign(
                new StoragePresignRequest("knowpost_content", String.valueOf(POST_ID), "text/markdown", ".md"),
                jwt
        );

        assertThat(resp.objectKey()).isEqualTo("posts/" + POST_ID + "/content.md");
        assertThat(resp.headers()).containsEntry("Content-Type", "text/markdown");
    }

    @Test
    void confirmHtmlSetsInteractiveHtmlTypeAndRejectsOversizeFiles() {
        when(mapper.findByIdForUpdate(POST_ID)).thenReturn(KnowPost.builder()
                .id(POST_ID).creatorId(OWNER_ID).status("draft").build());
        when(ossStorageService.privateContentEnabled()).thenReturn(false);
        when(marketReadPolicy.isPaid(POST_ID)).thenReturn(false);
        when(mapper.updateContent(any())).thenReturn(1);

        knowPostService.confirmContent(OWNER_ID, POST_ID, "posts/" + POST_ID + "/content.html", "\"etag\"", 1024L, "a".repeat(64));

        ArgumentCaptor<KnowPost> captor = ArgumentCaptor.forClass(KnowPost.class);
        verify(mapper).updateContent(captor.capture());
        assertThat(captor.getValue().getType()).isEqualTo(KnowPostServiceImpl.TYPE_INTERACTIVE_HTML);

        assertThatThrownBy(() -> knowPostService.confirmContent(
                OWNER_ID,
                POST_ID,
                "posts/" + POST_ID + "/content.html",
                "\"etag\"",
                KnowPostServiceImpl.MAX_INTERACTIVE_HTML_BYTES + 1,
                "a".repeat(64)
        )).isInstanceOf(BusinessException.class)
                .hasMessageContaining("2MB");
    }

    @Test
    void updateMetadataDoesNotOverwriteInteractiveHtmlType() {
        when(mapper.updateMetadata(any())).thenReturn(1);

        knowPostService.updateMetadata(
                OWNER_ID,
                POST_ID,
                "交互架构图",
                null,
                List.of("架构"),
                List.of(),
                null,
                null,
                "public",
                false,
                "系统架构交互展示"
        );

        ArgumentCaptor<KnowPost> captor = ArgumentCaptor.forClass(KnowPost.class);
        verify(mapper).updateMetadata(captor.capture());
        assertThat(captor.getValue().getType()).isNull();
    }

    @Test
    void ragIndexServiceSkipsInteractiveHtmlPosts() throws Exception {
        VectorStore vectorStore = mock(VectorStore.class);
        ElasticsearchClient es = mock(ElasticsearchClient.class);
        EsProperties esProps = new EsProperties();
        esProps.setIndex("zhiguang-ai-index");
        RagIndexService service = new RagIndexService(vectorStore, mapper, es, esProps, ossStorageService, null);

        KnowPostDetailRow row = new KnowPostDetailRow();
        row.setId(POST_ID);
        row.setStatus("published");
        row.setVisible("public");
        row.setType("interactive_html");
        row.setContentObjectKey("posts/" + POST_ID + "/content.html");
        row.setContentUrl("https://cdn.example.com/posts/" + POST_ID + "/content.html");
        when(mapper.findDetailById(POST_ID)).thenReturn(row);
        when(mapper.findDetailByIdWithoutCover(POST_ID)).thenReturn(row);

        int indexed = service.reindexSinglePost(POST_ID);

        assertThat(indexed).isZero();
        verify(es).deleteByQuery(any(Function.class));
        verifyNoInteractions(vectorStore);

        // ES 清理异常时同样不阻断 interactive_html 跳过路径
        when(es.deleteByQuery(any(Function.class))).thenThrow(new RuntimeException("es unavailable"));
        assertThat(service.reindexSinglePost(POST_ID)).isZero();
    }
}
