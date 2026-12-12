package com.tongji.botpost.service.impl;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.botpost.mapper.BotPostMapper;
import com.tongji.botpost.pojo.dto.BotPostChannelRow;
import com.tongji.botpost.pojo.dto.BotPostFeedRow;
import com.tongji.botpost.pojo.response.BotPostChannelResponse;
import com.tongji.botpost.pojo.response.BotPostChannelsResponse;
import com.tongji.botpost.pojo.response.BotPostItemResponse;
import com.tongji.botpost.pojo.response.BotPostPageResponse;
import com.tongji.botpost.service.BotPostFeedService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.concurrent.ThreadLocalRandom;

/**
 * 资讯 Feed 实现。
 * <p>
 * 独立于用户知文的三级缓存体系：资讯由采集器批量产生、无用户互动计数，
 * 先用最简单的 Redis 页面缓存（30s + 抖动）兜住流量，后续有需要再升级。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class BotPostFeedServiceImpl implements BotPostFeedService {

    private static final int CACHE_LAYOUT_VER = 1;
    private static final int MAX_CHANNEL_LEN = 128;

    private final BotPostMapper mapper;
    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;

    @Override
    public BotPostPageResponse getFeed(int page, int size, String channel) {
        int safeSize = Math.min(Math.max(size, 1), 50);
        int safePage = Math.max(page, 1);
        String normalizedChannel = normalizeChannel(channel);
        String channelScope = normalizedChannel == null
                ? "all"
                : "ch:" + Base64.getUrlEncoder().withoutPadding()
                .encodeToString(normalizedChannel.getBytes(StandardCharsets.UTF_8));
        String pageKey = "botfeed:public:" + safeSize + ":" + safePage + ":" + channelScope + ":v" + CACHE_LAYOUT_VER;

        // Redis 页面缓存
        try {
            String cached = redis.opsForValue().get(pageKey);
            if (cached != null) {
                BotPostPageResponse resp = objectMapper.readValue(cached, BotPostPageResponse.class);
                if (resp.items() != null) {
                    log.info("botfeed source=cache pageKey={}", pageKey);
                    return resp;
                }
            }
        } catch (Exception e) {
            log.warn("botfeed cache read failed pageKey={}", pageKey, e);
        }

        // 回源：读取 size+1 以判断下一页
        int offset = (safePage - 1) * safeSize;
        List<BotPostFeedRow> rows = mapper.listPublishedFeed(safeSize + 1, offset, normalizedChannel);
        boolean hasMore = rows.size() > safeSize;
        if (hasMore) {
            rows = rows.subList(0, safeSize);
        }

        List<BotPostItemResponse> items = new ArrayList<>(rows.size());
        for (BotPostFeedRow r : rows) {
            items.add(new BotPostItemResponse(
                    String.valueOf(r.getId()),
                    r.getChannel(),
                    r.getTitle(),
                    r.getDescription(),
                    r.getSourceUrl(),
                    r.getPublishedAt()
            ));
        }

        BotPostPageResponse resp = new BotPostPageResponse(items, safePage, safeSize, hasMore);
        try {
            int baseTtl = 30;
            int jitter = ThreadLocalRandom.current().nextInt(10);
            redis.opsForValue().set(pageKey, objectMapper.writeValueAsString(resp),
                    Duration.ofSeconds(baseTtl + jitter));
        } catch (Exception ignored) {
        }
        log.info("botfeed source=db pageKey={} hasMore={}", pageKey, hasMore);
        return resp;
    }

    @Override
    public BotPostChannelsResponse getChannels() {
        String cacheKey = "botfeed:public:channels:v" + CACHE_LAYOUT_VER;
        try {
            String cached = redis.opsForValue().get(cacheKey);
            if (cached != null) {
                BotPostChannelsResponse resp = objectMapper.readValue(cached, BotPostChannelsResponse.class);
                if (resp.channels() != null) {
                    return resp;
                }
            }
        } catch (Exception e) {
            log.warn("botfeed channels cache read failed", e);
        }

        List<BotPostChannelRow> rows = mapper.listPublishedChannels();
        List<BotPostChannelResponse> channels = new ArrayList<>(rows.size());
        for (BotPostChannelRow row : rows) {
            channels.add(new BotPostChannelResponse(row.getChannel(), row.getCount()));
        }

        BotPostChannelsResponse resp = new BotPostChannelsResponse(channels);
        try {
            int baseTtl = 60;
            int jitter = ThreadLocalRandom.current().nextInt(10);
            redis.opsForValue().set(cacheKey, objectMapper.writeValueAsString(resp),
                    Duration.ofSeconds(baseTtl + jitter));
        } catch (Exception ignored) {
        }
        return resp;
    }

    private String normalizeChannel(String raw) {
        if (raw == null) {
            return null;
        }
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        return trimmed.length() > MAX_CHANNEL_LEN ? trimmed.substring(0, MAX_CHANNEL_LEN) : trimmed;
    }
}
