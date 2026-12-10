package com.tongji.admin.pojo;

import java.util.List;

/**
 * 管理员商品分页响应。
 */
public record AdminProductPage(
        List<AdminProductItem> items,
        long total,
        int page,
        int size
) {
}
