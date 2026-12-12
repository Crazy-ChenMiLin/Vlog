package com.tongji.botpost.mapper;

import com.tongji.botpost.model.BotPost;
import com.tongji.botpost.pojo.dto.BotPostChannelRow;
import com.tongji.botpost.pojo.dto.BotPostFeedRow;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface BotPostMapper {

    /** 插入资讯；(channel, message_id) 冲突时忽略，实现按频道消息去重。 */
    int insertIgnore(BotPost post);

    BotPost findById(@Param("id") long id);

    // 资讯 Feed：已发布，按原文发布时间倒序（支持按 channel 可选筛选）
    List<BotPostFeedRow> listPublishedFeed(@Param("limit") int limit,
                                           @Param("offset") int offset,
                                           @Param("channel") String channel);

    // 查询已发布资讯的来源频道及条数（按条数倒序、频道名升序）
    List<BotPostChannelRow> listPublishedChannels();

    long countPublished();

    // 软删除（分析侧下线某条资讯）
    int softDelete(@Param("id") long id);
}
