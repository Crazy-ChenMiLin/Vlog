package com.tongji.botpost.pojo.response;

import java.time.Instant;

/**
 * 资讯 Feed 单条记录。
 */
public record BotPostItemResponse(
        String id,
        String channel,
        String title,
        String description,
        String sourceUrl,
        Instant publishedAt
) {}
