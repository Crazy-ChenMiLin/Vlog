package com.tongji.admin.pojo;

import java.time.Instant;

/**
 * 管理员商品管理列表项。
 */
public record AdminProductItem(
        String id,
        String title,
        String creatorId,
        String authorNickname,
        String status,
        String visible,
        Instant publishTime,
        Instant createTime
) {
}
