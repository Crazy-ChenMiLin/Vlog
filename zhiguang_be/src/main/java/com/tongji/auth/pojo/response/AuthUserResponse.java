package com.tongji.auth.pojo.response;

import java.time.LocalDate;
import java.util.List;

/**
 * 认证用户响应。
 * <p>
 * 面向客户端展示的基础用户信息，供“我是谁”与首页显示使用。
 * role/permissions 用于前端按钮级权限控制（商品管理等）。
 */
public record AuthUserResponse(
        Long id,
        String nickname,
        String avatar,
        String phone,
        String zhId,
        LocalDate birthday,
        String school,
        String bio,
        String gender,
        String tagJson,
        String role,
        List<String> permissions
) {
}
