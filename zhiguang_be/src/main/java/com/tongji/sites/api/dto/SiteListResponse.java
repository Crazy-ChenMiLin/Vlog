package com.tongji.sites.api.dto;

import java.util.List;

/**
 * 站点导航响应：全部分类的数量卡片 + 当前筛选/搜索命中的站点列表。
 */
public record SiteListResponse(
        List<SiteCategoryResponse> categories,
        List<SiteItemResponse> items,
        long total
) {
}
