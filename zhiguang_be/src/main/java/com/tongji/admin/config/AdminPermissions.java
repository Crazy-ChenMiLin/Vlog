package com.tongji.admin.config;

import java.util.List;

/**
 * 管理员按钮权限码。
 * <p>
 * 与前端 {@code ADMIN_PERMISSIONS} 保持一致，用于按钮级权限控制。
 */
public final class AdminPermissions {

    public static final String PRODUCT_LIST = "market:product:list";
    public static final String PRODUCT_DELETE = "market:product:delete";

    public static final List<String> ALL = List.of(PRODUCT_LIST, PRODUCT_DELETE);

    private AdminPermissions() {
    }
}
