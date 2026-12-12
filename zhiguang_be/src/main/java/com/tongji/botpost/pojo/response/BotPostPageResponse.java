package com.tongji.botpost.pojo.response;

import java.util.List;

/**
 * 资讯 Feed 分页响应。
 */
public record BotPostPageResponse(
        List<BotPostItemResponse> items,
        int page,
        int size,
        boolean hasMore
) {}
