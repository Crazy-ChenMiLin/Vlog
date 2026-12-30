package com.tongji.search.index;

import co.elastic.clients.elasticsearch.ElasticsearchClient;
import co.elastic.clients.elasticsearch.core.IndexRequest;
import co.elastic.clients.elasticsearch.core.IndexResponse;
import co.elastic.clients.elasticsearch._types.Refresh;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.storage.OssStorageService;
import com.tongji.counter.service.CounterReadService;
import com.tongji.knowpost.config.KnowPostSchemaConfig;
import com.tongji.knowpost.mapper.KnowPostMapper;
import com.tongji.knowpost.pojo.dto.KnowPostDetailRow;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.client.RestTemplate;
import jakarta.annotation.PostConstruct;

import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import com.tongji.knowpost.pojo.dto.KnowPostFeedRow;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 搜索索引写入服务：负责 upsert/软删 以及首次启动的索引回灌。
 */
@Service
public class SearchIndexService {
    private static final Logger log = LoggerFactory.getLogger(SearchIndexService.class);
    private static final String INDEX = "zhiguang_content_index";

    private final ElasticsearchClient es;
    private final KnowPostMapper knowPostMapper;
    private final CounterReadService counterReadService;
    private final ObjectMapper objectMapper;
    private final OssStorageService storage;
    private final KnowPostSchemaConfig schemaConfig;
    private final RestTemplate http = new RestTemplate();
    private final AtomicBoolean backfillRunning = new AtomicBoolean(false);

    public SearchIndexService(
            ElasticsearchClient es,
            KnowPostMapper knowPostMapper,
            CounterReadService counterReadService,
            ObjectMapper objectMapper,
            OssStorageService storage
    ) {
        this(es, knowPostMapper, counterReadService, objectMapper, storage, (KnowPostSchemaConfig) null);
    }

    @Autowired
    public SearchIndexService(
            ElasticsearchClient es,
            KnowPostMapper knowPostMapper,
            CounterReadService counterReadService,
            ObjectMapper objectMapper,
            OssStorageService storage,
            ObjectProvider<KnowPostSchemaConfig> schemaConfigProvider
    ) {
        this(es, knowPostMapper, counterReadService, objectMapper, storage,
                schemaConfigProvider != null ? schemaConfigProvider.getIfAvailable() : null);
    }

    SearchIndexService(
            ElasticsearchClient es,
            KnowPostMapper knowPostMapper,
            CounterReadService counterReadService,
            ObjectMapper objectMapper,
            OssStorageService storage,
            KnowPostSchemaConfig schemaConfig
    ) {
        this.es = es;
        this.knowPostMapper = knowPostMapper;
        this.counterReadService = counterReadService;
        this.objectMapper = objectMapper;
        this.storage = storage;
        this.schemaConfig = schemaConfig;
    }

    /**
     * 启动时若索引为空，进行历史数据回灌（分页）。
     */
    @PostConstruct
    public void ensureBackfill() {
        Thread backfillThread = new Thread(this::runBackfillSafely, "search-index-backfill");
        backfillThread.setDaemon(true);
        backfillThread.start();
    }

    private void runBackfillSafely() {
        if (!backfillRunning.compareAndSet(false, true)) {
            return;
        }
        try {
            long before = es.count(c -> c.index(INDEX)).count();
            int upserted = 0;
            int limit = 500;
            int offset = 0;
            while (true) {
                List<KnowPostFeedRow> rows = KnowPostSchemaConfig.isCoverUrlAvailable(schemaConfig)
                        ? knowPostMapper.listFeedPublic(limit, offset)
                        : knowPostMapper.listFeedPublicWithoutCover(limit, offset, "all");
                if (rows == null || rows.isEmpty()) {
                    // 没有更多数据，结束回灌
                    break;
                }
                for (KnowPostFeedRow r : rows) {
                    upsertKnowPost(r.getId());
                    upserted++;
                }
                offset += rows.size();
            }
            long after = es.count(c -> c.index(INDEX)).count();
            log.info("Search index backfill completed: before={} upserted={} after={}", before, upserted, after);
        } catch (Exception e) {
            log.warn("Search index backfill skipped: {}", e.getMessage());
        } finally {
            backfillRunning.set(false);
        }
    }

    /**
     * upsert 内容文档：写入基础字段、计数与补全。使用 wait_for 刷新以保障“立即可搜”。
     */
    public void upsertKnowPost(long id) {
        try {
            KnowPostDetailRow row = KnowPostSchemaConfig.isCoverUrlAvailable(schemaConfig)
                    ? knowPostMapper.findDetailById(id)
                    : knowPostMapper.findDetailByIdWithoutCover(id);
            if (row == null) {
                log.warn("Index upsert skipped: post {} not found", id);
                return;
            }
            Map<String, Object> doc = new HashMap<>();
            doc.put("content_id", row.getId());
            doc.put("content_type", row.getType());
            doc.put("title", row.getTitle());
            doc.put("description", row.getDescription());
            doc.put("author_id", row.getCreatorId());
            doc.put("author_avatar", row.getAuthorAvatar());
            doc.put("author_nickname", row.getAuthorNickname());
            doc.put("author_tag_json", row.getAuthorTagJson());
            if (row.getPublishTime() != null) {
                doc.put("publish_time", row.getPublishTime().toEpochMilli());
            }
            doc.put("status", row.getStatus());
            doc.put("tags", parseStringArray(row.getTags()));
            doc.put("img_urls", parseStringArray(row.getImgUrls()));
            if (row.getCoverUrl() != null && !row.getCoverUrl().isBlank()) {
                doc.put("cover_url", row.getCoverUrl().trim());
            }
            if (row.getIsTop() != null) {
                doc.put("is_top", row.getIsTop());
            }

            String body = null;
            if ("public".equals(row.getVisible())) {
                body = OssStorageService.isPrivatePostContent(id, row.getContentObjectKey())
                        ? storage.readObject(row.getContentObjectKey()) : fetchContentSafe(row.getContentUrl());
            }
            if (body == null || body.isBlank()) {
                body = row.getDescription();
            }
            if (body != null) {
                doc.put("body", truncate(body, 4000));
            }

            Map<String, Long> counts = counterReadService.getCounts("knowpost", String.valueOf(id), List.of("like","fav"));
            doc.put("like_count", counts.getOrDefault("like", 0L));
            doc.put("favorite_count", counts.getOrDefault("fav", 0L));
            doc.put("view_count", 0L);

            List<String> tags = parseStringArray(row.getTags());
            List<String> suggestInputs = buildSuggestInputs(row.getTitle(), tags);
            if (!suggestInputs.isEmpty()) {
                doc.put("title_suggest", Map.of(
                        "input", suggestInputs,
                        "weight", 1
                ));
            }

            // 刷新策略：wait_for，保证写入后即刻可检索
            IndexRequest<Map<String, Object>> req = IndexRequest.of(b -> b
                    .index(INDEX)
                    .id(String.valueOf(id))
                    .document(doc)
                    .refresh(Refresh.WaitFor)
            );
            IndexResponse resp = es.index(req);
            log.info("Indexed post {} result={} version={}", id, resp.result(), resp.version());
        } catch (Exception e) {
            log.error("Index upsert failed for post {}: {}", id, e.getMessage());
        }
    }

    /**
     * 软删内容：仅更新 status=deleted，同一文档 ID 覆盖写入。
     */
    public void softDeleteKnowPost(long id) {
        try {
            Map<String, Object> doc = new HashMap<>();
            doc.put("content_id", id);
            doc.put("status", "deleted");
            IndexRequest<Map<String, Object>> req = IndexRequest.of(b -> b
                    .index(INDEX)
                    .id(String.valueOf(id))
                    .document(doc)
                    .refresh(Refresh.WaitFor)
            );
            es.index(req);
        } catch (Exception e) {
            log.error("Index soft delete failed for post {}: {}", id, e.getMessage());
        }
    }

    /**
     * 安全拉取正文内容：失败返回 null，不中断索引流程。
     */
    private String fetchContentSafe(String url) {
        if (url == null || url.isBlank()) {
            return null;
        }

        try {
            HttpHeaders headers = new HttpHeaders();
            headers.setAccept(List.of(MediaType.TEXT_HTML, MediaType.TEXT_PLAIN, MediaType.APPLICATION_JSON));
            ResponseEntity<byte[]> resp = http.exchange(url, HttpMethod.GET, new HttpEntity<>(headers), byte[].class);
            byte[] bytes = resp.getBody();
            if (bytes == null || bytes.length == 0) {
                return null;
            }
            MediaType contentType = resp.getHeaders().getContentType();
            Charset headerCharset = (contentType != null) ? contentType.getCharset() : null;
            Charset metaCharset = sniffHtmlCharset(bytes);
            Charset charset = pickCharset(bytes, headerCharset, metaCharset);
            return new String(bytes, charset);
        } catch (Exception e) {
            return null;
        }
    }

    private Charset pickCharset(byte[] bytes, Charset headerCharset, Charset metaCharset) {
        if (metaCharset != null) {
            return metaCharset;
        }
        if (headerCharset == null) {
            Charset utf8 = StandardCharsets.UTF_8;
            Charset gb18030 = Charset.forName("GB18030");
            return countReplacementChars(new String(bytes, utf8)) <= countReplacementChars(new String(bytes, gb18030)) ? utf8 : gb18030;
        }
        if (isLikelyWrongCharsetHeader(headerCharset)) {
            Charset utf8 = StandardCharsets.UTF_8;
            Charset gb18030 = Charset.forName("GB18030");
            int repUtf8 = countReplacementChars(new String(bytes, utf8));
            int repGb = countReplacementChars(new String(bytes, gb18030));
            int repHeader = countReplacementChars(new String(bytes, headerCharset));
            if (repUtf8 <= repGb && repUtf8 <= repHeader) return utf8;
            if (repGb <= repHeader) return gb18030;
        }
        return headerCharset;
    }

    private boolean isLikelyWrongCharsetHeader(Charset charset) {
        return StandardCharsets.ISO_8859_1.equals(charset) || StandardCharsets.US_ASCII.equals(charset);
    }

    private Charset sniffHtmlCharset(byte[] bytes) {
        int limit = Math.min(bytes.length, 8192);
        String head = new String(bytes, 0, limit, StandardCharsets.ISO_8859_1);
        Matcher m = Pattern.compile("charset\\s*=\\s*['\\\"]?([a-zA-Z0-9_\\-]+)", Pattern.CASE_INSENSITIVE).matcher(head);
        if (!m.find()) {
            return null;
        }
        String cs = m.group(1);
        if (cs == null || cs.isBlank()) {
            return null;
        }
        cs = cs.trim();
        if ("utf8".equalsIgnoreCase(cs)) {
            return StandardCharsets.UTF_8;
        }
        if ("gbk".equalsIgnoreCase(cs) || "gb2312".equalsIgnoreCase(cs) || "gb18030".equalsIgnoreCase(cs)) {
            return Charset.forName("GB18030");
        }
        try {
            return Charset.forName(cs);
        } catch (Exception e) {
            return null;
        }
    }

    private int countReplacementChars(String s) {
        if (s == null || s.isEmpty()) return 0;
        int cnt = 0;
        for (int i = 0; i < s.length(); i++) {
            if (s.charAt(i) == '\uFFFD') cnt++;
        }
        return cnt;
    }

    /**
     * 截断字符串到最大长度。
     */
    private String truncate(String s, int max) {
        if (s == null) {
            return null;
        }

        return s.length() <= max ? s : s.substring(0, max);
    }

    /**
     * 将 JSON 数组字符串解析为 List<String>；异常返回空列表。
     */
    private List<String> parseStringArray(String json) {
        if (json == null || json.isBlank()) {
            return Collections.emptyList();
        }
        try {
            return objectMapper.readValue(json, new TypeReference<>() {
            });
        } catch (Exception e) {
            return Collections.emptyList();
        }
    }

    private List<String> buildSuggestInputs(String title, List<String> tags) {
        Map<String, Boolean> seen = new java.util.LinkedHashMap<>();
        addSuggestInput(seen, title);

        if (tags != null) {
            for (String tag : tags) {
                addSuggestInput(seen, tag);
            }
        }

        if (title != null) {
            for (String part : title.split("[\\s:：·\\-—（）()【】\\[\\]、,，]+")) {
                addSuggestInput(seen, part);
            }
        }

        return new java.util.ArrayList<>(seen.keySet());
    }

    private void addSuggestInput(Map<String, Boolean> seen, String value) {
        if (value == null) {
            return;
        }
        String text = value.trim();
        if (text.length() < 2) {
            return;
        }
        seen.putIfAbsent(text, Boolean.TRUE);
    }
}
