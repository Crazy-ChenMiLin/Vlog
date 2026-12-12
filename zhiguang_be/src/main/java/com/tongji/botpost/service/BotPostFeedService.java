package com.tongji.botpost.service;

import com.tongji.botpost.pojo.response.BotPostChannelsResponse;
import com.tongji.botpost.pojo.response.BotPostPageResponse;

/**
 * 资讯 Feed（机器人帖子）。
 */
public interface BotPostFeedService {

    /**
     * 资讯分页列表（已发布，按原文发布时间倒序；支持按来源频道可选筛选）。
     *
     * @param page    页码（≥1）
     * @param size    每页数量（1~50）
     * @param channel 可选来源频道，为空表示全部
     * @return 分页列表
     */
    BotPostPageResponse getFeed(int page, int size, String channel);

    /**
     * 获取已发布资讯的来源频道列表及统计条数。
     *
     * @return 来源频道列表
     */
    BotPostChannelsResponse getChannels();
}
