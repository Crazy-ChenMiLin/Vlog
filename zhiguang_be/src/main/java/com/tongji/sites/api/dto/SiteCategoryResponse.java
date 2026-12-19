package com.tongji.sites.api.dto;

/**
 * 站点分类卡片数据：key、展示名、图标与当前搜索条件下的站点数量。
 */
public record SiteCategoryResponse(
        String key,
        String label,
        String icon,
        long count
) {
}
