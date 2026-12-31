package com.tongji.search.service.impl;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import co.elastic.clients.elasticsearch.ElasticsearchAsyncClient;
import co.elastic.clients.elasticsearch._types.FieldValue;
import co.elastic.clients.elasticsearch._types.SortOptions;
import co.elastic.clients.elasticsearch._types.SortOrder;
import co.elastic.clients.elasticsearch._types.query_dsl.FieldValueFactorModifier;
import co.elastic.clients.elasticsearch._types.query_dsl.FunctionBoostMode;
import co.elastic.clients.elasticsearch.core.search.HighlightField;
import co.elastic.clients.elasticsearch.core.search.Suggestion;
import co.elastic.clients.util.NamedValue;
import co.elastic.clients.elasticsearch.core.search.Hit;
import com.tongji.knowpost.pojo.response.FeedItemResponse;
import com.tongji.counter.service.CounterReadService;
import com.tongji.search.api.dto.SearchResponse;
import com.tongji.search.api.dto.SuggestResponse;
import com.tongji.search.service.SearchService;
import com.tongji.market.MarketRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

/**
 * 搜索服务实现：
 * - 宽召回（multi_match 命中 title^3 与 body）+ 业务加权（function_score）
 * - 过滤（status=published、可选 tags）+ 排序（score/publish_time/like/view/content_id）
 * - 高亮片段合并为 snippet；游标分页使用 search_after
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class SearchServiceImpl implements SearchService {

    private final ElasticsearchClient es;
    private final CounterReadService counterReadService;
    private final MarketRepository marketRepository;
    /**
     * ES 索引名：zhiguang 内容统一索引。
     */
    private static final String INDEX = "zhiguang_content_index";
    private static final int RELATED_RECALL_LIMIT = 80;
    private static final int RELATED_RECALL_TIMEOUT_MS = 300;

    @Override
    public CompletableFuture<List<Long>> listPublishedIdsByTags(List<String> tags, long excludePostId, int limit) {
        List<FieldValue> tagValues = tags.stream().filter(Objects::nonNull).filter(tag -> !tag.isBlank())
                .distinct().map(FieldValue::of).toList();
        if (tagValues.isEmpty() || limit <= 0) return CompletableFuture.completedFuture(List.of());

        try {
            var request = new ElasticsearchAsyncClient(es._transport()).search(s -> s.index(INDEX)
                    .size(Math.min(limit, RELATED_RECALL_LIMIT))
                    .timeout(RELATED_RECALL_TIMEOUT_MS + "ms")
                    .allowPartialSearchResults(false)
                    .source(src -> src.filter(fields -> fields.includes("content_id")))
                    .query(q -> q.bool(b -> b
                            .filter(f -> f.term(t -> t.field("status").value("published")))
                            .filter(f -> f.terms(t -> t.field("tags").terms(values -> values.value(tagValues))))
                            .mustNot(f -> f.term(t -> t.field("content_id").value(excludePostId)))))
                    .sort(o -> o.field(f -> f.field("publish_time").order(SortOrder.Desc)))
                    .sort(o -> o.field(f -> f.field("content_id").order(SortOrder.Desc))), Map.class);
            return request.thenApply(response -> {
                if (response.timedOut()) throw new IllegalStateException("ES related recall timed out");
                return response.hits().hits().stream().map(Hit::source).filter(Objects::nonNull)
                        .map(source -> asLong(source.get("content_id"))).filter(Objects::nonNull)
                        .filter(id -> id != excludePostId).distinct().toList();
            }).orTimeout(RELATED_RECALL_TIMEOUT_MS, TimeUnit.MILLISECONDS).exceptionally(error -> {
                request.cancel(true);
                log.warn("ES related recall failed postId={}", excludePostId, error);
                return List.of();
            });
        } catch (Exception e) {
            log.warn("ES related recall failed postId={}", excludePostId, e);
            return CompletableFuture.completedFuture(List.of());
        }
    }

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
     * 关键词检索：相关性 + 互动数据加权，支持游标分页、高亮与公开/付费文章筛选。
     */
    @SuppressWarnings("unchecked")
    public SearchResponse search(String q, int size, String tagsCsv, String after, String priceType, Long currentUserIdNullable) {
        List<String> tags = parseCsv(tagsCsv);
        List<FieldValue> afterValues = parseAfter(after);
        String normalizedPriceType = normalizePriceType(priceType);
        Set<Long> paidIds = "all".equals(normalizedPriceType) ? Collections.emptySet() : marketRepository.paidPostIds();
        if ("paid".equals(normalizedPriceType) && paidIds.isEmpty()) {
            return new SearchResponse(Collections.emptyList(), null, false);
        }
        List<FieldValue> restricted = marketRepository.restrictedBodies(null, currentUserIdNullable).stream()
                .map(FieldValue::of).toList();

        // 复合排序：优先相关性，其次发布时间与互动数据，最后按 content_id 稳定排序
        List<SortOptions> sorts = new ArrayList<>();
        sorts.add(SortOptions.of(s -> s.score(o -> o.order(SortOrder.Desc))));
        sorts.add(SortOptions.of(s -> s.field(f -> f.field("publish_time").order(SortOrder.Desc))));
        sorts.add(SortOptions.of(s -> s.field(f -> f.field("like_count").order(SortOrder.Desc))));
        sorts.add(SortOptions.of(s -> s.field(f -> f.field("view_count").order(SortOrder.Desc))));
        sorts.add(SortOptions.of(s -> s.field(f -> f.field("content_id").order(SortOrder.Desc))));

        // 完整包名，不然和自定义的 SearchResponse 冲突
        co.elastic.clients.elasticsearch.core.SearchResponse<Map<String, Object>> resp;
        try {
            resp = es.search(s -> {
                var b = s.index(INDEX)
                        .size(size)
                        // 召回与加权：先构造 bool 查询，再用 function_score 做互动数据加权
                        .query(qb -> qb.functionScore(fs -> fs
                                .query(qb2 -> qb2.bool(bq -> {
                                    /*
                                    q 是用户输入的关键词
                                    multiMatch 表示拿 q 同时去多个字段里搜
                                    title^3 表示标题字段权重更高
                                    body 表示正文也参与搜索
                                     */
                                    if (restricted.isEmpty()) {
                                        bq.must(m -> m.multiMatch(mm -> mm.query(q).fields("title^3", "body")));
                                    } else {
                                        bq.must(m -> m.bool(matches -> matches
                                                .should(title -> title.match(t -> t.field("title").query(q).boost(3f)))
                                                .should(body -> body.bool(publicBody -> publicBody
                                                        .must(text -> text.match(t -> t.field("body").query(q)))
                                                        .mustNot(excluded -> excluded.terms(t -> t.field("content_id")
                                                                .terms(values -> values.value(restricted))))))
                                                .minimumShouldMatch("1")));
                                    }
                                    bq.filter(f -> f.term(t -> t.field("status")
                                            .value(v -> v.stringValue("published"))));

                                    if (tags != null && !tags.isEmpty()) {
                                        bq.filter(f -> f.terms(t -> t.field("tags")
                                                .terms(tv -> tv.value(tags.stream().map(FieldValue::of).toList()))));
                                    }
                                    if ("paid".equals(normalizedPriceType)) {
                                        bq.filter(f -> f.terms(t -> t.field("content_id")
                                                .terms(tv -> tv.value(paidIds.stream().map(FieldValue::of).toList()))));
                                    } else if ("free".equals(normalizedPriceType) && !paidIds.isEmpty()) {
                                        bq.mustNot(m -> m.terms(t -> t.field("content_id")
                                                .terms(tv -> tv.value(paidIds.stream().map(FieldValue::of).toList()))));
                                    }
                                    return bq;
                                }))
                                // 对点赞数收藏数设置权重
                                .functions(fn -> fn.fieldValueFactor(fvf -> fvf.field("like_count")
                                        .modifier(FieldValueFactorModifier.Log1p))
                                        .weight(2.0))
                                .functions(fn -> fn.fieldValueFactor(fvf -> fvf.field("view_count")
                                        .modifier(FieldValueFactorModifier.Log1p))
                                        .weight(1.0))
                                .boostMode(FunctionBoostMode.Sum)
                        ))
                        // 返回 title/body 高亮片段，后续合并为 snippet
                        .highlight(h -> h
                                .fields(new NamedValue<>("title", new HighlightField.Builder().build()))
                                .fields(new NamedValue<>("body", new HighlightField.Builder().build()))
                        )
                        .sort(sorts);
                // 游标分页：携带上一次最后命中的 sort 值
                if (afterValues != null && !afterValues.isEmpty()) {
                    b = b.searchAfter(afterValues);
                }

                return b;
            }, (Class<Map<String, Object>>)(Class<?>) Map.class);
        } catch (Exception e) {
            return new SearchResponse(Collections.emptyList(), null, false);
        }

        List<FeedItemResponse> items = new ArrayList<>();
        List<Hit<Map<String, Object>>> hits = resp.hits() == null ? Collections.emptyList() : resp.hits().hits();
        List<Long> hitPostIds = hits.stream()
                .map(Hit::source).filter(Objects::nonNull).map(source -> asLong(source.get("content_id")))
                .filter(Objects::nonNull).distinct().toList();
        Set<Long> hiddenBodies = marketRepository.restrictedBodies(hitPostIds, currentUserIdNullable);
        Map<Long, MarketRepository.Listing> activeListings = marketRepository.activeListingsByPostIds(hitPostIds);
        Set<Long> entitledIds = currentUserIdNullable != null
                ? marketRepository.entitledPostIds(hitPostIds, currentUserIdNullable)
                : Collections.emptySet();

        for (Hit<Map<String, Object>> hit : hits) {
            Map<String, Object> source = hit.source();
            if (source == null) {
                continue;
            }
            String id = asString(source.get("content_id"));
            String title = asString(source.get("title"));
            String descriptionFromDoc = asString(source.get("description"));
            Long postId = asLong(source.get("content_id"));
            String snippet = buildSnippet(hit, postId != null && !hiddenBodies.contains(postId));
            String description = (snippet != null && !snippet.isBlank()) ? snippet : descriptionFromDoc;
            List<String> tagList = asStringList(source.get("tags"));
            List<String> imgs = asStringList(source.get("img_urls"));
            String coverUrl = asString(source.get("cover_url"));
            String cover = (coverUrl != null && !coverUrl.isBlank())
                    ? coverUrl.trim()
                    : (imgs.isEmpty() ? null : imgs.getFirst());
            String authorAvatar = asString(source.get("author_avatar"));
            String authorNickname = asString(source.get("author_nickname"));
            String tagJson = asString(source.get("author_tag_json"));
            Long likeCount = asLong(source.get("like_count"));
            Long favoriteCount = asLong(source.get("favorite_count"));
            Boolean liked = currentUserIdNullable != null && counterReadService.isLiked("knowpost", id, currentUserIdNullable);
            Boolean faved = currentUserIdNullable != null && counterReadService.isFaved("knowpost", id, currentUserIdNullable);
            MarketRepository.Listing listing = postId != null ? activeListings.get(postId) : null;
            boolean isPaid = listing != null;
            Long priceFen = isPaid ? listing.priceFen() : null;
            Boolean hasEntitlement = resolveHasEntitlement(
                    isPaid, currentUserIdNullable, postId != null && entitledIds.contains(postId));
            items.add(new FeedItemResponse(
                    id,
                    title,
                    description,
                    cover,
                    tagList,
                    authorAvatar,
                    authorNickname,
                    tagJson,
                    likeCount,
                    favoriteCount,
                    liked,
                    faved,
                    null,
                    isPaid,
                    priceFen,
                    hasEntitlement
            ));
        }

        String nextAfter = null;
        boolean hasMore = items.size() >= size;

        if (!hits.isEmpty()) {
            List<FieldValue> sv = hits.getLast().sort();
            if (sv != null && !sv.isEmpty()) {
                List<String> parts = sv.stream().map(this::fieldValueToString).collect(Collectors.toList());
                nextAfter = Base64.getUrlEncoder().withoutPadding().encodeToString(String.join(",", parts).getBytes());
            }
        }

        return new SearchResponse(items, nextAfter, hasMore);
    }

    /**
     * 计算 hasEntitlement：免费内容返回 null；付费内容对匿名用户返回 false，
     * 对登录用户返回是否已购。写成方法避免布尔三元表达式把 null 拆箱。
     */
    static Boolean resolveHasEntitlement(boolean isPaid, Long currentUserIdNullable, boolean entitled) {
        if (!isPaid) {
            return null;
        }
        return currentUserIdNullable != null && entitled;
    }

    /**
     * 联想建议：Completion Suggester，取 title_suggest 的候选文本。
     */
    @SuppressWarnings("unchecked")
    public SuggestResponse suggest(String prefix, int size) {
        co.elastic.clients.elasticsearch.core.SearchResponse<Map<String, Object>> resp;
        try {
            resp = es.search(s -> s.index(INDEX)
                    .suggest(sug -> sug.suggesters("title_suggest",
                            sc -> sc.prefix(prefix).completion(c -> c.field("title_suggest").size(size))))
                    , (Class<Map<String, Object>>)(Class<?>) Map.class);
        } catch (Exception e) {
            return new SuggestResponse(Collections.emptyList());
        }
        List<String> items = new ArrayList<>();
        try {
            var sugg = resp.suggest();
            List<Suggestion<Map<String, Object>>> entry = sugg == null ? null : sugg.get("title_suggest");
            if (entry != null) {
                for (var s : entry) {
                    var comp = s.completion();
                    if (comp != null && comp.options() != null) {
                        for (var opt : comp.options()) {
                            String text = sourceTitle(opt.source());
                            if (text == null || text.isBlank()) {
                                text = opt.text();
                            }
                            if (text != null && !text.isBlank()) {
                                items.add(text);
                            }
                        }
                    }
                }
            }
        } catch (Exception ignored) {}
        return new SuggestResponse(items);
    }

    private String sourceTitle(Map<String, Object> source) {
        if (source == null) {
            return null;
        }
        Object title = source.get("title");
        return title == null ? null : String.valueOf(title);
    }

    /**
     * 逗号分隔字符串解析为列表；空字符串返回 null。
     */
    private List<String> parseCsv(String csv) {
        if (csv == null || csv.isBlank()) {
            return null;
        }

        String[] parts = csv.split(",");
        List<String> out = new ArrayList<>();

        for (String p : parts) {
            String t = p.trim();
            if (!t.isEmpty()) {
                out.add(t);
            }

        }
        return out;
    }

    /**
     * 解析 Base64URL 游标为 sort 值数组，按顺序还原各 FieldValue。
     */
    private List<FieldValue> parseAfter(String after) {
        if (after == null || after.isBlank()) {
            return null;
        }

        try {
            String decoded = new String(Base64.getUrlDecoder().decode(after));
            String[] parts = decoded.split(",");
            List<FieldValue> out = new ArrayList<>(parts.length);

            for (int i = 0; i < parts.length; i++) {
                String p = parts[i];
                if (i == 0) {
                    out.add(FieldValue.of(Double.parseDouble(p)));
                } else if (i == 1) {
                    out.add(FieldValue.of(Long.parseLong(p)));
                } else {
                    out.add(FieldValue.of(Long.parseLong(p)));
                }
            }

            return out;
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * 合并高亮片段为 snippet（标题片段在前，正文片段在后）。
     */
    private String buildSnippet(Hit<Map<String, Object>> hit, boolean includeBody) {
        StringBuilder sb = new StringBuilder();

        if (hit.highlight() != null) {
            List<String> ht = hit.highlight().get("title");
            if (ht != null && !ht.isEmpty()) {
                sb.append(String.join(" ", ht));
            }

            List<String> hb = includeBody ? hit.highlight().get("body") : null;
            if (hb != null && !hb.isEmpty()) {
                if (!sb.isEmpty()) {
                    sb.append(" ");
                }
                sb.append(String.join(" ", hb));
            }
        }

        return sb.isEmpty() ? null : sb.toString();
    }

    /**
     * 将 sort 的 FieldValue 安全转换为字符串，便于编码游标。
     */
    private String fieldValueToString(FieldValue fv) {
        if (fv.isDouble()) {
            return String.valueOf(fv.doubleValue());
        }
        if (fv.isLong()) {
            return String.valueOf(fv.longValue());
        }
        if (fv.isString()) {
            return fv.stringValue();
        }
        if (fv.isBoolean()) {
            return String.valueOf(fv.booleanValue());
        }

        return String.valueOf(fv._get());
    }

    /**
     * 任意对象转字符串，null 保护。
     */
    private String asString(Object o) {
        return o == null ? null : String.valueOf(o);
    }

    /**
     * 任意对象转 Long（Number 直接转换，字符串容错解析）。
     */
    private Long asLong(Object o) {
        if (o == null) {
            return null;
        }
        if (o instanceof Number n) {
            return n.longValue();
        }

        try {
            return Long.parseLong(String.valueOf(o));
        } catch (Exception e) {
            return null;
        }
    }

    private Boolean asBoolean(Object o) {
        switch (o) {
            case null -> {
                return null;
            }
            case Boolean b -> {
                return b;
            }
            case Number n -> {
                return n.intValue() != 0;
            }
            default -> {
            }
        }

        String s = String.valueOf(o).toLowerCase();
        if ("true".equals(s)) {
            return Boolean.TRUE;
        }
        if ("false".equals(s)) {
            return Boolean.FALSE;
        }
        return null;
    }

    /**
     * 任意对象转 List<String>（支持原生 List 与简单 JSON 数组字符串）。
     */
    private List<String> asStringList(Object o) {
        if (o == null) {
            return Collections.emptyList();
        }

        if (o instanceof List<?> l) {
            List<String> out = new ArrayList<>(l.size());
            for (Object e : l) {
                if (e != null) {
                    out.add(String.valueOf(e));
                }
            }
            return out;
        }

        String s = String.valueOf(o);
        if (s.startsWith("[") && s.endsWith("]")) {
            s = s.substring(1, s.length() - 1);
            if (s.isBlank()) {
                return Collections.emptyList();
            }

            String[] parts = s.split(",");
            List<String> out = new ArrayList<>();
            for (String p : parts) {
                String t = p.trim();
                if (t.startsWith("\"") && t.endsWith("\"")) {
                    t = t.substring(1, t.length() - 1);
                }

                if (!t.isEmpty()) {
                    out.add(t);
                }
            }
            return out;
        }
        return Collections.emptyList();
    }
}
