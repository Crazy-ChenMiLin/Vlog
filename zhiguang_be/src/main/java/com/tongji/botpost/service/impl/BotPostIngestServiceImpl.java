package com.tongji.botpost.service.impl;

import com.tongji.botpost.api.dto.BotPostIngestItem;
import com.tongji.botpost.api.dto.BotPostIngestRequest;
import com.tongji.botpost.api.dto.BotPostIngestResponse;
import com.tongji.botpost.mapper.BotPostMapper;
import com.tongji.botpost.model.BotPost;
import com.tongji.botpost.service.BotPostIngestService;
import com.tongji.common.id.IdService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.Cursor;
import org.springframework.data.redis.core.ScanOptions;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * 资讯入库实现。
 * <p>
 * 采集器（news_collect/tg_sync.py）抓取频道消息后批量提交，这里负责字段归一、
 * 雪花 ID 生成、去重插入与 Feed 缓存失效。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class BotPostIngestServiceImpl implements BotPostIngestService {

    /** 与表结构保持一致的上限，避免采集侧超长导致整批失败。 */
    private static final int MAX_CHANNEL_LEN = 128;
    private static final int MAX_MESSAGE_ID_LEN = 64;
    private static final int MAX_TITLE_LEN = 300;
    private static final int MAX_DESCRIPTION_LEN = 1000;
    private static final int MAX_SOURCE_URL_LEN = 1024;
    private static final int MAX_CONTENT_LEN = 60000;

    private static final String FEED_CACHE_PATTERN = "botfeed:public:*";
    private static final String STATUS_PUBLISHED = "published";

    private final BotPostMapper mapper;
    private final IdService idService;
    private final StringRedisTemplate redis;

    @Override
    public BotPostIngestResponse ingest(BotPostIngestRequest request) {
        List<BotPostIngestItem> items = request.items();
        Instant now = Instant.now();
        int inserted = 0;

        for (BotPostIngestItem item : items) {
            BotPost post = toModel(item, now);
            if (mapper.insertIgnore(post) > 0) {
                inserted++;
            }
        }

        int skipped = items.size() - inserted;
        if (inserted > 0) {
            evictFeedCache();
        }
        log.info("botpost ingest received={} inserted={} skipped={}", items.size(), inserted, skipped);
        return new BotPostIngestResponse(items.size(), inserted, skipped);
    }

    private BotPost toModel(BotPostIngestItem item, Instant now) {
        return BotPost.builder()
                .id(idService.nextId())
                .channel(truncate(item.channel().trim(), MAX_CHANNEL_LEN))
                .messageId(truncate(item.messageId().trim(), MAX_MESSAGE_ID_LEN))
                .title(truncate(item.title().trim(), MAX_TITLE_LEN))
                .description(blankToNull(truncate(item.description(), MAX_DESCRIPTION_LEN)))
                .content(blankToNull(truncate(item.content(), MAX_CONTENT_LEN)))
                .sourceUrl(blankToNull(truncate(item.sourceUrl(), MAX_SOURCE_URL_LEN)))
                .publishedAt(item.publishedAt() == null ? now : item.publishedAt())
                .status(STATUS_PUBLISHED)
                .createTime(now)
                .updateTime(now)
                .build();
    }

    /**
     * 采集入库后让 Feed 页面缓存尽快失效，避免最长 40s 才看到新资讯。
     * 用 SCAN 而非 KEYS，避免阻塞 Redis。
     */
    private void evictFeedCache() {
        List<String> keys = new ArrayList<>();
        ScanOptions options = ScanOptions.scanOptions().match(FEED_CACHE_PATTERN).count(200).build();
        try (Cursor<String> cursor = redis.scan(options)) {
            while (cursor.hasNext()) {
                keys.add(cursor.next());
            }
            if (!keys.isEmpty()) {
                redis.delete(keys);
            }
        } catch (Exception e) {
            log.warn("botpost feed cache evict failed", e);
        }
    }

    private static String truncate(String value, int max) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.length() > max ? trimmed.substring(0, max) : trimmed;
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value;
    }
}
