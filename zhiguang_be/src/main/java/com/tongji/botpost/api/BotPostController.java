package com.tongji.botpost.api;

import com.tongji.botpost.pojo.response.BotPostChannelsResponse;
import com.tongji.botpost.pojo.response.BotPostPageResponse;
import com.tongji.botpost.service.BotPostFeedService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 抓取资讯（机器人帖子）公开接口；独立于用户知文 /api/v1/knowposts。
 */
@RestController
@RequestMapping("/api/v1/botposts")
public class BotPostController {

    private final BotPostFeedService feedService;

    public BotPostController(BotPostFeedService feedService) {
        this.feedService = feedService;
    }

    /**
     * 资讯 Feed 分页查询；默认每页 20，最大 50，支持按 channel 可选筛选。匿名可访问。
     */
    @GetMapping("/feed")
    public BotPostPageResponse feed(@RequestParam(value = "page", defaultValue = "1") int page,
                                    @RequestParam(value = "size", defaultValue = "20") int size,
                                    @RequestParam(value = "channel", required = false) String channel) {
        return feedService.getFeed(page, size, channel);
    }

    /**
     * 获取已发布资讯的来源频道列表及统计条数。匿名可访问。
     */
    @GetMapping("/channels")
    public BotPostChannelsResponse channels() {
        return feedService.getChannels();
    }
}
