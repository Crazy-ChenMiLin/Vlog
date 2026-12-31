package com.tongji.search.service;

import com.tongji.search.api.dto.SearchResponse;
import com.tongji.search.api.dto.SuggestResponse;
import java.util.List;
import java.util.concurrent.CompletableFuture;

/**
 * 搜索服务接口：封装检索与联想能力，供控制器调用。
 */
public interface SearchService {
    /**
     * 关键词检索。
     * @param q 关键词
     * @param size 返回条数
     * @param tagsCsv 标签过滤（CSV）
     * @param after 游标（Base64URL）
     * @param currentUserIdNullable 当前用户ID（可空）
     */
    default SearchResponse search(String q, int size, String tagsCsv, String after, Long currentUserIdNullable) {
        return search(q, size, tagsCsv, after, "all", currentUserIdNullable);
    }

    /**
     * 关键词检索（支持按 priceType 筛选公开/付费文章）。
     * @param q 关键词
     * @param size 返回条数
     * @param tagsCsv 标签过滤（CSV）
     * @param after 游标（Base64URL）
     * @param priceType 价格筛选（all/free/paid）
     * @param currentUserIdNullable 当前用户ID（可空）
     */
    SearchResponse search(String q, int size, String tagsCsv, String after, String priceType, Long currentUserIdNullable);
    /**
     * 联想建议（Completion Suggester）。
     * @param prefix 前缀
     * @param size 返回条数
     */
    SuggestResponse suggest(String prefix, int size);

    CompletableFuture<List<Long>> listPublishedIdsByTags(List<String> tags, long excludePostId, int limit);
}
