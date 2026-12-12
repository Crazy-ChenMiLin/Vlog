package com.tongji.botpost.api.dto;

/**
 * 资讯批量入库结果：收到了多少、实际新增多少、因去重跳过多少。
 */
public record BotPostIngestResponse(int received, int inserted, int skipped) {
}
