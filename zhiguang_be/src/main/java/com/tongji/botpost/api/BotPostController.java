package com.tongji.botpost.api;

import com.tongji.botpost.pojo.response.BotPostChannelsResponse;
import com.tongji.botpost.pojo.response.BotPostPageResponse;
import com.tongji.botpost.service.BotPostFeedService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

/**
 * 抓取资讯（机器人帖子）公开接口；独立于用户知文 /api/v1/knowposts。
 */
@RestController
@RequestMapping("/api/v1/know-posts-bot")
@Tag(name = "资讯 · 抓取 Feed", description = "机器人抓取资讯的公开 Feed 与来源频道列表")
public class BotPostController {

    private final BotPostFeedService feedService;

    public BotPostController(BotPostFeedService feedService) {
        this.feedService = feedService;
    }

    /**
     * 资讯 Feed 分页查询；默认每页 20，最大 50，支持按 channel 可选筛选。匿名可访问。
     */
    @Operation(summary = "分页查询资讯 Feed", description = "公开访问、无需鉴权；默认每页 20 条、上限 50，可按 channel 筛选。")
    @GetMapping("/feed")
    public BotPostPageResponse feed(@RequestParam(value = "page", defaultValue = "1") int page,
                                    @RequestParam(value = "size", defaultValue = "20") int size,
                                    @RequestParam(value = "channel", required = false) String channel) {
        return feedService.getFeed(page, size, channel);
    }

    /**
     * 获取已发布资讯的来源频道列表及统计条数。匿名可访问。
     */
    @Operation(summary = "查询资讯来源频道", description = "公开访问、无需鉴权；返回已发布资讯的来源频道及各自条数。")
    @GetMapping("/channels")
    public BotPostChannelsResponse channels() {
        return feedService.getChannels();
    }
}
