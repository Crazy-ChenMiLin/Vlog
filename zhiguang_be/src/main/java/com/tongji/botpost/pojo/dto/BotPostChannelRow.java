package com.tongji.botpost.pojo.dto;

import lombok.Data;

/**
 * 已发布资讯频道聚合统计行。
 */
@Data
public class BotPostChannelRow {
    private String channel;
    private long count;
}
