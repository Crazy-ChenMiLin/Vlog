package com.tongji.knowpost.service;

import com.tongji.knowpost.pojo.dto.KnowPostFeedCandidateDTO;
import com.tongji.knowpost.pojo.response.FeedItemResponse;
import com.tongji.knowpost.pojo.response.FeedPageResponse;

import java.util.List;
import java.util.Map;

/**
 * 知文 Feed 业务接口。
 */
public interface KnowPostFeedService {
    default FeedPageResponse getPublicFeed(int page, int size, Long currentUserIdNullable) {
        return getPublicFeed(page, size, "all", currentUserIdNullable);
    }

    FeedPageResponse getPublicFeed(int page, int size, String priceType, Long currentUserIdNullable);

    /** 获取公开知文候选；作者列表为空时查询全站。 */
    List<KnowPostFeedCandidateDTO> listPublicFeedCandidates(int limit, String priceType, List<Long> authorIds);

    /** 批量读取已发布公开知文的当前标签，按文章 ID 分组。 */
    Map<Long, List<String>> getPublicFeedTagsByIds(List<Long> ids);

    /** 按传入的 ID 顺序返回符合可见性和价格筛选的卡片。 */
    List<FeedItemResponse> listPublicFeedItemsByIds(List<Long> ids, String priceType, long userId);

    KnowPostFeedCandidateDTO getFeedContext(long postId, long userId);

    List<KnowPostFeedCandidateDTO> listPublicFeedCandidatesByAuthor(long authorId, long excludePostId, int limit);

    List<KnowPostFeedCandidateDTO> listPublicFeedCandidatesByIds(List<Long> ids);

    FeedPageResponse getMyPublished(long userId, int page, int size);
}
