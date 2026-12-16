package com.tongji.knowpost.service.impl;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.tongji.cache.config.CacheProperties;
import com.tongji.cache.hotkey.HotKeyDetector;
import com.tongji.counter.service.CounterReadService;
import com.tongji.knowpost.mapper.KnowPostMapper;
import com.tongji.knowpost.pojo.dto.KnowPostFeedRow;
import com.tongji.knowpost.pojo.response.FeedPageResponse;
import com.tongji.market.MarketRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.redis.core.ListOperations;
import org.springframework.data.redis.core.SetOperations;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.verify;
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
    private ListOperations<String, String> listOperations;
    @Mock
    private SetOperations<String, String> setOperations;
    @Mock
    private CounterReadService counterReadService;
    @Mock
    private MarketRepository marketRepository;

    private Cache<String, FeedPageResponse> feedPublicCache;
    private Cache<String, FeedPageResponse> feedMineCache;
    private KnowPostFeedServiceImpl service;

    @BeforeEach
    void setUp() {
        feedPublicCache = Caffeine.newBuilder().build();
        feedMineCache = Caffeine.newBuilder().build();

        lenient().when(redis.opsForValue()).thenReturn(valueOperations);
        lenient().when(redis.opsForList()).thenReturn(listOperations);
        lenient().when(redis.opsForSet()).thenReturn(setOperations);
        lenient().when(redis.getExpire(anyString())).thenReturn(60L);
        lenient().when(counterReadService.getCounts(anyString(), anyString(), any()))
                .thenReturn(Map.of("like", 3L, "fav", 1L));

        HotKeyDetector hotKeyDetector = new HotKeyDetector(new CacheProperties());
        service = new KnowPostFeedServiceImpl(
                mapper,
                redis,
                new ObjectMapper(),
                counterReadService,
                marketRepository,
                feedPublicCache,
                feedMineCache,
                hotKeyDetector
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
}
