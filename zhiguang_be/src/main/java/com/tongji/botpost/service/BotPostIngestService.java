package com.tongji.botpost.service;

import com.tongji.botpost.api.dto.BotPostIngestRequest;
import com.tongji.botpost.api.dto.BotPostIngestResponse;

/**
 * 资讯入库：采集器把抓取到的频道消息写入 know_posts_bot。
 */
public interface BotPostIngestService {

    /**
     * 批量入库；按 (channel, messageId) 去重，重复条目直接跳过。
     *
     * @param request 待入库资讯
     * @return 收到 / 新增 / 跳过 的条数
     */
    BotPostIngestResponse ingest(BotPostIngestRequest request);
}
