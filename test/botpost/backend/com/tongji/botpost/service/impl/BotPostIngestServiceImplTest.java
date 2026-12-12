package com.tongji.botpost.service.impl;

import com.tongji.botpost.api.dto.BotPostIngestItem;
import com.tongji.botpost.api.dto.BotPostIngestRequest;
import com.tongji.botpost.api.dto.BotPostIngestResponse;
import com.tongji.botpost.mapper.BotPostMapper;
import com.tongji.botpost.model.BotPost;
import com.tongji.common.id.IdService;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.redis.core.Cursor;
import org.springframework.data.redis.core.ScanOptions;
import org.springframework.data.redis.core.StringRedisTemplate;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 资讯入库：去重计数、字段归一、缓存失效。
 */
@Tag("unit")
class BotPostIngestServiceImplTest {

    private final BotPostMapper mapper = mock(BotPostMapper.class);
    private final IdService idService = mock(IdService.class);
    private final StringRedisTemplate redis = mock(StringRedisTemplate.class);

    private BotPostIngestServiceImpl service() {
        return new BotPostIngestServiceImpl(mapper, idService, redis);
    }

    private BotPostIngestItem item(String channel, String messageId, String title) {
        return new BotPostIngestItem(channel, messageId, title, "摘要", "正文",
                "https://t.me/" + channel + "/" + messageId, Instant.parse("2025-12-12T08:30:00Z"));
    }

    @SuppressWarnings("unchecked")
    private void stubEmptyCacheScan() {
        Cursor<String> cursor = mock(Cursor.class);
        when(cursor.hasNext()).thenReturn(false);
        when(redis.scan(any(ScanOptions.class))).thenReturn(cursor);
    }

    @Test
    void countsInsertedAndDuplicateSkipped() {
        when(idService.nextId()).thenReturn(1L, 2L, 3L);
        // 第一条新增，后两条被唯一键忽略
        when(mapper.insertIgnore(any(BotPost.class))).thenReturn(1, 0, 0);
        stubEmptyCacheScan();

        BotPostIngestResponse resp = service().ingest(new BotPostIngestRequest(List.of(
                item("TestFlightCN", "101", "标题一"),
                item("TestFlightCN", "102", "标题二"),
                item("sspai", "202", "标题三"))));

        assertThat(resp.received()).isEqualTo(3);
        assertThat(resp.inserted()).isEqualTo(1);
        assertThat(resp.skipped()).isEqualTo(2);
        verify(mapper, times(3)).insertIgnore(any(BotPost.class));
    }

    @Test
    void normalizesOverlongFieldsAndFillsPublishedAt() {
        when(idService.nextId()).thenReturn(9L);
        when(mapper.insertIgnore(any(BotPost.class))).thenReturn(1);
        stubEmptyCacheScan();

        String longTitle = "标".repeat(400);
        BotPostIngestItem noTime = new BotPostIngestItem(
                "  TestFlightCN  ", "  101  ", longTitle, null, null, null, null);

        service().ingest(new BotPostIngestRequest(List.of(noTime)));

        ArgumentCaptor<BotPost> captor = ArgumentCaptor.forClass(BotPost.class);
        verify(mapper).insertIgnore(captor.capture());
        BotPost saved = captor.getValue();

        assertThat(saved.getChannel()).isEqualTo("TestFlightCN");
        assertThat(saved.getMessageId()).isEqualTo("101");
        assertThat(saved.getTitle()).hasSize(300);
        assertThat(saved.getStatus()).isEqualTo("published");
        assertThat(saved.getPublishedAt()).isNotNull();
    }

    @Test
    void emptyBatchDoesNotTouchDatabase() {
        BotPostIngestResponse resp = service().ingest(new BotPostIngestRequest(List.of()));

        assertThat(resp.received()).isZero();
        assertThat(resp.inserted()).isZero();
        verify(mapper, times(0)).insertIgnore(any(BotPost.class));
    }
}
