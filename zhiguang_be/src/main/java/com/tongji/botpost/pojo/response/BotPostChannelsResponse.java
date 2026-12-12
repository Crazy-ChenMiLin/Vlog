package com.tongji.botpost.pojo.response;

import java.util.List;

/**
 * 资讯来源频道列表响应。
 */
public record BotPostChannelsResponse(
        List<BotPostChannelResponse> channels
) {}
