package com.tongji.knowpost.service.impl;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.tongji.cache.hotkey.HotKeyDetector;
import com.tongji.cache.config.CacheProperties;
import com.tongji.counter.service.CounterReadService;
import com.tongji.counter.service.CounterWriteService;
import com.tongji.counter.service.UserCounterService;
import com.tongji.common.exception.BusinessException;
import com.tongji.common.exception.ErrorCode;
import com.tongji.knowpost.config.KnowPostSchemaConfig;
import com.tongji.knowpost.pojo.dto.KnowPostDetailRow;
import com.tongji.knowpost.pojo.entity.KnowPost;
import com.tongji.knowpost.pojo.response.FeedPageResponse;
import com.tongji.knowpost.pojo.response.KnowPostDetailResponse;
import com.tongji.knowpost.id.SnowflakeIdGenerator;
import com.tongji.knowpost.mapper.KnowPostMapper;
import com.tongji.llm.searchService.RagIndexService;
import com.tongji.relation.outbox.OutboxMapper;
import com.tongji.storage.config.OssProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.data.redis.core.SetOperations;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@Tag("unit")
class KnowPostServiceImplTest {

    @Mock
    private KnowPostMapper mapper;
    @Mock
    private CounterReadService counterReadService;
    @Mock
    private CounterWriteService counterWriteService;
    @Mock
    private UserCounterService userCounterService;
    @Mock
    private StringRedisTemplate redis;
    @Mock
    private SetOperations<String, String> setOperations;
    @Mock
    private ValueOperations<String, String> valueOperations;
    @Mock
    private RagIndexService ragIndexService;
    @Mock
    private OutboxMapper outboxMapper;
    @Mock
    private com.tongji.market.MarketReadPolicy marketReadPolicy;
    @Mock
    private com.tongji.storage.OssStorageService storage;
    @Mock
    private KnowPostSchemaConfig schemaConfig;
    @Mock
    private ObjectProvider<KnowPostSchemaConfig> schemaConfigProvider;

    private Cache<String, FeedPageResponse> feedPublicCache;
    private Cache<String, KnowPostDetailResponse> knowPostDetailCache;
    private KnowPostServiceImpl service;

    @BeforeEach
    void setUp() {
        feedPublicCache = Caffeine.newBuilder().build();
        knowPostDetailCache = Caffeine.newBuilder().build();

        lenient().when(redis.opsForSet()).thenReturn(setOperations);
        lenient().when(schemaConfigProvider.getIfAvailable()).thenReturn(schemaConfig);
        lenient().when(schemaConfig.isCoverUrlAvailable()).thenReturn(true);

        CacheProperties cacheProperties = new CacheProperties();
        HotKeyDetector hotKeyDetector = new HotKeyDetector(cacheProperties);
        OssProperties ossProperties = new OssProperties();

        service = new KnowPostServiceImpl(
                mapper,
                new SnowflakeIdGenerator(),
                new ObjectMapper(),
                ossProperties,
                counterReadService,
                counterWriteService,
                userCounterService,
                redis,
                feedPublicCache,
                knowPostDetailCache,
                hotKeyDetector,
                ragIndexService,
                outboxMapper,
                marketReadPolicy,
                storage,
                schemaConfigProvider
        );

    }

    @Test
    void invalidatesSharedFeedCardAfterMarketTransactionCommits() {
        TransactionSynchronizationManager.initSynchronization();
        try {
            service.invalidateMarketDetail(123L);
            var keys = List.of("feed:item-generation", "feed:item:123");
            verify(redis, never()).execute(any(RedisScript.class), eq(keys));
            TransactionSynchronizationManager.getSynchronizations().forEach(TransactionSynchronization::afterCommit);
            verify(redis).execute(any(RedisScript.class), eq(keys));
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void cachedPaidArticleNeverSharesTheOwnersSignedUrlWithAnUnpaidReader() {
        long postId = 123L;
        long owner = 1L;
        long buyer = 2L;
        String objectKey = "private/posts/123/content/00000000-0000-4000-8000-000000000000.md";
        var post = com.tongji.knowpost.pojo.entity.KnowPost.builder()
                .id(postId).creatorId(owner).status("published").visible("public").contentObjectKey(objectKey).build();
        var detail = new com.tongji.knowpost.pojo.dto.KnowPostDetailRow();
        detail.setId(postId);
        detail.setCreatorId(owner);
        detail.setStatus("published");
        detail.setVisible("public");
        detail.setContentObjectKey(objectKey);
        detail.setDescription("摘要");
        when(mapper.findReadState(postId)).thenReturn(post);
        when(mapper.findDetailById(postId)).thenReturn(detail);
        when(redis.opsForValue()).thenReturn(valueOperations);
        when(storage.signPrivateContent(objectKey)).thenReturn("https://example.test/signed");
        when(marketReadPolicy.access(postId, owner, owner, true)).thenReturn(
                new com.tongji.market.MarketReadPolicy.Access(true, true, false, false, null, null));
        when(marketReadPolicy.access(postId, owner, null, true)).thenReturn(
                new com.tongji.market.MarketReadPolicy.Access(true, false, false, false, null, null));
        when(marketReadPolicy.access(postId, owner, buyer, true)).thenReturn(
                new com.tongji.market.MarketReadPolicy.Access(true, true, true, false, null, null));

        assertThat(service.getDetail(postId, owner).contentUrl()).isEqualTo("https://example.test/signed");
        assertThat(knowPostDetailCache.getIfPresent("knowpost:detail:123:v5").contentUrl()).isNull();
        var preview = service.getDetail(postId, null);
        assertThat(preview.canRead()).isFalse();
        assertThat(preview.contentUrl()).isNull();
        assertThat(preview.description()).isEqualTo("摘要");
        assertThat(service.getDetail(postId, buyer).hasEntitlement()).isTrue();
        verify(storage, times(2)).signPrivateContent(objectKey);
    }

    @Test
    void updateMetadataInvalidatesLocalPublicFeedForCurrentAndPreviousHour() {
        long postId = 123L;
        long hourSlot = System.currentTimeMillis() / 3600000L;
        String currentIndexKey = "feed:public:index:" + postId + ":" + hourSlot;
        String previousIndexKey = "feed:public:index:" + postId + ":" + (hourSlot - 1);
        String currentPageKey = "feed:public:20:1:v1";
        String previousPageKey = "feed:public:20:2:v1";

        feedPublicCache.put(currentPageKey, new FeedPageResponse(List.of(), 1, 20, false));
        feedPublicCache.put(previousPageKey, new FeedPageResponse(List.of(), 2, 20, false));

        when(mapper.updateMetadata(any())).thenReturn(1);
        when(setOperations.members(currentIndexKey)).thenReturn(Set.of(currentPageKey, ""));
        when(setOperations.members(previousIndexKey)).thenReturn(Set.of(previousPageKey));

        service.updateMetadata(1L, postId, "title", 2L, List.of("tag"), List.of("img"), null, "public", false, "desc");

        assertThat(feedPublicCache.getIfPresent(currentPageKey)).isNull();
        assertThat(feedPublicCache.getIfPresent(previousPageKey)).isNull();
        verify(setOperations, never()).remove(eq(currentIndexKey), eq(""));
        verify(redis, times(2)).delete("knowpost:detail:" + postId + ":v5");
    }

    @Test
    void updateMetadataRemovesStaleReverseIndexWhenLocalPageMissing() {
        long postId = 456L;
        long hourSlot = System.currentTimeMillis() / 3600000L;
        String currentIndexKey = "feed:public:index:" + postId + ":" + hourSlot;
        String stalePageKey = "feed:public:10:9:v1";

        when(mapper.updateMetadata(any())).thenReturn(1);
        when(setOperations.members(currentIndexKey)).thenReturn(Set.of(stalePageKey));
        when(setOperations.members("feed:public:index:" + postId + ":" + (hourSlot - 1))).thenReturn(Set.of());

        service.updateMetadata(1L, postId, "title", null, List.of(), List.of(), null, "public", false, "desc");

        verify(setOperations, times(2)).remove(currentIndexKey, stalePageKey);
    }

    @Test
    void updateMetadataHandlesCoverUrlPatchAndExplicitClearSemantics() {
        when(mapper.updateMetadata(any())).thenReturn(1);
        ArgumentCaptor<KnowPost> captor = ArgumentCaptor.forClass(KnowPost.class);

        service.updateMetadata(
                1L, 100L, "title", null, List.of(), List.of("https://cdn.example.com/img1.png"),
                "  https://cdn.example.com/cover.png  ", null, "public", false, "desc"
        );
        service.updateMetadata(
                1L, 101L, "title", null, List.of(), List.of("https://cdn.example.com/img1.png"),
                "", null, "public", false, "desc"
        );
        service.updateMetadata(
                1L, 102L, "title", null, List.of(), List.of("https://cdn.example.com/img1.png"),
                null, null, "public", false, "desc"
        );

        assertThatThrownBy(() -> service.updateMetadata(
                1L, 103L, "title", null, List.of(), List.of("https://cdn.example.com/img1.png"),
                "   ", null, "public", false, "desc"
        )).isInstanceOf(BusinessException.class);
        verify(redis, never()).delete("knowpost:detail:103:v5");

        verify(mapper, times(3)).updateMetadata(captor.capture());
        List<KnowPost> captured = captor.getAllValues();
        assertThat(captured.get(0).getCoverUrl()).isEqualTo("https://cdn.example.com/cover.png");
        assertThat(captured.get(1).getCoverUrl()).isEmpty();
        assertThat(captured.get(2).getCoverUrl()).isNull();
    }

    @Test
    void legacyTenArgUpdateMetadataPreservesExistingCoverUrlAsNull() {
        when(mapper.updateMetadata(any())).thenReturn(1);
        ArgumentCaptor<KnowPost> captor = ArgumentCaptor.forClass(KnowPost.class);

        service.updateMetadata(
                1L, 105L, "title", null, List.of("tag"), List.of("https://cdn.example.com/img1.png"),
                null, "public", false, "desc"
        );

        verify(mapper).updateMetadata(captor.capture());
        assertThat(captor.getValue().getCoverUrl()).isNull();
    }

    @Test
    void rejectsExplicitCoverUpdateAndFallsBackDetailQueryWhenCoverColumnUnavailable() {
        @SuppressWarnings("unchecked")
        ObjectProvider<KnowPostSchemaConfig> nullProvider = org.mockito.Mockito.mock(ObjectProvider.class);
        when(nullProvider.getIfAvailable()).thenReturn(null);
        KnowPostServiceImpl fallbackService = new KnowPostServiceImpl(
                mapper,
                new SnowflakeIdGenerator(),
                new ObjectMapper(),
                new OssProperties(),
                counterReadService,
                counterWriteService,
                userCounterService,
                redis,
                feedPublicCache,
                knowPostDetailCache,
                new HotKeyDetector(new CacheProperties()),
                ragIndexService,
                outboxMapper,
                marketReadPolicy,
                storage,
                nullProvider
        );

        assertThatThrownBy(() -> fallbackService.updateMetadata(
                1L, 106L, "title", null, List.of(), List.of(),
                "https://cdn.example.com/cover.png", null, "public", false, "desc"
        )).isInstanceOfSatisfying(BusinessException.class, ex -> {
            assertThat(ex.getErrorCode()).isEqualTo(ErrorCode.BAD_REQUEST);
            assertThat(ex.getMessage()).contains("暂不支持单独设置封面");
        });
        verify(mapper, never()).updateMetadata(any());
        verify(redis, never()).delete("knowpost:detail:106:v5");

        assertThatThrownBy(() -> fallbackService.updateMetadata(
                1L, 108L, "title", null, List.of(), List.of(),
                "   ", null, "public", false, "desc"
        )).isInstanceOfSatisfying(BusinessException.class, ex -> {
            assertThat(ex.getErrorCode()).isEqualTo(ErrorCode.BAD_REQUEST);
            assertThat(ex.getMessage()).contains("封面地址不能为空白");
        });
        verify(mapper, never()).updateMetadata(any());

        when(mapper.updateMetadata(any())).thenReturn(1);
        ArgumentCaptor<KnowPost> patchCaptor = ArgumentCaptor.forClass(KnowPost.class);
        fallbackService.updateMetadata(
                1L, 106L, "title", null, List.of(), List.of(),
                "", null, "public", false, "desc"
        );
        fallbackService.updateMetadata(
                1L, 109L, "title", null, List.of(), List.of(),
                null, null, "public", false, "desc"
        );
        verify(mapper, times(2)).updateMetadata(patchCaptor.capture());
        assertThat(patchCaptor.getAllValues()).extracting(KnowPost::getCoverUrl).containsOnlyNulls();

        long postId = 107L;
        var post = KnowPost.builder().id(postId).creatorId(1L).status("published").visible("public").build();
        KnowPostDetailRow row = new KnowPostDetailRow();
        row.setId(postId);
        row.setCreatorId(1L);
        row.setStatus("published");
        row.setVisible("public");
        row.setImgUrls("[\"https://cdn.example.com/first.png\"]");
        when(mapper.findReadState(postId)).thenReturn(post);
        when(marketReadPolicy.access(postId, 1L, null, true)).thenReturn(
                new com.tongji.market.MarketReadPolicy.Access(false, true, false, false, null, null));
        when(redis.opsForValue()).thenReturn(valueOperations);
        when(mapper.findDetailByIdWithoutCover(postId)).thenReturn(row);

        KnowPostDetailResponse detail = fallbackService.getDetail(postId, null);
        assertThat(detail.coverUrl()).isEqualTo("https://cdn.example.com/first.png");
        verify(mapper).findDetailByIdWithoutCover(postId);
        verify(mapper, never()).findDetailById(postId);
    }

    @Test
    void deleteAlsoInvalidatesLocalPublicFeedBecauseItUsesDoubleDelete() {
        long postId = 789L;
        long hourSlot = System.currentTimeMillis() / 3600000L;
        String indexKey = "feed:public:index:" + postId + ":" + hourSlot;
        String pageKey = "feed:public:20:3:v1";
        feedPublicCache.put(pageKey, new FeedPageResponse(List.of(), 3, 20, false));

        when(setOperations.members(indexKey)).thenReturn(Set.of(pageKey));
        when(setOperations.members("feed:public:index:" + postId + ":" + (hourSlot - 1))).thenReturn(Set.of());
        when(mapper.softDelete(postId, 1L)).thenReturn(1);

        service.delete(1L, postId);

        assertThat(feedPublicCache.getIfPresent(pageKey)).isNull();
        verify(setOperations, times(2)).members(indexKey);
        verify(ragIndexService).deletePost(postId);
    }

    @Test
    void updateVisibilityDeletesRagChunksWhenPostBecomesPrivate() {
        long postId = 790L;
        when(mapper.updateVisibility(postId, 1L, "private")).thenReturn(1);

        service.updateVisibility(1L, postId, "private");

        verify(ragIndexService).deletePost(postId);
        verify(ragIndexService, never()).ensureIndexed(postId);
    }

    @Test
    void updateVisibilityEnsuresIndexWhenPostBecomesPublic() {
        long postId = 791L;
        when(mapper.updateVisibility(postId, 1L, "public")).thenReturn(1);

        service.updateVisibility(1L, postId, "public");

        verify(ragIndexService).ensureIndexed(postId);
        verify(ragIndexService, never()).deletePost(postId);
    }

    @Test
    void updateMetadataDeletesRagChunksWhenVisibilityIsNotPublic() {
        long postId = 792L;
        when(mapper.updateMetadata(any())).thenReturn(1);

        service.updateMetadata(1L, postId, "title", null, List.of(), List.of(), null, "followers", false, "desc");

        verify(ragIndexService).deletePost(postId);
    }

    @Test
    void confirmContentAlsoInvalidatesLocalPublicFeedBecauseItUsesDoubleDelete() {
        long postId = 9527L;
        long hourSlot = System.currentTimeMillis() / 3600000L;
        String indexKey = "feed:public:index:" + postId + ":" + hourSlot;
        String pageKey = "feed:public:20:4:v1";
        feedPublicCache.put(pageKey, new FeedPageResponse(List.of(), 4, 20, false));

        when(setOperations.members(indexKey)).thenReturn(Set.of(pageKey));
        when(setOperations.members("feed:public:index:" + postId + ":" + (hourSlot - 1))).thenReturn(Set.of());
        when(mapper.updateContent(any())).thenReturn(1);

        when(mapper.findByIdForUpdate(postId)).thenReturn(
                com.tongji.knowpost.pojo.entity.KnowPost.builder().id(postId).creatorId(1L).status("published").build());
        service.confirmContent(1L, postId, "posts/" + postId + "/content.md", "etag", 100L, "sha256");

        assertThat(feedPublicCache.getIfPresent(pageKey)).isNull();
        verify(setOperations, times(2)).members(indexKey);
    }

    // ==================== 新增双删测试（带详细日志）====================

    @Test
    void invalidateFeedLocalCache_shouldAlwaysPerformDoubleDelete_whenLocalCacheExists() {
        System.out.println("\n" + "=".repeat(80));
        System.out.println("🧪 [TEST-1] 本地缓存存在时执行双删");
        System.out.println("=".repeat(80));

        long postId = 1001L;
        long hourSlot = System.currentTimeMillis() / 3600000L;
        String indexKey = "feed:public:index:" + postId + ":" + hourSlot;
        String pageKey = "feed:public:20:5:v1";

        System.out.println("\n📝 [准备阶段]");
        System.out.println("  ├─ Post ID: " + postId);
        System.out.println("  ├─ 当前时间槽: " + hourSlot);
        System.out.println("  ├─ Redis 索引 Key: " + indexKey);
        System.out.println("  └─ 页面缓存 Key: " + pageKey);

        feedPublicCache.put(pageKey, new FeedPageResponse(List.of(), 5, 20, false));

        System.out.println("\n📦 [初始状态] 模拟本地缓存已存在数据:");
        System.out.println("  └─ feedPublicCache.getIfPresent('" + pageKey + "') = "
                + (feedPublicCache.getIfPresent(pageKey) != null ? "✅ 存在" : "❌ 不存在"));

        when(mapper.updateMetadata(any())).thenReturn(1);
        when(setOperations.members(indexKey)).thenReturn(Set.of(pageKey));
        when(setOperations.members("feed:public:index:" + postId + ":" + (hourSlot - 1))).thenReturn(Set.of());

        System.out.println("\n⚙️  [执行操作] 调用 service.updateMetadata()...");
        service.updateMetadata(1L, postId, "title", null, List.of(), List.of(), null, "public", false, "desc");

        System.out.println("\n✅ [验证结果] 双删执行后:");

        boolean localCacheCleared = feedPublicCache.getIfPresent(pageKey) == null;
        System.out.println("  ├─ ✅ 本地缓存清除: " + (localCacheCleared ? "成功 ✓" : "失败 ✗"));
        System.out.println("  └─ ✅ Redis 索引清理: 验证中...");

        assertThat(feedPublicCache.getIfPresent(pageKey)).isNull();
        verify(setOperations, times(2)).remove(indexKey, pageKey);

        System.out.println("\n  └─ ✅ Redis remove() 调用次数: 2 次 (延迟双删)");
        System.out.println("\n🎉 [结论] 双删策略执行成功！本地缓存和Redis索引都已清理\n");
    }

    @Test
    void invalidateFeedLocalCache_shouldCleanRedisIndexEvenWhenLocalCacheMissing() {
        System.out.println("\n" + "=".repeat(80));
        System.out.println("🧪 [TEST-2] 本地缓存不存在时也清理Redis索引");
        System.out.println("=".repeat(80));

        long postId = 1002L;
        long hourSlot = System.currentTimeMillis() / 3600000L;
        String indexKey = "feed:public:index:" + postId + ":" + hourSlot;
        String stalePageKey = "feed:public:10:99:v1";

        System.out.println("\n📝 [准备阶段]");
        System.out.println("  ├─ Post ID: " + postId);
        System.out.println("  ├─ Redis 索引 Key: " + indexKey);
        System.out.println("  └─ 过期页面 Key: " + stalePageKey);

        System.out.println("\n📦 [初始状态] 本地缓存为空:");
        System.out.println("  └─ feedPublicCache.getIfPresent('" + stalePageKey + "') = "
                + (feedPublicCache.getIfPresent(stalePageKey) != null ? "❌ 意外存在" : "✅ 不存在（符合预期）"));

        when(mapper.updateMetadata(any())).thenReturn(1);
        when(setOperations.members(indexKey)).thenReturn(Set.of(stalePageKey));
        when(setOperations.members("feed:public:index:" + postId + ":" + (hourSlot - 1))).thenReturn(Set.of());

        System.out.println("\n⚙️  [执行操作] 调用 service.updateMetadata()...");
        service.updateMetadata(1L, postId, "title", null, List.of(), List.of(), null, "public", false, "desc");

        System.out.println("\n✅ [验证结果]:");
        System.out.println("  └─ ✅ 即使本地没有缓存，也会清理 Redis Set 中的过期索引");
        
        verify(setOperations, times(2)).remove(indexKey, stalePageKey);

        System.out.println("     → Redis remove('" + stalePageKey + "') 被调用 2 次");
        System.out.println("\n🎉 [结论] 防止Redis Set索引泄漏！过期引用已被清理\n");
    }

    @Test
    void invalidateFeedLocalCache_shouldSkipNullAndBlankKeysSafely() {
        System.out.println("\n" + "=".repeat(80));
        System.out.println("🧪 [TEST-3] Null/空值安全处理");
        System.out.println("=".repeat(80));

        long postId = 1003L;
        long hourSlot = System.currentTimeMillis() / 3600000L;
        String indexKey = "feed:public:index:" + postId + ":" + hourSlot;
        String validPageKey = "feed:public:20:6:v1";
        java.util.HashSet<String> keysWithNulls = new java.util.HashSet<>();
        keysWithNulls.add(validPageKey);
        keysWithNulls.add(null);
        keysWithNulls.add("");

        System.out.println("\n📝 [准备阶段]");
        System.out.println("  ├─ Post ID: " + postId);
        System.out.println("  ├─ Redis 索引 Key: " + indexKey);
        System.out.println("  └─ 模拟脏数据集合: [" + validPageKey + ", null, \"\"]");

        when(mapper.updateMetadata(any())).thenReturn(1);
        when(setOperations.members(indexKey)).thenReturn(keysWithNulls);
        when(setOperations.members("feed:public:index:" + postId + ":" + (hourSlot - 1))).thenReturn(Set.of());

        System.out.println("\n⚙️  [执行操作] 调用 service.updateMetadata()...");
        service.updateMetadata(1L, postId, "title", null, List.of(), List.of(), null, "public", false, "desc");

        System.out.println("\n✅ [验证结果] 安全处理检查:");
        System.out.println("  ├─ ✅ 有效 key '" + validPageKey + "' 已删除");
        System.out.println("  ├─ ✅ null 值未传给 Redis (安全跳过)");
        System.out.println("  └─ ✅ 空字符串未传给 Redis (安全跳过)");

        verify(setOperations, times(2)).remove(eq(indexKey), eq(validPageKey));
        verify(setOperations, never()).remove(eq(indexKey), isNull());
        verify(setOperations, never()).remove(eq(indexKey), eq(""));

        System.out.println("\n🎉 [结论] 脏数据处理正确！只清理有效数据，null/空串被安全忽略\n");
    }

    @Test
    void invalidateFeedLocalCache_shouldProcessBothCurrentAndPreviousHourSlots() {
        System.out.println("\n" + "=".repeat(80));
        System.out.println("🧪 [TEST-4] 双时间窗口遍历（当前小时+前一小时）");
        System.out.println("=".repeat(80));

        long postId = 1004L;
        long hourSlot = System.currentTimeMillis() / 3600000L;
        String currentIndexKey = "feed:public:index:" + postId + ":" + hourSlot;
        String previousIndexKey = "feed:public:index:" + postId + ":" + (hourSlot - 1);
        String currentPageKey = "feed:public:20:7:v1";
        String previousPageKey = "feed:public:20:8:v1";

        System.out.println("\n📝 [准备阶段]");
        System.out.println("  ├─ Post ID: " + postId);
        System.out.println("  ├─ 当前时间槽: " + hourSlot);
        System.out.println("  │   └─ 索引 Key: " + currentIndexKey);
        System.out.println("  ├─ 前一时间槽: " + (hourSlot - 1));
        System.out.println("  │   └─ 索引 Key: " + previousIndexKey);
        System.out.println("  └─ 模拟跨小时的缓存数据");

        feedPublicCache.put(currentPageKey, new FeedPageResponse(List.of(), 7, 20, false));
        feedPublicCache.put(previousPageKey, new FeedPageResponse(List.of(), 8, 20, false));

        System.out.println("\n📦 [初始状态] 两个时间窗口都有缓存:");
        System.out.println("  ├─ 当前小时缓存 '" + currentPageKey + "': ✅ 存在");
        System.out.println("  └─ 前一小时缓存 '" + previousPageKey + "': ✅ 存在");

        when(mapper.updateMetadata(any())).thenReturn(1);
        when(setOperations.members(currentIndexKey)).thenReturn(Set.of(currentPageKey));
        when(setOperations.members(previousIndexKey)).thenReturn(Set.of(previousPageKey));

        System.out.println("\n⚙️  [执行操作] 调用 service.updateMetadata()...");
        service.updateMetadata(1L, postId, "title", null, List.of(), List.of(), null, "public", false, "desc");

        System.out.println("\n✅ [验证结果] 双时间窗口清理:");

        boolean currentCleared = feedPublicCache.getIfPresent(currentPageKey) == null;
        boolean previousCleared = feedPublicCache.getIfPresent(previousPageKey) == null;
        
        System.out.println("  ├─ ✅ 当前小时缓存清除: " + (currentCleared ? "成功 ✓" : "失败 ✗"));
        System.out.println("  ├─ ✅ 前一小时缓存清除: " + (previousCleared ? "成功 ✓" : "失败 ✗"));
        System.out.println("  └─ ✅ Redis 索引清理: 验证中...");

        assertThat(feedPublicCache.getIfPresent(currentPageKey)).isNull();
        assertThat(feedPublicCache.getIfPresent(previousPageKey)).isNull();
        verify(setOperations, times(2)).remove(currentIndexKey, currentPageKey);
        verify(setOperations, times(2)).remove(previousIndexKey, previousPageKey);

        System.out.println("     → 当前小时 Redis remove() × 2 次");
        System.out.println("     → 前一小时 Redis remove() × 2 次");
        System.out.println("\n🎉 [结论] 跨小时边界场景处理正确！两个时间窗口都被覆盖\n");
    }

    @Test
    void invalidateFeedLocalCache_shouldHandleEmptySetGracefully() {
        System.out.println("\n" + "=".repeat(80));
        System.out.println("🧪 [TEST-5] 空 Set 边界条件处理");
        System.out.println("=".repeat(80));

        long postId = 1005L;
        long hourSlot = System.currentTimeMillis() / 3600000L;
        String currentIndexKey = "feed:public:index:" + postId + ":" + hourSlot;
        String previousIndexKey = "feed:public:index:" + postId + ":" + (hourSlot - 1);

        System.out.println("\n📝 [准备阶段]");
        System.out.println("  ├─ Post ID: " + postId);
        System.out.println("  ├─ 当前时间槽索引: " + currentIndexKey + " (空)");
        System.out.println("  └─ 前一时间槽索引: " + previousIndexKey + " (空)");

        System.out.println("\n📦 [初始状态] 该知文尚未被任何 feed 流缓存");
        System.out.println("  └─ Redis Set 返回空集合: Set.of()");

        when(mapper.updateMetadata(any())).thenReturn(1);
        when(setOperations.members(currentIndexKey)).thenReturn(Set.of());
        when(setOperations.members(previousIndexKey)).thenReturn(Set.of());

        System.out.println("\n⚙️  [执行操作] 调用 service.updateMetadata()...");
        service.updateMetadata(1L, postId, "title", null, List.of(), List.of(), null, "public", false, "desc");

        System.out.println("\n✅ [验证结果] 边界条件处理:");
        System.out.println("  └─ ✅ 未调用任何 Redis remove 操作（避免无意义网络开销）");

        verify(setOperations, never()).remove(anyString(), anyString());

        System.out.println("\n🎉 [结论] 空Set优雅处理！不会触发多余的网络请求\n");
    }
}
