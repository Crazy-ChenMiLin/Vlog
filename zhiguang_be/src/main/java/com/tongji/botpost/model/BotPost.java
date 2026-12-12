package com.tongji.botpost.model;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

/**
 * 抓取资讯（机器人帖子），独立于用户知文 know_posts。
 * 同表不复用：抓取内容需要独立做数据分析 / 二次加工。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class BotPost {
    private Long id;
    /** 来源频道名（如 TestFlightCN） */
    private String channel;
    /** 频道内消息 ID，(channel, messageId) 唯一去重 */
    private String messageId;
    private String title;
    private String description;
    /** 正文（Markdown） */
    private String content;
    /** 原文链接 */
    private String sourceUrl;
    /** 原文发布时间 */
    private Instant publishedAt;
    /** published / deleted */
    private String status;
    private Instant createTime;
    private Instant updateTime;
}
