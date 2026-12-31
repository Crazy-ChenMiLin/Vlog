package com.tongji.knowpost.service.impl;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.tongji.cache.config.CacheProperties;
import com.tongji.cache.hotkey.HotKeyDetector;
import com.tongji.counter.service.CounterReadService;
import com.tongji.knowpost.config.KnowPostSchemaConfig;
import com.tongji.knowpost.mapper.KnowPostMapper;
import com.tongji.knowpost.pojo.dto.KnowPostFeedRow;
import com.tongji.knowpost.pojo.response.FeedItemResponse;
import com.tongji.knowpost.pojo.response.FeedPageResponse;
import com.tongji.market.MarketRepository;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.data.redis.core.SetOperations;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.data.redis.core.script.RedisScript;

import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@Tag("unit")
class KnowPostFeedServiceImplTest {

    @Mock
    private KnowPostMapper mapper;
    @Mock
    private StringRedisTemplate redis;
    @Mock
    private ValueOperations<String, String> valueOperations;
    @Mock
    private SetOperations<String, String> setOperations;
    @Mock
    private CounterReadService counterReadService;
    @Mock
    private MarketRepository marketRepository;
    @Mock
    private KnowPostSchemaConfig schemaConfig;
    @Mock
    private ObjectProvider<KnowPostSchemaConfig> schemaConfigProvider;

    private Cache<String, FeedPageResponse> feedPublicCache;
    private Cache<String, FeedPageResponse> feedMineCache;
    private KnowPostFeedServiceImpl service;

    @BeforeEach
    void setUp() {
        feedPublicCache = Caffeine.newBuilder().build();
        feedMineCache = Caffeine.newBuilder().build();

        lenient().when(redis.opsForValue()).thenReturn(valueOperations);
        lenient().when(redis.opsForSet()).thenReturn(setOperations);
        lenient().when(redis.getExpire(anyString())).thenReturn(60L);
        lenient().when(counterReadService.getCounts(anyString(), anyString(), any()))
                .thenReturn(Map.of("like", 3L, "fav", 1L));
        lenient().when(schemaConfigProvider.getIfAvailable()).thenReturn(schemaConfig);
        lenient().when(schemaConfig.isCoverUrlAvailable()).thenReturn(true);

        HotKeyDetector hotKeyDetector = new HotKeyDetector(new CacheProperties());
        service = new KnowPostFeedServiceImpl(
                mapper,
                redis,
                new ObjectMapper(),
                counterReadService,
                marketRepository,
                feedPublicCache,
                feedMineCache,
                hotKeyDetector,
                schemaConfigProvider
        );
    }

    @Test
    void getPublicFeedPaidFilterReturnsPriceAndEntitlementWithoutPollutingCache() {
        KnowPostFeedRow row = new KnowPostFeedRow();
        row.setId(101L);
        row.setTitle("Java 并发专栏");
        row.setDescription("深入理解 JMM");
        row.setTags("[\"Java\"]");
        row.setImgUrls("[]");
        row.setAuthorNickname("作者A");
        row.setPublishTime(Instant.now());
        row.setIsTop(false);
        row.setIsPaid(true);
        row.setPriceFen(1990L);

        when(mapper.listFeedPublic(21, 0, "paid")).thenReturn(List.of(row));
        when(marketRepository.entitledPostIds(anyCollection(), eq(88L))).thenReturn(Set.of(101L));

        FeedPageResponse resp = service.getPublicFeed(1, 20, "paid", 88L);

        assertThat(resp.items()).hasSize(1);
        assertThat(resp.items().getFirst().isPaid()).isTrue();
        assertThat(resp.items().getFirst().priceFen()).isEqualTo(1990L);
        assertThat(resp.items().getFirst().hasEntitlement()).isTrue();
        verify(mapper).listFeedPublic(21, 0, "paid");

        // Second call as anonymous user reads from shared cache and should see hasEntitlement=false
        FeedPageResponse anonResp = service.getPublicFeed(1, 20, "paid", null);
        assertThat(anonResp.items().getFirst().isPaid()).isTrue();
        assertThat(anonResp.items().getFirst().priceFen()).isEqualTo(1990L);
        assertThat(anonResp.items().getFirst().hasEntitlement()).isFalse();
    }

    @Test
    void getPublicFeedFreeFilterNormalizesInvalidValueToAll() {
        when(mapper.listFeedPublic(anyInt(), anyInt(), anyString())).thenReturn(List.of());

        service.getPublicFeed(1, 20, "free", null);
        verify(mapper).listFeedPublic(21, 0, "free");

        service.getPublicFeed(1, 20, "unexpected", null);
        verify(mapper).listFeedPublic(21, 0, "all");
    }

    @Test
    void keepsLatestOrderAcrossDatabaseAndFragmentCache() {
        Map<String, String> cache = useRedisValues();
        stubItemCacheWrites(cache);
        when(valueOperations.multiGet(anyList())).thenAnswer(invocation -> {
            List<String> keys = invocation.getArgument(0);
            return keys.stream().map(cache::get).toList();
        });
        when(mapper.listFeedPublic(3, 0, "all")).thenReturn(List.of(row(3L), row(2L), row(1L)));

        FeedPageResponse databasePage = service.getPublicFeed(1, 2, "all", null);
        assertThat(databasePage.items()).extracting(FeedItemResponse::id).containsExactly("3", "2");
        feedPublicCache.invalidateAll();
        cache.remove("feed:public:all:2:1:v3");

        FeedPageResponse fragmentPage = service.getPublicFeed(1, 2, "all", null);
        assertThat(fragmentPage.items()).extracting(FeedItemResponse::id).containsExactly("3", "2");
        assertThat(fragmentPage.hasMore()).isTrue();
        verify(mapper, times(1)).listFeedPublic(3, 0, "all");
    }

    @Test
    void loadsVisibleCardsInRequestedOrderAndIncludesReadingEntitlement() {
        KnowPostFeedRow paid = row(1L);
        paid.setIsPaid(true);
        paid.setPriceFen(1990L);
        Map<String, String> cache = new HashMap<>();
        cache.put("feed:item:4", """
                {"id":"4","title":"缓存标题","isPaid":true,"priceFen":2990,"liked":true,"hasEntitlement":true}
                """);
        when(valueOperations.multiGet(anyList())).thenAnswer(invocation -> {
            List<String> keys = invocation.getArgument(0);
            return keys.stream().map(cache::get).toList();
        });
        stubItemCacheWrites(cache);
        when(mapper.listPublicFeedByIds(List.of(1L, 2L, 3L), "all")).thenReturn(List.of(row(3L), paid));
        when(marketRepository.entitledPostIds(Set.of(1L, 4L), 88L)).thenReturn(Set.of(1L));
        when(counterReadService.getCountsBatch("knowpost", List.of("1", "4"), List.of("like", "fav")))
                .thenReturn(Map.of("4", Map.of("like", 70L)));

        List<FeedItemResponse> items = service.listPublicFeedItemsByIds(List.of(1L, 4L, 2L, 3L), "paid", 88L);
        assertThat(items).extracting(FeedItemResponse::id).containsExactly("1", "4");
        assertThat(items.getFirst().hasEntitlement()).isTrue();
        assertThat(items.getLast().hasEntitlement()).isFalse();
        assertThat(items.getLast().liked()).isFalse();
        assertThat(items.getLast().likeCount()).isEqualTo(70);
        assertThat(cache).containsKeys("feed:item:1", "feed:item:3", "feed:item:4").doesNotContainKey("feed:item:2");
        assertThat(service.listPublicFeedItemsByIds(List.of(4L, 3L, 1L), "free", 99L))
                .extracting(FeedItemResponse::id).containsExactly("3");
        verify(mapper, times(1)).listPublicFeedByIds(anyList(), eq("all"));
    }

    @Test
    void fallsBackToWithoutCoverQueriesWhenSchemaConfigMissing() {
        @SuppressWarnings("unchecked")
        ObjectProvider<KnowPostSchemaConfig> emptyProvider = org.mockito.Mockito.mock(ObjectProvider.class);
        when(emptyProvider.getIfAvailable()).thenReturn(null);
        KnowPostFeedServiceImpl fallbackService = new KnowPostFeedServiceImpl(
                mapper, redis, new ObjectMapper(), counterReadService, marketRepository,
                feedPublicCache, feedMineCache, new HotKeyDetector(new CacheProperties()), emptyProvider);

        useRedisValues();
        KnowPostFeedRow feedRow = row(301L);
        feedRow.setImgUrls("[\"https://cdn.example.com/first.png\"]");
        when(mapper.listFeedPublicWithoutCover(21, 0, "all")).thenReturn(List.of(feedRow));
        FeedPageResponse feedResp = fallbackService.getPublicFeed(1, 20, "all", null);
        assertThat(feedResp.items()).hasSize(1);
        assertThat(feedResp.items().getFirst().coverImage()).isEqualTo("https://cdn.example.com/first.png");
        verify(mapper).listFeedPublicWithoutCover(21, 0, "all");

        KnowPostFeedRow byIdRow = row(302L);
        when(mapper.listPublicFeedByIdsWithoutCover(List.of(302L), "all")).thenReturn(List.of(byIdRow));
        List<FeedItemResponse> byIdItems = fallbackService.listPublicFeedItemsByIds(List.of(302L), "all", 88L);
        assertThat(byIdItems).extracting(FeedItemResponse::id).containsExactly("302");
        verify(mapper).listPublicFeedByIdsWithoutCover(List.of(302L), "all");
    }

    @Test
    void mapperUsesDeterministicLatestOrderAndAppliesFiltersWhenReadingPublicIds() throws Exception {
        Configuration configuration = new Configuration();
        String resource = "mapper/KnowPostMapper.xml";
        try (var input = KnowPostMapper.class.getClassLoader().getResourceAsStream(resource)) {
            new XMLMapperBuilder(input, configuration, resource, configuration.getSqlFragments()).parse();
        }
        String namespace = KnowPostMapper.class.getName();
        String latest = configuration.getMappedStatement(namespace + ".listFeedPublic")
                .getBoundSql(Map.of("limit", 20, "offset", 0, "priceType", "all")).getSql();
        String recommended = configuration.getMappedStatement(namespace + ".listPublicFeedByIds")
                .getBoundSql(Map.of("ids", List.of(1L, 2L), "priceType", "paid")).getSql().replaceAll("\\s+", " ");
        String tags = configuration.getMappedStatement(namespace + ".listPublicFeedTagsByIds")
                .getBoundSql(Map.of("ids", List.of(1L, 2L))).getSql().replaceAll("\\s+", " ");

        assertThat(latest).contains("ORDER BY p.publish_time DESC, p.id DESC");
        assertThat(recommended).contains("p.status = 'published' AND p.visible = 'public'", "AND l.id IS NOT NULL", "AND p.id IN");
        assertThat(tags).contains("SELECT p.id, p.tags", "p.status = 'published' AND p.visible = 'public'", "AND p.id IN");
    }

    @Test
    void mapperProvidesExplicitFallbackQueriesWhenCoverUrlIsUnavailable() throws Exception {
        Configuration configuration = new Configuration();
        String resource = "mapper/KnowPostMapper.xml";
        try (var input = KnowPostMapper.class.getClassLoader().getResourceAsStream(resource)) {
            new XMLMapperBuilder(input, configuration, resource, configuration.getSqlFragments()).parse();
        }
        String namespace = KnowPostMapper.class.getName();

        String liveFeedSql = configuration.getMappedStatement(namespace + ".listFeedPublic")
                .getBoundSql(Map.of("limit", 20, "offset", 0, "priceType", "all")).getSql().replaceAll("\\s+", " ");
        String fallbackFeedSql = configuration.getMappedStatement(namespace + ".listFeedPublicWithoutCover")
                .getBoundSql(Map.of("limit", 20, "offset", 0, "priceType", "all")).getSql().replaceAll("\\s+", " ");
        String liveDetailSql = configuration.getMappedStatement(namespace + ".findDetailById")
                .getBoundSql(1L).getSql().replaceAll("\\s+", " ");
        String fallbackDetailSql = configuration.getMappedStatement(namespace + ".findDetailByIdWithoutCover")
                .getBoundSql(1L).getSql().replaceAll("\\s+", " ");
        String fallbackMineSql = configuration.getMappedStatement(namespace + ".listMyPublishedWithoutCover")
                .getBoundSql(Map.of("creatorId", 1L, "limit", 20, "offset", 0)).getSql().replaceAll("\\s+", " ");

        assertThat(liveFeedSql).contains("p.cover_url AS coverUrl");
        assertThat(fallbackFeedSql).contains("NULL AS coverUrl").doesNotContain("p.cover_url");
        assertThat(liveDetailSql).contains("p.cover_url AS coverUrl");
        assertThat(fallbackDetailSql).contains("NULL AS coverUrl").doesNotContain("p.cover_url");
        assertThat(fallbackMineSql).contains("NULL AS coverUrl").doesNotContain("p.cover_url");
    }

    private Map<String, String> useRedisValues() {
        Map<String, String> cache = new HashMap<>();
        when(valueOperations.get(anyString())).thenAnswer(invocation -> cache.get(invocation.getArgument(0)));
        doAnswer(invocation -> {
            cache.put(invocation.getArgument(0), invocation.getArgument(1));
            return null;
        }).when(valueOperations).set(anyString(), anyString(), any(Duration.class));
        return cache;
    }

    private void stubItemCacheWrites(Map<String, String> cache) {
        doAnswer(invocation -> {
            List<String> keys = invocation.getArgument(1);
            String json = invocation.getArgument(3);
            long ttl = Long.parseLong(invocation.getArgument(4));
            assertThat(ttl).isBetween(60L, 90L);
            cache.put(keys.getLast(), json);
            return 1L;
        }).when(redis).execute(any(RedisScript.class), anyList(), anyString(), anyString(), anyString());
    }

    private KnowPostFeedRow row(long id) {
        KnowPostFeedRow row = new KnowPostFeedRow();
        row.setId(id);
        return row;
    }

}
