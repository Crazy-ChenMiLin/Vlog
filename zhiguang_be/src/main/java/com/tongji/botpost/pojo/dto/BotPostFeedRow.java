package com.tongji.botpost.pojo.dto;

import lombok.Data;

import java.time.Instant;

/**
 * 资讯 Feed 查询的行映射。
 */
@Data
public class BotPostFeedRow {
    private Long id;
    private String channel;
    private String title;
    private String description;
    private String sourceUrl;
    private Instant publishedAt;
}
