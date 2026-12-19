package com.tongji.sites.enums;

import java.util.Arrays;
import java.util.Locale;
import java.util.Optional;

/**
 * 站长生态站点分类：key 用于 API 查询与站点条目关联，label/icon 用于前端分类卡片展示。
 */
public enum SiteCategory {
    ALL("all", "全部站点", "🌐"),
    CLOUD("cloud", "云盘存储", "📂"),
    AI("ai", "AI 助手", "🤖"),
    TOOLS("tools", "办公与工具", "🛠️"),
    PORTAL("portal", "博客与主页", "🏠"),
    SERVICE("service", "系统服务", "⚙️");

    private final String key;
    private final String label;
    private final String icon;

    SiteCategory(String key, String label, String icon) {
        this.key = key;
        this.label = label;
        this.icon = icon;
    }

    public String key() {
        return key;
    }

    public String label() {
        return label;
    }

    public String icon() {
        return icon;
    }

    /**
     * 按 key 大小写不敏感地查找分类。
     *
     * @param rawKey 查询参数中的分类 key，可为空
     * @return 匹配的分类；未知 key 返回空
     */
    public static Optional<SiteCategory> fromKey(String rawKey) {
        if (rawKey == null || rawKey.isBlank()) {
            return Optional.of(ALL);
        }
        String normalized = rawKey.trim().toLowerCase(Locale.ROOT);
        return Arrays.stream(values()).filter(category -> category.key.equals(normalized)).findFirst();
    }
}
