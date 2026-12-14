import { apiFetch } from "./apiClient";
import type { BotPostChannelsResponse, BotPostFeedResponse } from "@/types/botpost";

const BOTPOST_PREFIX = "/api/v1/know-posts-bot";

export const botpostService = {
  // 资讯 Feed（公开接口，无需登录，支持按 channel 可选筛选）
  feed: (page = 1, size = 20, channel?: string) => {
    const params = new URLSearchParams({
      page: String(page),
      size: String(size)
    });
    const trimmedChannel = channel?.trim();
    if (trimmedChannel) {
      params.set("channel", trimmedChannel);
    }
    return apiFetch<BotPostFeedResponse>(`${BOTPOST_PREFIX}/feed?${params.toString()}`);
  },
  // 已发布资讯来源频道列表（公开接口，无需登录）
  channels: () => apiFetch<BotPostChannelsResponse>(`${BOTPOST_PREFIX}/channels`)
};
