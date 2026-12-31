package com.tongji.knowpost.service.impl;

import com.tongji.knowpost.config.KnowPostSchemaConfig;
import com.tongji.knowpost.service.KnowPostFeedService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.knowpost.pojo.response.FeedItemResponse;
import com.tongji.knowpost.pojo.response.FeedPageResponse;
import com.tongji.knowpost.mapper.KnowPostMapper;
import com.tongji.knowpost.pojo.dto.KnowPostFeedCandidateDTO;
import com.tongji.knowpost.pojo.dto.KnowPostFeedRow;
import com.tongji.counter.service.CounterReadService;
import com.github.benmanes.caffeine.cache.Cache;
import com.tongji.cache.hotkey.HotKeyDetector;
import com.tongji.market.MarketRepository;
import com.fasterxml.jackson.core.type.TypeReference;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.stereotype.Service;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import java.util.concurrent.ConcurrentHashMap;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.Objects;
import java.util.concurrent.ThreadLocalRandom;
import java.util.function.Function;
import java.util.stream.Collectors;

import static com.tongji.knowpost.constant.KnowPostFeedConstant.PUBLIC_FRAGMENT_SUFFIX;
import static com.tongji.knowpost.constant.KnowPostFeedConstant.ITEM_GENERATION_KEY;
import static com.tongji.knowpost.constant.KnowPostFeedConstant.ITEM_KEY_PREFIX;

@Service
public class KnowPostFeedServiceImpl implements KnowPostFeedService {

    private final KnowPostMapper mapper;
    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;
    private final CounterReadService counterReadService;
    private final MarketRepository marketRepository;
    private final Cache<String, FeedPageResponse> feedPublicCache;
    private final Cache<String, FeedPageResponse> feedMineCache;
    private final HotKeyDetector hotKey;
    private final KnowPostSchemaConfig schemaConfig;
    private static final Logger log = LoggerFactory.getLogger(KnowPostFeedServiceImpl.class);
    private static final int LAYOUT_VER = 2;
    private static final int PUBLIC_LAYOUT_VER = 3;
    private static final List<String> FEED_METRICS = List.of("like", "fav");
    private static final RedisScript<Long> WRITE_ITEM = RedisScript.of("""
            if (redis.call('GET', KEYS[1]) or '0') ~= ARGV[1] then return 0 end
            redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[3])
            return 1
            """, Long.class);
    private final ConcurrentHashMap<String, Object> singleFlight = new ConcurrentHashMap<>();

    @Autowired
    public KnowPostFeedServiceImpl(
            KnowPostMapper mapper,
            StringRedisTemplate redis,
            ObjectMapper objectMapper,
            CounterReadService counterReadService,
            MarketRepository marketRepository,
            @Qualifier("feedPublicCache") Cache<String, FeedPageResponse> feedPublicCache,
            @Qualifier("feedMineCache") Cache<String, FeedPageResponse> feedMineCache,
            HotKeyDetector hotKey,
            ObjectProvider<KnowPostSchemaConfig> schemaConfigProvider
    ) {
        this.mapper = mapper;
        this.redis = redis;
        this.objectMapper = objectMapper;
        this.counterReadService = counterReadService;
        this.marketRepository = marketRepository;
        this.feedPublicCache = feedPublicCache;
        this.feedMineCache = feedMineCache;
        this.hotKey = hotKey;
        this.schemaConfig = schemaConfigProvider != null ? schemaConfigProvider.getIfAvailable() : null;
    }

    private record PublicFeedFragmentDTO(List<String> ids, boolean hasMore) {}

    private String normalizePriceType(String priceType) {
        if ("free".equalsIgnoreCase(priceType)) {
            return "free";
        }
        if ("paid".equalsIgnoreCase(priceType)) {
            return "paid";
        }
        return "all";
    }

    /**
     * 生成公共 Feed 页面的缓存 Key（包含筛选类型、分页与布局版本）。
     * @param priceType 筛选类型（all/free/paid）
     * @param page 页码（1 起）
     * @param size 每页大小
     * @return Redis/Page 缓存的 Key
     */
    private String cacheKey(String priceType, int page, int size) {
        return "feed:public:" + priceType + ":" + size + ":" + page + ":v" + PUBLIC_LAYOUT_VER;
    }

    /**
     * 获取公开的首页 Feed（按发布时间倒序，不受置顶影响）。
     * 采用三级缓存：本地 Caffeine、Redis 页面缓存、Redis 片段缓存（ids/item/count）。
     * @param page 页码（≥1）
     * @param size 每页数量（1~50）
     * @param priceType 价格筛选（all/free/paid）
     * @param currentUserIdNullable 当前用户 ID（为空表示匿名）
     * @return 带分页信息的 Feed 列表（liked/faved/hasEntitlement 为用户维度）
     */
    public FeedPageResponse getPublicFeed(int page, int size, String priceType, Long currentUserIdNullable) {
        int safeSize = Math.min(Math.max(size, 1), 50);
        int safePage = Math.max(page, 1);
        String normalizedPriceType = normalizePriceType(priceType);
        String localPageKey = cacheKey(normalizedPriceType, safePage, safeSize);
        String idsKey = localPageKey + PUBLIC_FRAGMENT_SUFFIX;

        // L1: 先从本地缓存拿数据，高并发时抗 80% 流量
        FeedPageResponse local = feedPublicCache.getIfPresent(localPageKey);

        if (local != null && local.items() != null) {
            recordPageHotKeys(local);
            // 对返回列表中的每个条目进行热度统计
            log.info("feed.public source=local localPageKey={} page={} size={}", localPageKey, safePage, safeSize);
            List<FeedItemResponse> enrichedLocal = enrich(local.items(), currentUserIdNullable);

            return new FeedPageResponse(enrichedLocal, local.page(), local.size(), local.hasMore());
        }

        // L2: Redis page cache.
        FeedPageResponse fromPageCache = readPageCache(localPageKey);
        if (fromPageCache != null) {
            feedPublicCache.put(localPageKey, fromPageCache);
            recordPageHotKeys(fromPageCache);
            log.info("feed.public source=page localPageKey={} page={} size={}", localPageKey, safePage, safeSize);
            List<FeedItemResponse> enriched = enrich(fromPageCache.items(), currentUserIdNullable);
            return new FeedPageResponse(enriched, fromPageCache.page(), fromPageCache.size(), fromPageCache.hasMore());
        }

        // L3: Redis fragment cache, then enrich per user before returning.
        FeedPageResponse fromCache = assembleFromCache(idsKey, safePage, safeSize);
        if (fromCache != null) {
            // L3 hit: backfill L2 and L1 with the shared base page.
            writePageCache(localPageKey, fromCache);
            feedPublicCache.put(localPageKey, fromCache);
            // 对返回列表中的每个条目进行热度统计
            if (fromCache.items() != null) {
                for (FeedItemResponse item : fromCache.items()) {
                    recordItemHotKey(item.id());
                }
            }
            log.info("feed.public source=fragment localPageKey={} page={} size={}", localPageKey, safePage, safeSize);
            List<FeedItemResponse> enriched = enrich(fromCache.items(), currentUserIdNullable);
            return new FeedPageResponse(enriched, fromCache.page(), fromCache.size(), fromCache.hasMore());
        }

        // 当上述两级缓存都没有数据，说明需要回源查数据库
        // 为了防止高并发下（例如 1000 个请求同时访问同一页）
        // 所有请求同时打到数据库（造成 缓存击穿 ），这里使用了锁
        // 单航班机制：以 idsKey 作为“航班号”
        // 并发下同一页只允许一个请求回源数据库，其余在锁内优先重查缓存，避免击穿惊群
        Object lock = singleFlight.computeIfAbsent(idsKey, k -> new Object());
        synchronized (lock) {
            // 重查 L2 缓存，避免重复回源
            FeedPageResponse pageAgain = readPageCache(localPageKey);
            if (pageAgain != null) {
                feedPublicCache.put(localPageKey, pageAgain);
                if (pageAgain.items() != null) {
                    for (FeedItemResponse item : pageAgain.items()) {
                        recordItemHotKey(item.id());
                    }
                }
                log.info("feed.public source=page(after-flight) localPageKey={} page={} size={}", localPageKey, safePage, safeSize);
                singleFlight.remove(idsKey);
                List<FeedItemResponse> enriched = enrich(pageAgain.items(), currentUserIdNullable);
                return new FeedPageResponse(enriched, pageAgain.page(), pageAgain.size(), pageAgain.hasMore());
            }

            // Recheck L3 after the single-flight lock.
            FeedPageResponse again = assembleFromCache(idsKey, safePage, safeSize);
            if (again != null) {
                writePageCache(localPageKey, again);
                feedPublicCache.put(localPageKey, again);
                // 对返回列表中的每个条目进行热度统计
                if (again.items() != null) {
                    for (FeedItemResponse item : again.items()) {
                        recordItemHotKey(item.id());
                    }
                }
                log.info("feed.public source=fragment(after-flight) localPageKey={} page={} size={}", localPageKey, safePage, safeSize);
                singleFlight.remove(idsKey);
                List<FeedItemResponse> enriched = enrich(again.items(), currentUserIdNullable);
                return new FeedPageResponse(enriched, again.page(), again.size(), again.hasMore());
            }

            // 数据库回源：读取 size+1 以判断是否有下一页，后裁剪为当前页
            int offset = (safePage - 1) * safeSize;
            String itemGeneration = getItemGeneration();
            List<KnowPostFeedRow> rows = KnowPostSchemaConfig.isCoverUrlAvailable(schemaConfig)
                    ? mapper.listFeedPublic(safeSize + 1, offset, normalizedPriceType)
                    : mapper.listFeedPublicWithoutCover(safeSize + 1, offset, normalizedPriceType);



            boolean hasMore = rows.size() > safeSize;
            if (hasMore) {
                rows = rows.subList(0, safeSize);
            }

            // 构建基础列表（计数已填充），liked/faved 置为 null 以免污染用户维度缓存
//不写带有用户维度 liked/faved
            List<FeedItemResponse> items = mapRowsToItems(rows, null, false);

            FeedPageResponse respForCache = new FeedPageResponse(items, safePage, safeSize, hasMore);
            // 片段缓存（ids/item/count）TTL 更长并加入随机抖动，降低同一时刻大量过期
            Duration frTtl = getFragmentTtl();

            // 写入片段缓存与本地缓存
            writeCaches(localPageKey, idsKey, safePage, safeSize, items, hasMore, frTtl, itemGeneration);
            feedPublicCache.put(localPageKey, respForCache);

            // 返回时覆盖用户维度状态，不写回缓存
 //写带有用户维度 liked/faved
            List<FeedItemResponse> enriched = enrich(items, currentUserIdNullable);
            log.info("feed.public source=db localPageKey={} page={} size={} hasMore={}", localPageKey, safePage, safeSize, hasMore);
            // 释放单航班锁，允许后续请求正常进入

            singleFlight.remove(idsKey);
            return new FeedPageResponse(enriched, safePage, safeSize, hasMore);
        }
    }

    @Override
    public List<KnowPostFeedCandidateDTO> listPublicFeedCandidates(int limit, String priceType, List<Long> authorIds) {
        return mapper.listPublicFeedCandidates(limit, normalizePriceType(priceType), authorIds).stream()
                .map(this::toCandidate)
                .toList();
    }

    @Override
    public KnowPostFeedCandidateDTO getFeedContext(long postId, long userId) {
        KnowPostFeedRow row = mapper.findFeedContext(postId, userId);
        return row == null ? null : toCandidate(row);
    }

    @Override
    public List<KnowPostFeedCandidateDTO> listPublicFeedCandidatesByAuthor(long authorId, long excludePostId, int limit) {
        return mapper.listPublicFeedCandidatesByAuthor(authorId, excludePostId, limit).stream()
                .map(this::toCandidate).toList();
    }

    @Override
    public List<KnowPostFeedCandidateDTO> listPublicFeedCandidatesByIds(List<Long> ids) {
        if (ids.isEmpty()) return List.of();
        return mapper.listPublicFeedCandidatesByIds(ids).stream().map(this::toCandidate).toList();
    }

    private KnowPostFeedCandidateDTO toCandidate(KnowPostFeedRow row) {
        return new KnowPostFeedCandidateDTO(row.getId(), row.getCreatorId(), row.getPublishTime(),
                parseStringArray(row.getTags()));
    }

    @Override
    public Map<Long, List<String>> getPublicFeedTagsByIds(List<Long> ids) {
        if (ids.isEmpty()) return Map.of();
        return mapper.listPublicFeedTagsByIds(ids).stream()
                .collect(Collectors.toMap(KnowPostFeedRow::getId, row -> parseStringArray(row.getTags())));
    }

    @Override
    public List<FeedItemResponse> listPublicFeedItemsByIds(List<Long> ids, String priceType, long userId) {
        if (ids.isEmpty()) return List.of();
        List<Long> distinctIds = ids.stream().distinct().toList();
        List<String> keys = new ArrayList<>(distinctIds.size() + 1);
        keys.add(ITEM_GENERATION_KEY);
        distinctIds.forEach(id -> keys.add(ITEM_KEY_PREFIX + id));
        List<String> cached = getFragmentValues(keys);
        String generation = cached.size() == keys.size() ? Objects.toString(cached.getFirst(), "0") : null;
        Map<Long, FeedItemResponse> cards = new HashMap<>();
        List<Long> misses = new ArrayList<>();
        for (int i = 0; i < distinctIds.size(); i++) {
            long id = distinctIds.get(i);
            FeedItemResponse card = generation == null ? null : readItem(cached.get(i + 1), Long.toString(id));
            if (card == null) misses.add(id);
            else cards.put(id, card);
        }
        if (!misses.isEmpty()) {
            List<KnowPostFeedRow> rows = KnowPostSchemaConfig.isCoverUrlAvailable(schemaConfig)
                    ? mapper.listPublicFeedByIds(misses, "all")
                    : mapper.listPublicFeedByIdsWithoutCover(misses, "all");
            Duration ttl = getFragmentTtl();
            for (FeedItemResponse card : mapRowsToItems(rows, null, false, id -> Map.of())) {
                cards.put(Long.valueOf(card.id()), card);
                writeItem(card, ttl, generation);
            }
        }
        String filter = normalizePriceType(priceType);
        List<FeedItemResponse> items = ids.stream().map(cards::get).filter(Objects::nonNull)
                .filter(card -> "all".equals(filter) || "paid".equals(filter) == Boolean.TRUE.equals(card.isPaid()))
                .toList();
        if (items.isEmpty()) return List.of();
        List<String> visibleIds = items.stream().map(FeedItemResponse::id).toList();
        Map<String, Map<String, Long>> countById = counterReadService.getCountsBatch("knowpost", visibleIds, FEED_METRICS);
        return enrich(items, userId, countById);
    }

    private Duration getFragmentTtl() {
        return Duration.ofSeconds(60 + ThreadLocalRandom.current().nextInt(31));
    }

    private List<String> getFragmentValues(List<String> keys) {
        try {
            List<String> values = redis.opsForValue().multiGet(keys);
            return values == null ? List.of() : values;
        } catch (Exception e) {
            log.warn("feed item cache read failed", e);
            return List.of();
        }
    }

    private String getItemGeneration() {
        try {
            return Objects.toString(redis.opsForValue().get(ITEM_GENERATION_KEY), "0");
        } catch (Exception e) {
            log.warn("feed item generation unavailable", e);
            return null;
        }
    }

    private FeedItemResponse readItem(String json, String expectedId) {
        if (json == null) return null;
        try {
            FeedItemResponse item = objectMapper.readValue(json, FeedItemResponse.class);
            return item != null && expectedId.equals(item.id()) ? item : null;
        } catch (Exception e) {
            return null;
        }
    }

    private void writeItem(FeedItemResponse card, Duration ttl, String generation) {
        if (generation == null) return;
        FeedItemResponse shared = new FeedItemResponse(card.id(), card.title(), card.description(), card.coverImage(),
                card.tags(), card.authorAvatar(), card.authorNickname(), card.tagJson(), null, null,
                null, null, null, card.isPaid(), card.priceFen(), null);
        try {
            redis.execute(WRITE_ITEM, List.of(ITEM_GENERATION_KEY, ITEM_KEY_PREFIX + card.id()),
                    generation, objectMapper.writeValueAsString(shared), Long.toString(ttl.toSeconds()));
        } catch (Exception e) {
            log.warn("feed item cache write failed id={}", card.id(), e);
        }
    }

    /**
     * 记录单个内容条目的热度，并尝试延长其相关片段缓存的 TTL。
     * @param itemId 内容 ID
     */
    private void recordItemHotKey(String itemId) {
        // 使用内容 ID 作为热点统计 Key，而不是页面 Key
        String hotKeyId = "knowpost:" + itemId;
        hotKey.record(hotKeyId);
        
        int baseTtl = 60;
        int target = hotKey.ttlForPublic(baseTtl, hotKeyId);
        
        // 延长该内容的详情片段缓存
        String itemKey = ITEM_KEY_PREFIX + itemId;
        Long itemTtl = redis.getExpire(itemKey);
        if (itemTtl != null && itemTtl >= 0 && itemTtl < target) {
            redis.expire(itemKey, Duration.ofSeconds(target));
        }
    }

    /**
     * 叠加用户维度状态，将 liked/faved 根据用户计算覆盖到列表上。
     * 不改写底层缓存，避免不同用户状态互相污染。
     * @param base 基础列表（含计数）
     * @param uid 用户 ID（可空）
     * @return 叠加 liked/faved 的列表
     */
    private List<FeedItemResponse> enrich(List<FeedItemResponse> base, Long uid) {
        return enrich(base, uid, null);
    }

    private List<FeedItemResponse> enrich(List<FeedItemResponse> base, Long uid, Map<String, Map<String, Long>> counts) {
        Set<Long> paidPostIds = new HashSet<>();
        if (uid != null) {
            for (FeedItemResponse it : base) {
                if (Boolean.TRUE.equals(it.isPaid())) {
                    try {
                        paidPostIds.add(Long.parseLong(it.id()));
                    } catch (NumberFormatException ignored) {}
                }
            }
        }
        Set<Long> entitledIds = (uid != null && !paidPostIds.isEmpty())
                ? marketRepository.entitledPostIds(paidPostIds, uid)
                : Collections.emptySet();

        List<FeedItemResponse> out = new ArrayList<>(base.size());

        for (FeedItemResponse it : base) {
            boolean liked = uid != null && counterReadService.isLiked("knowpost", it.id(), uid);
            boolean faved = uid != null && counterReadService.isFaved("knowpost", it.id(), uid);
            Boolean hasEntitlement = null;
            if (Boolean.TRUE.equals(it.isPaid())) {
                if (uid == null) {
                    hasEntitlement = false;
                } else {
                    try {
                        hasEntitlement = entitledIds.contains(Long.parseLong(it.id()));
                    } catch (NumberFormatException ignored) {
                        hasEntitlement = false;
                    }
                }
            }
            Map<String, Long> metrics = counts == null ? null : counts.getOrDefault(it.id(), Map.of());
            out.add(new FeedItemResponse(
                    it.id(),
                    it.title(),
                    it.description(),
                    it.coverImage(),
                    it.tags(),
                    it.authorAvatar(),
                    it.authorNickname(),
                    it.tagJson(),
                    metrics == null ? it.likeCount() : metrics.getOrDefault("like", 0L),
                    metrics == null ? it.favoriteCount() : metrics.getOrDefault("fav", 0L),
                    liked,
                    faved,
                    it.isTop(),
                    it.isPaid(),
                    it.priceFen(),
                    hasEntitlement
            ));
        }
        return out;
    }

    private void recordPageHotKeys(FeedPageResponse page) {
        if (page.items() == null) {
            return;
        }
        for (FeedItemResponse item : page.items()) {
            recordItemHotKey(item.id());
        }
    }

    private FeedPageResponse readPageCache(String pageKey) {
        try {
            String pageJson = redis.opsForValue().get(pageKey);
            if (pageJson == null) {
                return null;
            }
            FeedPageResponse page = objectMapper.readValue(pageJson, FeedPageResponse.class);
            return page.items() == null ? null : page;
        } catch (Exception e) {
            log.warn("feed.public L2 page cache read failed pageKey={}", pageKey, e);
            return null;
        }
    }

    private void writePageCache(String pageKey, FeedPageResponse page) {
        try {
            String pageJson = objectMapper.writeValueAsString(page);
            redis.opsForValue().set(pageKey, pageJson, Duration.ofSeconds(20 + ThreadLocalRandom.current().nextInt(11)));
        } catch (Exception ignored) {}
    }

    /**
     * 从 Redis 片段缓存组装页面：
     * - idsKey：列表 ID 顺序及是否还有下一页
     * - itemKey：每个条目基础信息
     * - countKey：点赞/收藏计数
     * 若缺片段则回源修补并写回软缓存。
     * @param idsKey Redis 列表 Key
     * @param page 页码
     * @param size 每页大小
     * @return 组装完成的页面；不存在时返回 null
     */
    private FeedPageResponse assembleFromCache(String idsKey, int page, int size) {
        PublicFeedFragmentDTO fragment;
        try {
            String cached = redis.opsForValue().get(idsKey);
            if (cached == null) return null;
            fragment = objectMapper.readValue(cached, PublicFeedFragmentDTO.class);
        } catch (Exception e) {
            return null;
        }
        List<String> idList = fragment.ids();

        List<String> itemKeys = idList.stream().map(id -> ITEM_KEY_PREFIX + id).toList();
        List<String> itemJsons = getFragmentValues(itemKeys);

        List<FeedItemResponse> items = new ArrayList<>(idList.size());

        for (int i = 0; i < idList.size(); i++) {
            FeedItemResponse item = i < itemJsons.size() ? readItem(itemJsons.get(i), idList.get(i)) : null;
            if (item == null) return null;
            items.add(item);
        }

        //enrichment
        List<FeedItemResponse> baseItems = new ArrayList<>(idList.size());
        for (int i = 0; i < idList.size(); i++) {
            FeedItemResponse base = items.get(i);
            if (base == null) {
                continue;
            }

            Map<String, Long> counts = counterReadService.getCounts("knowpost", String.valueOf(base.id()), List.of("like", "fav"));
            Long likeCount = counts.getOrDefault("like", 0L);
            Long favoriteCount = counts.getOrDefault("fav", 0L);

            // Shared caches never store user-specific liked/faved/hasEntitlement flags.
            baseItems.add(new FeedItemResponse(
                    base.id(),
                    base.title(),
                    base.description(),
                    base.coverImage(),
                    base.tags(),
                    base.authorAvatar(),
                    base.authorNickname(),
                    base.tagJson(),
                    likeCount,
                    favoriteCount,
                    null,
                    null,
                    base.isTop(),
                    base.isPaid(),
                    base.priceFen(),
                    null)
            );
        }
        return new FeedPageResponse(baseItems, page, size, fragment.hasMore());
    }

    /**
     * 写入条目片段、顺序及翻页标记，并填充整页缓存。
     * @param pageKey 页面缓存 Key (用于反向索引引用)
     * @param idsKey ID 列表 Key
     * @param page 页码
     * @param size 每页大小
     * @param items 条目列表（计数已填充，liked/faved 为空）
     * @param hasMore 是否还有更多
     * @param frTtl 片段缓存 TTL
     */
    private void writeCaches(String pageKey, String idsKey, int page, int size,
                             List<FeedItemResponse> items, boolean hasMore, Duration frTtl, String itemGeneration) {
        // 页面键集合索引，用于按页面维度批量失效与清理（即使没有 Redis 整页缓存，依然保留反向索引用于本地缓存通知或其他用途）
        redis.opsForSet().add("feed:public:pages", pageKey);

        for (FeedItemResponse it : items) {
            // 反向索引：按小时为每个内容建立“页面引用关系”，支持内容更新时快速定位受影响页面
            long hourSlot = System.currentTimeMillis() / 3600000L;
            String idxKey = "feed:public:index:" + it.id() + ":" + hourSlot;
            redis.opsForSet().add(idxKey, pageKey);
            redis.expire(idxKey, frTtl);

            writeItem(it, frTtl, itemGeneration);
        }

        if (!items.isEmpty()) {
            try {
                List<String> ids = items.stream().map(FeedItemResponse::id).toList();
                String fragment = objectMapper.writeValueAsString(new PublicFeedFragmentDTO(ids, hasMore));
                redis.opsForValue().set(idsKey, fragment, frTtl);
            } catch (Exception e) {
                log.warn("feed.public fragment cache write failed idsKey={}", idsKey, e);
            }
        }
        writePageCache(pageKey, new FeedPageResponse(items, page, size, hasMore));
    }

    /**
     * 生成“我的发布”列表的缓存 Key（用户维度）。
     * @param userId 用户 ID
     * @param page 页码
     * @param size 每页大小
     * @return Redis 页面缓存 Key
     */
    private String myCacheKey(long userId, int page, int size) {
        return "feed:mine:" + userId + ":" + size + ":" + page + ":v" + LAYOUT_VER;
    }

    /**
     * 获取当前用户自己发布的知文列表（按发布时间倒序）。
     * 缓存策略：本地 Caffeine + Redis 页面缓存（TTL 更短）。
     * 返回的每条目包含 isTop 字段以表示是否置顶。
     * @param userId 当前用户 ID
     * @param page 页码（≥1）
     * @param size 每页数量（1~50）
     * @return 带分页信息的个人发布列表
     */
    public FeedPageResponse getMyPublished(long userId, int page, int size) {
        int safeSize = Math.min(Math.max(size, 1), 50);
        int safePage = Math.max(page, 1);
        String key = myCacheKey(userId, safePage, safeSize);

        FeedPageResponse local = feedMineCache.getIfPresent(key);
        if (local != null) {
            hotKey.record(key);
            maybeExtendTtlMine(key);
            log.info("feed.mine source=local key={} page={} size={} user={}", key, safePage, safeSize, userId);
            return local;
        }

        String cached = redis.opsForValue().get(key);
        if (cached != null) {
            try {
                FeedPageResponse cachedResp = objectMapper.readValue(cached, FeedPageResponse.class);
                boolean hasCounts = cachedResp.items() != null && cachedResp.items().stream()
                        .allMatch(it -> it.likeCount() != null && it.favoriteCount() != null);
                if (hasCounts) {
                    // 覆盖 liked/faved，确保老缓存也能返回用户维度状态
                    feedMineCache.put(key, cachedResp);
                    hotKey.record(key);
                    maybeExtendTtlMine(key);
                    log.info("feed.mine source=page key={} page={} size={} user={}", key, safePage, safeSize, userId);
                List<FeedItemResponse> enriched = enrich(cachedResp.items(), userId);
                return new FeedPageResponse(enriched, cachedResp.page(), cachedResp.size(), cachedResp.hasMore());
            }
            } catch (Exception ignored) {}
        }

        int offset = (safePage - 1) * safeSize;
        List<KnowPostFeedRow> rows = KnowPostSchemaConfig.isCoverUrlAvailable(schemaConfig)
                ? mapper.listMyPublished(userId, safeSize + 1, offset)
                : mapper.listMyPublishedWithoutCover(userId, safeSize + 1, offset);
        boolean hasMore = rows.size() > safeSize;
        if (hasMore) rows = rows.subList(0, safeSize);

        List<FeedItemResponse> items = mapRowsToItems(rows, userId, true);

        FeedPageResponse resp = new FeedPageResponse(items, safePage, safeSize, hasMore);
        try {
            String json = objectMapper.writeValueAsString(resp);
            int baseTtl = 30; // 用户维度列表缓存更短
            int jitter = ThreadLocalRandom.current().nextInt(20);
            redis.opsForValue().set(key, json, Duration.ofSeconds(baseTtl + jitter));
            feedMineCache.put(key, resp);
            hotKey.record(key);
        } catch (Exception ignored) {}
        log.info("feed.mine source=db key={} page={} size={} user={} hasMore={}", key, safePage, safeSize, userId, hasMore);
        return resp;
    }

    /**
     * 解析 JSON 数组字符串为 List<String>。
     * @param json JSON 数组字符串
     * @return 字符串列表；解析失败或空字符串返回空列表
     */
    private List<String> parseStringArray(String json) {
        if (json == null || json.isBlank()) return Collections.emptyList();
        try {
            List<String> values = objectMapper.readValue(json, new TypeReference<>() {});
            return values == null ? List.of() : values;
        } catch (Exception e) {
            return Collections.emptyList();
        }
    }

    /**
     * 将数据库行映射为响应条目。
     * 计数通过计数服务填充；liked/faved 按需计算；isTop 仅在个人列表返回。
     * @param rows 查询结果行
     * @param userIdNullable 当前用户 ID（可空）
     * @param includeIsTop 是否在响应中包含 isTop
     * @return 条目列表
     */
    private List<FeedItemResponse> mapRowsToItems(List<KnowPostFeedRow> rows, Long userIdNullable, boolean includeIsTop) {
        return mapRowsToItems(rows, userIdNullable, includeIsTop,
                id -> counterReadService.getCounts("knowpost", id, FEED_METRICS));
    }

    private List<FeedItemResponse> mapRowsToItems(List<KnowPostFeedRow> rows, Long userIdNullable,
                                                 boolean includeIsTop, Function<String, Map<String, Long>> getCounts) {
        Set<Long> paidPostIds = new HashSet<>();
        if (userIdNullable != null) {
            for (KnowPostFeedRow r : rows) {
                if (Boolean.TRUE.equals(r.getIsPaid()) && r.getId() != null) {
                    paidPostIds.add(r.getId());
                }
            }
        }
        Set<Long> entitledIds = (userIdNullable != null && !paidPostIds.isEmpty())
                ? marketRepository.entitledPostIds(paidPostIds, userIdNullable)
                : Collections.emptySet();

        List<FeedItemResponse> items = new ArrayList<>(rows.size());

        for (KnowPostFeedRow r : rows) {
            List<String> tags = parseStringArray(r.getTags());
            List<String> imgs = parseStringArray(r.getImgUrls());
            String cover = (r.getCoverUrl() != null && !r.getCoverUrl().isBlank())
                    ? r.getCoverUrl().trim()
                    : (imgs.isEmpty() ? null : imgs.getFirst());

            Map<String, Long> counts = getCounts.apply(r.getId().toString());
            Long likeCount = counts.getOrDefault("like", 0L);
            Long favoriteCount = counts.getOrDefault("fav", 0L);

            Boolean liked = userIdNullable != null && counterReadService.isLiked("knowpost", String.valueOf(r.getId()), userIdNullable);
            Boolean faved = userIdNullable != null && counterReadService.isFaved("knowpost", String.valueOf(r.getId()), userIdNullable);
            Boolean isTop = includeIsTop ? r.getIsTop() : null;
            Boolean isPaid = Boolean.TRUE.equals(r.getIsPaid());
            Long priceFen = isPaid ? r.getPriceFen() : null;
            Boolean hasEntitlement = isPaid && userIdNullable != null ? entitledIds.contains(r.getId()) : null;

            items.add(new FeedItemResponse(
                    String.valueOf(r.getId()),
                    r.getTitle(),
                    r.getDescription(),
                    cover,
                    tags,
                    r.getAuthorAvatar(),
                    r.getAuthorNickname(),
                    r.getAuthorTagJson(),
                    likeCount,
                    favoriteCount,
                    liked,
                    faved,
                    isTop,
                    isPaid,
                    priceFen,
                    hasEntitlement
            ));
        }
        return items;
    }



    /**
     * 根据热点级别动态延长“我的发布”页面缓存 TTL。
     * @param key 页面缓存 Key
     */
    private void maybeExtendTtlMine (String key) {
        int baseTtl = 30;
        int target = hotKey.ttlForMine(baseTtl, key);
        Long currentTtl = redis.getExpire(key);
        if (currentTtl < target) {
            redis.expire(key, Duration.ofSeconds(target));
        }
    }
}
