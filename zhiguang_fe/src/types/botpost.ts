// 资讯（机器人帖子）数据结构，契约见 Swagger UI（/swagger-ui/index.html）或 zhiguang_be/docs/API interface/模块说明_资讯.md

export type BotPostItem = {
  id: string;
  /** 来源频道名（如 TestFlightCN） */
  channel: string;
  title: string;
  description: string;
  /** 原文链接，卡片跳转用 */
  sourceUrl: string;
  /** 原文发布时间（ISO 字符串） */
  publishedAt: string;
};

export type BotPostFeedResponse = {
  items: BotPostItem[];
  page: number;
  size: number;
  hasMore: boolean;
};

export type BotPostChannelItem = {
  channel: string;
  count: number;
};

export type BotPostChannelsResponse = {
  channels: BotPostChannelItem[];
};
