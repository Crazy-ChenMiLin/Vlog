package com.tongji.knowpost.mapper;

import com.tongji.knowpost.pojo.entity.KnowPost;
import com.tongji.knowpost.pojo.dto.KnowPostDetailRow;
import com.tongji.admin.pojo.AdminProductRow;

import com.tongji.knowpost.pojo.dto.KnowPostFeedRow;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface KnowPostMapper {
    void insertDraft(KnowPost post);

    KnowPost findById(@Param("id") Long id);
    KnowPost findByIdForUpdate(@Param("id") Long id);
    KnowPost findReadState(@Param("id") Long id);

    int updateContent(KnowPost post);

    int updateMetadata(KnowPost post);

    int publish(@Param("id") Long id, @Param("creatorId") Long creatorId);

    // 首页最新知文（已发布、公开可见），按发布时间和 ID 倒序。
    default List<KnowPostFeedRow> listFeedPublic(int limit, int offset) {
        return listFeedPublic(limit, offset, "all");
    }

    List<KnowPostFeedRow> listFeedPublic(@Param("limit") int limit,
                                         @Param("offset") int offset,
                                         @Param("priceType") String priceType);

    List<KnowPostFeedRow> listFeedPublicWithoutCover(@Param("limit") int limit,
                                                     @Param("offset") int offset,
                                                     @Param("priceType") String priceType);

    List<KnowPostFeedRow> listPublicFeedCandidates(@Param("limit") int limit,
                                                    @Param("priceType") String priceType,
                                                    @Param("creatorIds") List<Long> creatorIds);

    List<KnowPostFeedRow> listPublicFeedTagsByIds(@Param("ids") List<Long> ids);

    KnowPostFeedRow findFeedContext(@Param("id") long id, @Param("userId") long userId);

    List<KnowPostFeedRow> listPublicFeedCandidatesByAuthor(@Param("authorId") long authorId,
                                                          @Param("excludePostId") long excludePostId,
                                                          @Param("limit") int limit);

    List<KnowPostFeedRow> listPublicFeedCandidatesByIds(@Param("ids") List<Long> ids);

    List<KnowPostFeedRow> listPublicFeedByIds(@Param("ids") List<Long> ids,
                                            @Param("priceType") String priceType);

    List<KnowPostFeedRow> listPublicFeedByIdsWithoutCover(@Param("ids") List<Long> ids,
                                                        @Param("priceType") String priceType);

    // 我的知文列表（当前用户已发布内容），置顶优先，其次按发布时间倒序。
    List<KnowPostFeedRow> listMyPublished(@Param("creatorId") long creatorId,
                                        @Param("limit") int limit,
                                        @Param("offset") int offset);

    List<KnowPostFeedRow> listMyPublishedWithoutCover(@Param("creatorId") long creatorId,
                                                    @Param("limit") int limit,
                                                    @Param("offset") int offset);

    // 设置置顶
    int updateTop(@Param("id") Long id, @Param("creatorId") Long creatorId, @Param("isTop") Boolean isTop);

    // 设置可见性
    int updateVisibility(@Param("id") Long id, @Param("creatorId") Long creatorId, @Param("visible") String visible);

    // 软删除
    int softDelete(@Param("id") Long id, @Param("creatorId") Long creatorId);

    // 详情查询（含作者信息）
    KnowPostDetailRow findDetailById(@Param("id") Long id);

    KnowPostDetailRow findDetailByIdWithoutCover(@Param("id") Long id);

    // 统计我的已发布知文数量
    long countMyPublished(@Param("creatorId") long creatorId);

    // 列出我的已发布知文ID列表
    List<Long> listMyPublishedIds(@Param("creatorId") long creatorId);

    // 管理员商品管理：全站知文分页查询（含作者信息）
    List<AdminProductRow> listAdminProducts(@Param("keyword") String keyword,
                                            @Param("limit") int limit,
                                            @Param("offset") long offset);

    long countAdminProducts(@Param("keyword") String keyword);

    // 管理员软删除任意知文
    int softDeleteByAdmin(@Param("id") Long id);
}
