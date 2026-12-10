package com.tongji.admin.pojo;

import lombok.Data;

import java.time.Instant;

/**
 * 管理员商品列表行（数据库查询结果）。
 */
@Data
public class AdminProductRow {
    private Long id;
    private String title;
    private Long creatorId;
    private String authorNickname;
    private String status;
    private String visible;
    private Instant publishTime;
    private Instant createTime;
}
