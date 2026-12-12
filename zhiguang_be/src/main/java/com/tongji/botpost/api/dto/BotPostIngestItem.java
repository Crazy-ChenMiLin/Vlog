package com.tongji.botpost.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.Instant;

/**
 * 单条待入库资讯。channel + messageId 为去重键，重复提交不会报错（服务端忽略）。
 */
public record BotPostIngestItem(
        @NotBlank @Size(max = 128) String channel,
        @NotBlank @Size(max = 64) String messageId,
        @NotBlank @Size(max = 300) String title,
        @Size(max = 1000) String description,
        @Size(max = 60000) String content,
        @Size(max = 1024) String sourceUrl,
        Instant publishedAt) {
}
