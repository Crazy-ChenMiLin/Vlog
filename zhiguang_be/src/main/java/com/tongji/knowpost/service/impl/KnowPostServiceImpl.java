package com.tongji.knowpost.service.impl;

import com.fasterxml.jackson.core.type.TypeReference;
import com.tongji.counter.service.UserCounterService;
import com.tongji.knowpost.service.KnowPostService;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.common.exception.BusinessException;
import com.tongji.common.exception.ErrorCode;
import com.tongji.knowpost.config.KnowPostSchemaConfig;
import com.tongji.knowpost.id.SnowflakeIdGenerator;
import com.tongji.knowpost.mapper.KnowPostMapper;
import com.tongji.knowpost.constant.KnowPostFeedConstant;
import com.tongji.knowpost.pojo.entity.KnowPost;
import com.tongji.knowpost.pojo.dto.KnowPostDetailRow;
import com.tongji.knowpost.pojo.response.FeedPageResponse;
import com.tongji.knowpost.pojo.response.KnowPostDetailResponse;
import com.github.benmanes.caffeine.cache.Cache;
import com.tongji.counter.service.CounterReadService;
import com.tongji.counter.service.CounterWriteService;
import com.tongji.storage.config.OssProperties;
import com.tongji.storage.OssStorageService;
import com.tongji.market.MarketReadPolicy;
import com.tongji.llm.searchService.RagIndexService;
import com.tongji.relation.outbox.OutboxMapper;
import com.tongji.cache.hotkey.HotKeyDetector;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ThreadLocalRandom;

@Service
public class KnowPostServiceImpl implements KnowPostService {

    private final KnowPostMapper mapper;
    private final SnowflakeIdGenerator idGen;
    private final ObjectMapper objectMapper;
    private final OssProperties ossProperties;
    private final CounterReadService counterReadService;
    private final CounterWriteService counterWriteService;
    //点赞数量+1
    private final UserCounterService userCounterService;
    private final StringRedisTemplate redis;
    private final Cache<String, FeedPageResponse> feedPublicCache;
    private final Cache<String, KnowPostDetailResponse> knowPostDetailCache;
    private final HotKeyDetector hotKey;
    private static final Logger log = LoggerFactory.getLogger(KnowPostServiceImpl.class);
    private static final int DETAIL_LAYOUT_VER = 5; // v5: 详情响应新增独立 coverUrl 字段
    private final ConcurrentHashMap<String, Object> singleFlight = new ConcurrentHashMap<>();
    private final RagIndexService ragIndexService;
    private final OutboxMapper outboxMapper;
    private final MarketReadPolicy marketReadPolicy;
    private final OssStorageService storage;
    private final KnowPostSchemaConfig schemaConfig;

    public KnowPostServiceImpl(
            KnowPostMapper mapper,
            SnowflakeIdGenerator idGen,
            ObjectMapper objectMapper,
            OssProperties ossProperties,
            CounterReadService counterReadService,
            CounterWriteService counterWriteService,
            UserCounterService userCounterService,
            StringRedisTemplate redis,
            @Qualifier("feedPublicCache") Cache<String, FeedPageResponse> feedPublicCache,
            @Qualifier("knowPostDetailCache") Cache<String, KnowPostDetailResponse> knowPostDetailCache,
            HotKeyDetector hotKey,
            RagIndexService ragIndexService,
            OutboxMapper outboxMapper,
            MarketReadPolicy marketReadPolicy,
            OssStorageService storage
    ) {
        this(mapper, idGen, objectMapper, ossProperties, counterReadService, counterWriteService,
                userCounterService, redis, feedPublicCache, knowPostDetailCache, hotKey,
                ragIndexService, outboxMapper, marketReadPolicy, storage, (KnowPostSchemaConfig) null);
    }

    @Autowired
    public KnowPostServiceImpl(
            KnowPostMapper mapper,
            SnowflakeIdGenerator idGen,
            ObjectMapper objectMapper,
            OssProperties ossProperties,
            CounterReadService counterReadService,
            CounterWriteService counterWriteService,
            UserCounterService userCounterService,
            StringRedisTemplate redis,
            @Qualifier("feedPublicCache") Cache<String, FeedPageResponse> feedPublicCache,
            @Qualifier("knowPostDetailCache") Cache<String, KnowPostDetailResponse> knowPostDetailCache,
            HotKeyDetector hotKey,
            RagIndexService ragIndexService,
            OutboxMapper outboxMapper,
            MarketReadPolicy marketReadPolicy,
            OssStorageService storage,
            ObjectProvider<KnowPostSchemaConfig> schemaConfigProvider
    ) {
        this(mapper, idGen, objectMapper, ossProperties, counterReadService, counterWriteService,
                userCounterService, redis, feedPublicCache, knowPostDetailCache, hotKey,
                ragIndexService, outboxMapper, marketReadPolicy, storage,
                schemaConfigProvider != null ? schemaConfigProvider.getIfAvailable() : null);
    }

    KnowPostServiceImpl(
            KnowPostMapper mapper,
            SnowflakeIdGenerator idGen,
            ObjectMapper objectMapper,
            OssProperties ossProperties,
            CounterReadService counterReadService,
            CounterWriteService counterWriteService,
            UserCounterService userCounterService,
            StringRedisTemplate redis,
            Cache<String, FeedPageResponse> feedPublicCache,
            Cache<String, KnowPostDetailResponse> knowPostDetailCache,
            HotKeyDetector hotKey,
            RagIndexService ragIndexService,
            OutboxMapper outboxMapper,
            MarketReadPolicy marketReadPolicy,
            OssStorageService storage,
            KnowPostSchemaConfig schemaConfig
    ) {
        this.mapper = mapper;
        this.idGen = idGen;
        this.objectMapper = objectMapper;
        this.ossProperties = ossProperties;
        this.counterReadService = counterReadService;
        this.counterWriteService = counterWriteService;
        this.userCounterService = userCounterService;
        this.redis = redis;
        this.feedPublicCache = feedPublicCache;
        this.knowPostDetailCache = knowPostDetailCache;
        this.hotKey = hotKey;
        this.ragIndexService = ragIndexService;
        this.outboxMapper = outboxMapper;
        this.marketReadPolicy = marketReadPolicy;
        this.storage = storage;
        this.schemaConfig = schemaConfig;
    }

    /**
     * 创建草稿并返回新 ID。
     */
    @Transactional
    public long createDraft(long creatorId) {
        long id = idGen.nextId();
        Instant now = Instant.now();
        KnowPost post = KnowPost.builder()
                .id(id)
                .creatorId(creatorId)
                .status("draft")
                .type("image_text")
                .visible("public")
                .isTop(false)
                .createTime(now)
                .updateTime(now)
                .build();
        mapper.insertDraft(post);
        return id;
    }

    /**
     * 确认内容上传（写入 objectKey、etag、大小、校验和，并生成公共 URL）。
     */
    @Transactional
    public void confirmContent(long creatorId, long id, String objectKey, String etag, Long size, String sha256) {
        KnowPost previous = mapper.findByIdForUpdate(id);
        if (previous == null || previous.getCreatorId() != creatorId || "deleted".equals(previous.getStatus())) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "知文不存在或无权限");
        }
        boolean privateContent = OssStorageService.isPrivatePostContent(id, objectKey);
        if (!privateContent && (objectKey == null
                || !objectKey.matches("posts/" + id + "/content\\.[A-Za-z0-9]{1,12}")
                || storage.privateContentEnabled() || OssStorageService.isPrivateContent(previous.getContentObjectKey())
                || marketReadPolicy.isPaid(id))) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "请使用当前知文的正文上传地址");
        }
        if (privateContent) storage.verifyPrivateContent(objectKey);
        // 1.缓存双删
        invalidateCache(id);
        // 2.outin box更新es
        KnowPost post = KnowPost.builder()
                .id(id)
                .creatorId(creatorId)
                .contentObjectKey(objectKey)
                .contentEtag(etag)
                .contentSize(size)
                .contentSha256(sha256)
                .contentUrl(privateContent ? null : publicUrl(objectKey))
                .updateTime(Instant.now())
                .build();

        int updated = mapper.updateContent(post);
        if (updated == 0) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "草稿不存在或无权限");
        }

        // 第二删移到事务提交成功之后执行（L1）
        invalidateCacheAfterCommit(id);

        // 触发一次预索引（草稿阶段可能因可见性/状态被跳过）
        try {
            ragIndexService.ensureIndexed(id);
        } catch (Exception e) {
            log.warn("Pre-index after content confirm failed, post {}: ", id, e);
        }
    }

    /**
     * 更新元数据：标题、标签、可见性、置顶、图片列表等。
     */
    @Transactional
    public void updateMetadata(long creatorId, long id, String title, Long tagId, List<String> tags, List<String> imgUrls, String coverUrl, String videoUrl, String visible, Boolean isTop, String description) {
        // null 表示 PATCH 未传该字段（不改已有 cover_url）；精确空串 "" 显式清空为 NULL；纯空白前置拒绝，避免无效清缓存
        String resolvedCoverUrl = null;
        if (coverUrl != null) {
            String trimmed = coverUrl.trim();
            if (!coverUrl.isEmpty() && trimmed.isEmpty()) {
                throw new BusinessException(ErrorCode.BAD_REQUEST, "封面地址不能为空白");
            }
            if (!KnowPostSchemaConfig.isCoverUrlAvailable(schemaConfig)) {
                throw new BusinessException(ErrorCode.BAD_REQUEST, "独立封面功能尚未完成数据库迁移，请先执行 add_know_posts_cover_url.sql");
            }
            resolvedCoverUrl = trimmed;
        }
        if (visible != null && !"public".equals(visible)) requireUnpaidPost(id);
        invalidateCache(id);

        KnowPost post = KnowPost.builder()
                .id(id)
                .creatorId(creatorId)
                .title(title)
                .tagId(tagId)
                .tags(toJsonOrNull(tags))
                .imgUrls(toJsonOrNull(imgUrls))
                .coverUrl(resolvedCoverUrl)
                .videoUrl(videoUrl)
                .visible(visible)
                .isTop(isTop)
                .description(description)
                .type("image_text")
                .updateTime(Instant.now())
                .build();

        int updated = mapper.updateMetadata(post);

        if (updated == 0) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "草稿不存在或无权限");
        }

        if (visible != null && !"public".equals(visible)) {
            ragIndexService.deletePost(id);
        }

        // 元数据变更后写入 Outbox 事件，驱动搜索索引更新。
        // Canal 只订阅 outbox 表，事件缺失会导致 ES 里标题/描述/封面永远停留在旧值，
        // 因此这里失败必须让整个事务回滚，保证“元数据已改 ⇔ 事件一定在”。
        try {
            long outId = idGen.nextId();
            String payload = objectMapper.writeValueAsString(Map.of("entity", "knowpost", "op", "upsert", "id", id));
            outboxMapper.insert(outId, "knowpost", id, "KnowPostMetadataUpdated", payload);
        } catch (Exception e) {
            log.error("Outbox event after metadata update failed, postId={}", id, e);
            throw new BusinessException(ErrorCode.INTERNAL_ERROR, "更新失败，请重试", e);
        }

        // 第二删移到事务提交成功之后执行（L1）
        invalidateCacheAfterCommit(id);
    }

    /**
     * 发布草稿，设置状态与发布时间。
     */
    @Transactional
    public void publish(long creatorId, long id) {
        // ── 1. 核心发布：改 know_posts 状态为 published（失败则抛异常，事务回滚）──
        int updated = mapper.publish(id, creatorId);

        if (updated == 0) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "草稿不存在或无权限");
        }

        // 发布后清掉旧草稿缓存（L1：事务提交后执行）
        invalidateCacheAfterCommit(id);

        // ── 3. 展示板块：写 Outbox 事件，驱动 ES 搜索索引异步同步 ──
        //    链路: outbox 表 → Canal 监听 → Kafka → 消费者用 ID 查库 → 写 ES
        //    注意：Canal 只订阅 outbox 表（见 OutboxMessageUtil#extract），
        //    事件没写进去 → binlog 里没有这行 → 不存在“Canal 重放兜底”，ES 会永久缺数据。
        //    因此这里失败必须让整个发布事务回滚，保证“已发布 ⇔ 事件存在”。
        try {
            long outId = idGen.nextId();
            String payload = objectMapper.writeValueAsString(Map.of("entity", "knowpost", "op", "upsert", "id", id));
            outboxMapper.insert(outId, "knowpost", id, "KnowPostPublished", payload);
        } catch (Exception e) {
            log.error("Outbox event after publish failed, postId={}", id, e);
            throw new BusinessException(ErrorCode.INTERNAL_ERROR, "发布失败，请重试", e);
        }

        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    warmPublishedPost(creatorId, id);
                }
            });
        } else {
            warmPublishedPost(creatorId, id);
        }
    }

    private void warmPublishedPost(long creatorId, long id) {
        try {
            counterWriteService.initZeroCountsIfAbsent("knowpost", String.valueOf(id), List.of("like", "fav"));
        } catch (Exception e) {
            log.warn("Init counters after publish failed, post {}: ", id, e);
        }
        try {
            userCounterService.incrementPosts(creatorId, 1);
        } catch (Exception ignored) {}
        try {
            ragIndexService.ensureIndexed(id);
        } catch (Exception e) {
            log.warn("Pre-index after publish failed, post {}: ", id, e);
        }
    }

    /**
     * 设置置顶。
     */
    @Transactional
    public void updateTop(long creatorId, long id, boolean isTop) {
        invalidateCache(id);

        int updated = mapper.updateTop(id, creatorId, isTop);

        if (updated == 0) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "草稿不存在或无权限");
        }

        // 第二删移到事务提交成功之后执行（L1）
        invalidateCacheAfterCommit(id);
    }

    /**
     * 设置可见性（权限）。
     */
    @Transactional
    public void updateVisibility(long creatorId, long id, String visible) {
        if (!isValidVisible(visible)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "可见性取值非法");
        }

        if (!"public".equals(visible)) requireUnpaidPost(id);
        invalidateCache(id);

        int updated = mapper.updateVisibility(id, creatorId, visible);

        if (updated == 0) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "草稿不存在或无权限");
        }

        if ("public".equals(visible)) {
            try {
                ragIndexService.ensureIndexed(id);
            } catch (Exception e) {
                log.warn("Pre-index after visibility update failed, post {}: ", id, e);
            }
        } else {
            ragIndexService.deletePost(id);
        }

        // 第二删移到事务提交成功之后执行（L1）
        invalidateCacheAfterCommit(id);
    }

    /**
     * 软删除。
     */
    @Transactional
    public void delete(long creatorId, long id) {
        requireUnpaidPost(id);
        invalidateCache(id);

        int updated = mapper.softDelete(id, creatorId);
        if (updated == 0) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "草稿不存在或无权限");
        }

        ragIndexService.deletePost(id);

        // 写入 Outbox 事件，驱动搜索索引软删。
        // 事件缺失会导致 ES 文档 status 仍是 published，已删除的文章照样能被搜到，
        // 因此这里失败必须让整个删除事务回滚，保证“已删除 ⇔ 事件一定在”。
        try {
            long outId = idGen.nextId();
            String payload = objectMapper.writeValueAsString(Map.of("entity", "knowpost", "op", "delete", "id", id));
            outboxMapper.insert(outId, "knowpost", id, "KnowPostDeleted", payload);
        } catch (Exception e) {
            log.error("Outbox event after delete failed, postId={}", id, e);
            throw new BusinessException(ErrorCode.INTERNAL_ERROR, "删除失败，请重试", e);
        }

        // 第二删移到事务提交成功之后执行（L1）
        invalidateCacheAfterCommit(id);
    }

    private void requireUnpaidPost(long id) {
        mapper.findByIdForUpdate(id);
        if (marketReadPolicy.isPaid(id)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "已开通付费阅读的知文必须保留给已购读者");
        }
    }

    private boolean isValidVisible(String visible) {
        if (visible == null) {
            return false;
        }

        return switch (visible) {
            case "public", "followers", "school", "private", "unlisted" -> true;
            default -> false;
        };
    }

    private String toJsonOrNull(List<String> list) {
        if (list == null) {
            return null;
        }

        try {
            return objectMapper.writeValueAsString(list);
        } catch (JsonProcessingException e) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "JSON 处理失败");
        }
    }

    private String publicUrl(String objectKey) {
        String base = ossProperties.getPublicDomain();
        if (base == null || base.isBlank()) {
            base = ossProperties.getEndpoint();
        }
        base = trimTrailingSlash(base);
        if (base == null || base.isBlank()) {
            return objectKey;
        }

        return base + publicObjectPath(base, objectKey);
    }

    private String normalizeContentUrl(String objectKey, String storedUrl) {
        if (objectKey != null && !objectKey.isBlank()) {
            return publicUrl(objectKey);
        }
        return storedUrl;
    }

    private String publicObjectPath(String base, String objectKey) {
        return hasPath(base)
                ? "/" + objectKey
                : "/" + ossProperties.getBucket() + "/" + objectKey;
    }

    private boolean hasPath(String base) {
        try {
            String path = URI.create(base).getPath();
            return path != null && !path.isBlank() && !"/".equals(path);
        } catch (IllegalArgumentException ignored) {
            return false;
        }
    }

    private String trimTrailingSlash(String value) {
        return value == null ? null : value.replaceAll("/$", "");
    }

    /**
     * 获取知文详情（含作者信息、图片列表）。
     * <p>
     * 流程：
     * 1. 尝试读取 Redis 缓存。
     * 2. 若缓存命中，直接返回（需叠加实时计数与用户状态）。
     * 3. 若缓存未命中，使用 SingleFlight 锁机制防止缓存击穿。
     * 4. 锁内再次检查缓存（双重检查）。
     * 5. 若仍未命中，回源查询数据库。
     * 6. 校验内容状态与访问权限。
     * 7. 组装数据并写入 Redis 缓存（带随机过期时间与热点自动延期）。
     * 8. 返回最终结果（叠加用户维度状态）。
     * </p>
     *
     * @param id 知文 ID
     * @param currentUserIdNullable 当前用户 ID（可空，用于判断权限与点赞状态）
     * @return 知文详情响应
     */
    @Transactional(readOnly = true)
    public KnowPostDetailResponse getDetail(long id, Long currentUserIdNullable) {
        KnowPost readState = mapper.findReadState(id);
        if (readState == null || "deleted".equals(readState.getStatus())) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "内容不存在");
        }
        boolean publishedPublic = "published".equals(readState.getStatus()) && "public".equals(readState.getVisible());
        if (!publishedPublic && !readState.getCreatorId().equals(currentUserIdNullable)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "无权限查看");
        }
        MarketReadPolicy.Access access = marketReadPolicy.access(id, readState.getCreatorId(),
                currentUserIdNullable, publishedPublic);
        // 1. 构造缓存 Key：knowpost:detail:{id}:v{version}
        String pageKey = "knowpost:detail:" + id + ":v" + DETAIL_LAYOUT_VER;
        
        // 0. L1 本地缓存（Caffeine）
        KnowPostDetailResponse local = knowPostDetailCache.getIfPresent(pageKey);
        if (local != null) {
            recordHotKeyAndExtendTtl(id, pageKey);
            log.info("detail source=local key={}", pageKey);
            return enrichDetailResponse(local, currentUserIdNullable, true, readState, access);
        }

        String cached = redis.opsForValue().get(pageKey);

        // 2. 第一次尝试处理缓存命中
        // 如果缓存中有数据（且不是 "NULL"），则解析并返回
        KnowPostDetailResponse resp = tryProcessCacheHit(cached, id, pageKey, "page");
        if (resp != null) {
            return enrichDetailResponse(resp, currentUserIdNullable, true, readState, access);
        }

        // 3. 缓存未命中，进入 SingleFlight 模式
        // 对同一个 pageKey 加锁，防止高并发下大量请求同时打到数据库（缓存击穿/惊群效应）
        Object lock = singleFlight.computeIfAbsent(pageKey, k -> new Object());
        synchronized (lock) {
            // 4. 双重检查（Double Check）
            // 在获取锁后，再次检查缓存，因为在排队等待锁的过程中，前一个请求可能已经把数据写入缓存了
            String again = redis.opsForValue().get(pageKey);
            try {
                resp = tryProcessCacheHit(again, id, pageKey, "page(after-flight)");
            } catch (BusinessException e) {
                // 如果缓存中明确记录了 "NULL"（即内容不存在），则直接抛出异常，不再查库
                singleFlight.remove(pageKey);
                throw e;
            }
            if (resp != null) {
                // 缓存已由其他线程填充，直接返回
                singleFlight.remove(pageKey);
                return enrichDetailResponse(resp, currentUserIdNullable, true, readState, access);
            }

            // 5. 数据库回源查询
            KnowPostDetailRow row = KnowPostSchemaConfig.isCoverUrlAvailable(schemaConfig)
                    ? mapper.findDetailById(id)
                    : mapper.findDetailByIdWithoutCover(id);
            
            // 6. 处理内容不存在或已删除的情况
            // 写入 "NULL" 空值缓存，防止缓存穿透（查询不存在的数据导致一直打数据库）
            if (row == null || "deleted".equals(row.getStatus())) {
                redis.opsForValue().set(pageKey, "NULL", java.time.Duration.ofSeconds(30 + java.util.concurrent.ThreadLocalRandom.current().nextInt(31)));
                singleFlight.remove(pageKey);
                throw new BusinessException(ErrorCode.BAD_REQUEST, "内容不存在");
            }

            // 8. 组装响应对象
            // 解析图片和标签 JSON
            List<String> images = parseStringArray(row.getImgUrls());
            List<String> tags = parseStringArray(row.getTags());
            String coverUrl = (row.getCoverUrl() != null && !row.getCoverUrl().isBlank())
                    ? row.getCoverUrl().trim()
                    : (images.isEmpty() ? null : images.getFirst());
            
            // 此处查询的计数仅作为缓存的基础值，后续 enrich 会刷新
            Map<String, Long> counts = counterReadService.getCounts("knowpost", String.valueOf(row.getId()), List.of("like", "fav"));
            Long likeCount = counts.getOrDefault("like", 0L);
            Long favoriteCount = counts.getOrDefault("fav", 0L);

            resp = new KnowPostDetailResponse(
                    String.valueOf(row.getId()),
                    row.getTitle(),
                    row.getDescription(),
                    null,
                    images,
                    row.getVideoUrl(),
                    tags,
                    String.valueOf(row.getCreatorId()),
                    row.getAuthorAvatar(),
                    row.getAuthorNickname(),
                    row.getAuthorTagJson(),
                    likeCount,
                    favoriteCount,
                    null, // liked 状态暂时留空，由 enrich 填充
                    null, // faved 状态暂时留空，由 enrich 填充
                    row.getIsTop(),
                    row.getVisible(),
                    row.getType(),
                    row.getPublishTime(),
                    null, null, null, null, null, null,
                    coverUrl
            );

            // 9. 写入 Redis 缓存
            try {
                String json = objectMapper.writeValueAsString(resp);
                int baseTtl = 60;
                // 增加随机抖动（Jitter），防止大量缓存同时过期（雪崩）
                int jitter = ThreadLocalRandom.current().nextInt(30);
                // 根据热度检测结果动态调整 TTL，热点内容缓存时间更长
                int target = hotKey.ttlForPublic(baseTtl, pageKey);
                redis.opsForValue().set(pageKey, json, Duration.ofSeconds(Math.max(target, baseTtl + jitter)));

                // L1 填充
                knowPostDetailCache.put(pageKey, resp);

                log.info("detail source=db key={}", pageKey);
            } catch (Exception ignored) {}

            // 10. 释放锁并返回最终结果
            // 返回前调用 enrich 填充用户维度的 liked/faved 状态
            singleFlight.remove(pageKey);
            return enrichDetailResponse(resp, currentUserIdNullable, false, readState, access);
        }
    }

    /**
     * 尝试处理缓存命中逻辑。
     *
     * @param cached Redis 中读取的缓存字符串
     * @param id 内容 ID
     * @param pageKey 页面缓存 Key
     * @param sourceLog 日志来源标识
     * @return 若成功处理命中则返回响应对象，否则返回 null
     */
    private KnowPostDetailResponse tryProcessCacheHit(String cached, long id, String pageKey, String sourceLog) {
        // 1. 缓存为空，未命中
        if (cached == null) {
            return null;
        }
        
        // 2. 命中空值缓存（防止穿透）
        if ("NULL".equals(cached)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "内容不存在");
        }
        
        try {
            // 3. 反序列化缓存数据
            KnowPostDetailResponse base = objectMapper.readValue(cached, KnowPostDetailResponse.class);

            // L1 填充
            knowPostDetailCache.put(pageKey, base);
            
            // 4. 记录热度并尝试续期
            // 如果该内容正在被高频访问，自动延长其缓存 TTL
            recordHotKeyAndExtendTtl(id, pageKey);
            log.info("detail source={} key={}", sourceLog, pageKey);
            
            return base;
        } catch (Exception ignored) {
            // 反序列化失败等异常情况，视为未命中，回源修复
            return null;
        }
    }

    /**
     * 丰富详情响应：叠加实时计数与用户状态。
     *
     * @param base 基础响应对象（来自缓存或 DB）
     * @param uid 当前用户 ID
     * @param refreshCounts 是否需要从 CounterReadService 刷新计数（缓存命中时需要，DB 回源时不需要）
     * @return 叠加了最新状态的响应对象
     */
    private KnowPostDetailResponse enrichDetailResponse(KnowPostDetailResponse base, Long uid, boolean refreshCounts,
                                                        KnowPost readState, MarketReadPolicy.Access access) {
        Long likeCount = base.likeCount();
        Long favoriteCount = base.favoriteCount();

        // 1. 刷新计数（仅在走缓存时执行）
        // 因为缓存中的计数可能是旧的，权威计数在 CounterReadService (Redis SDS)
        if (refreshCounts) {
            Map<String, Long> counts = counterReadService.getCounts("knowpost", base.id(), List.of("like", "fav"));
            if (counts != null) {
                likeCount = counts.getOrDefault("like", likeCount == null ? 0L : likeCount);
                favoriteCount = counts.getOrDefault("fav", favoriteCount == null ? 0L : favoriteCount);
            }
        }

        // 2. 获取用户维度的状态（是否已点赞/收藏）
        // 这部分数据是个性化的，不能存入公共缓存
        Boolean liked = uid != null && counterReadService.isLiked("knowpost", base.id(), uid);
        Boolean faved = uid != null && counterReadService.isFaved("knowpost", base.id(), uid);

        String contentUrl = null;
        if (access.canRead()) {
            String objectKey = readState.getContentObjectKey();
            if (OssStorageService.isPrivatePostContent(readState.getId(), objectKey)) {
                contentUrl = storage.signPrivateContent(objectKey);
            } else if (!access.paid() && !OssStorageService.isPrivateContent(objectKey)) {
                contentUrl = normalizeContentUrl(objectKey, readState.getContentUrl());
            }
        }
        return new KnowPostDetailResponse(
                base.id(),
                base.title(),
                base.description(),
                contentUrl,
                access.canRead() ? base.images() : List.of(),
                access.canRead() ? base.videoUrl() : null,
                base.tags(),
                base.authorId(),
                base.authorAvatar(),
                base.authorNickname(),
                base.authorTagJson(),
                likeCount,
                favoriteCount,
                liked,
                faved,
                base.isTop(),
                base.visible(),
                base.type(),
                base.publishTime(),
                access.canRead(), access.hasEntitlement(), access.canApply(),
                access.canApply() && !OssStorageService.isPrivatePostContent(readState.getId(), readState.getContentObjectKey()),
                access.listing(), access.applyLine(),
                base.coverUrl()
        );
    }

    /**
     * 记录内容热度，并根据热度等级延长相关缓存的 TTL。
     * 延长的缓存包括：
     * 1. 详情页整页缓存 (knowpost:detail:{id})
     * 2. Feed 流内容片段缓存 (feed:item:{id})
     * 这样可以确保热点内容在 Feed 流中也不会轻易过期，避免 Feed 流回源。
     * @param id 内容 ID
     * @param detailPageKey 详情页缓存 Key
     */
    private void recordHotKeyAndExtendTtl(long id, String detailPageKey) {
        // 统一使用 knowpost:{id} 作为热度统计 Key
        String hotKeyId = "knowpost:" + id;
        hotKey.record(hotKeyId);
        
        int baseTtl = 60;
        int target = hotKey.ttlForPublic(baseTtl, hotKeyId);
        
        // 1. 延长详情页缓存
        Long detailTtl = redis.getExpire(detailPageKey);
        if (detailTtl < target) {
            redis.expire(detailPageKey, java.time.Duration.ofSeconds(target));
        }
        
        // 2. 延长 Feed 流内容片段缓存
        String itemKey = "feed:item:" + id;
        Long itemTtl = redis.getExpire(itemKey);
        if (itemTtl < target) {
            redis.expire(itemKey, java.time.Duration.ofSeconds(target));
        }
    }

    /**
     * L1 缓存失效：把"删缓存"挂到当前事务提交成功之后执行。
     * <p>
     * 修复点：原来方法体内的第二删发生在 Spring 提交事务之前，
     * 提交瞬间落入的并发读会把旧值回填到缓存，脏到 TTL 过期。
     * 注册 afterCommit 回调后，删除动作严格晚于 DB 提交。
     * </p>
     *
     * @param id 内容 ID
     */
    @Override
    public void invalidateMarketDetail(long id) {
        invalidateCacheAfterCommit(id);
    }

    private void invalidateCacheAfterCommit(long id) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    invalidateCache(id);
                }
            });
        } else {
            // 无事务上下文（非 @Transactional 路径）时直接删，兜底
            invalidateCache(id);
        }
    }

    private void invalidateCache(long id) {
        String pageKey = "knowpost:detail:" + id + ":v" + DETAIL_LAYOUT_VER;

        try {
            redis.delete(pageKey);
        } catch (Exception e) {
            log.warn("Redis 详情缓存删除失败，key={}", pageKey, e);
        }

        try {
            knowPostDetailCache.invalidate(pageKey);
        } catch (Exception e) {
            log.warn("本地详情缓存删除失败，key={}", pageKey, e);
        }

        try {
            invalidateFeedLocalCache(id);
        } catch (Exception e) {
            log.warn("Feed 本地缓存清理失败，id={}，将依赖 TTL 自动过期", id, e);
        }
    }

    private void invalidateFeedLocalCache(long id) {
        long hourSlot = System.currentTimeMillis() / 3600000L;
        for (long slot : List.of(hourSlot, hourSlot - 1)) {
            String indexKey = "feed:public:index:" + id + ":" + slot;
            try {
                Set<String> pageKeys = redis.opsForSet().members(indexKey);
                if (pageKeys == null || pageKeys.isEmpty()) {
                    continue;
                }
                for (String localPageKey : pageKeys) {
                    if (localPageKey == null || localPageKey.isBlank()) {
                        continue;
                    }
                    feedPublicCache.invalidate(localPageKey);
                    redis.delete(List.of(localPageKey, localPageKey + KnowPostFeedConstant.PUBLIC_FRAGMENT_SUFFIX));
                    redis.opsForSet().remove(indexKey, localPageKey);
                }
            } catch (Exception e) {
                log.warn("Feed 缓存清理异常，indexKey={}", indexKey, e);
            }
        }
    }

    private List<String> parseStringArray(String json) {
        if (json == null || json.isBlank()) return Collections.emptyList();
        try {
            return objectMapper.readValue(json, new TypeReference<>() {
            });
        } catch (Exception e) {
            return Collections.emptyList();
        }
    }
}
