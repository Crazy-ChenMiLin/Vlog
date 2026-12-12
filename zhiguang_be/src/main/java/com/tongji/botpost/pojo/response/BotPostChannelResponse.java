package com.tongji.botpost.pojo.response;

/**
 * 资讯来源频道统计项。
 */
public record BotPostChannelResponse(
        String channel,
        long count
) {}
