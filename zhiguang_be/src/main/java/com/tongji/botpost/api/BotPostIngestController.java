package com.tongji.botpost.api;

import com.tongji.botpost.api.dto.BotPostIngestRequest;
import com.tongji.botpost.api.dto.BotPostIngestResponse;
import com.tongji.botpost.service.BotPostIngestService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 资讯入库内部接口。
 * <p>
 * 仅供采集器（news_collect/tg_sync.py）调用，由 {@code X-Agent-Internal-Token}
 * 内部令牌鉴权，不对外公开、不走用户 JWT。
 */
@RestController
@RequestMapping("/api/internal/botpost")
@RequiredArgsConstructor
public class BotPostIngestController {

    private final BotPostIngestService botPostIngestService;

    @PostMapping("/ingest")
    public BotPostIngestResponse ingest(@Valid @RequestBody BotPostIngestRequest request) {
        return botPostIngestService.ingest(request);
    }
}
