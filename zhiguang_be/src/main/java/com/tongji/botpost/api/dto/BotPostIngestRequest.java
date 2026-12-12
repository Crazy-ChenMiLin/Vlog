package com.tongji.botpost.api.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * 资讯批量入库请求：采集器一次提交多频道、多条消息。
 */
public record BotPostIngestRequest(
        @NotEmpty @Size(max = 200) List<@Valid BotPostIngestItem> items) {
}
