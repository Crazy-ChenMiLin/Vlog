package com.tongji.sites.api.dto;

/**
 * 站点导航条目：基础信息、所属分类与状态展示字段。
 */
public record SiteItemResponse(
        String id,
        String name,
        String domain,
        String url,
        String icon,
        String category,
        String categoryLabel,
        String status,
        String statusText,
        String description
) {
}
