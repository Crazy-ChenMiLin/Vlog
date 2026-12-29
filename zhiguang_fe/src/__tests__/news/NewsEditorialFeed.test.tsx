import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import NewsCard from "@/components/cards/NewsCard";
import NewsEditorialFeed from "@/components/cards/NewsEditorialFeed";
import type { BotPostItem } from "@/types/botpost";

const makeItems = (): BotPostItem[] => [
  {
    id: "1",
    channel: "TestFlightCN",
    title: "焦点新闻一",
    description: "摘要一",
    sourceUrl: "https://t.me/TestFlightCN/1",
    publishedAt: "2026-12-29T07:40:00Z"
  },
  {
    id: "2",
    channel: "sspai",
    title: "焦点新闻二",
    description: "摘要二",
    sourceUrl: "https://t.me/sspai/2",
    publishedAt: "2026-12-29T06:30:00Z"
  },
  {
    id: "3",
    channel: "appinnfeed",
    title: "焦点新闻三",
    description: "摘要三",
    sourceUrl: "https://t.me/appinnfeed/3",
    publishedAt: "2026-12-29T05:20:00Z"
  },
  {
    id: "4",
    channel: "TestFlightCN",
    title: "最新资讯四",
    description: "摘要四",
    sourceUrl: "https://t.me/TestFlightCN/4",
    publishedAt: "2026-12-29T04:10:00Z"
  }
];

describe("NewsEditorialFeed 与 NewsCard 频道标签展示", () => {
  it("全部频道视图下展示来源频道按钮并支持点击筛选", async () => {
    const user = userEvent.setup();
    const onChannelClick = vi.fn();

    render(<NewsEditorialFeed items={makeItems()} activeChannel="" onChannelClick={onChannelClick} />);

    const channelButtons = screen.getAllByRole("button", { name: "TestFlightCN" });
    expect(channelButtons).toHaveLength(2);
    await user.click(channelButtons[0]);
    expect(onChannelClick).toHaveBeenCalledWith("TestFlightCN");
  });

  it("单频道筛选态下不再在每张卡片和封面重复渲染当前已选频道标签", () => {
    const filteredItems: BotPostItem[] = [
      {
        id: "10",
        channel: "TestFlightCN",
        title: "焦点新闻一",
        description: "摘要一",
        sourceUrl: "https://t.me/TestFlightCN/10",
        publishedAt: "2026-12-29T07:40:00Z"
      },
      {
        id: "11",
        channel: "TestFlightCN",
        title: "焦点新闻二",
        description: "摘要二",
        sourceUrl: "https://t.me/TestFlightCN/11",
        publishedAt: "2026-12-29T06:40:00Z"
      },
      {
        id: "12",
        channel: "TestFlightCN",
        title: "焦点新闻三",
        description: "摘要三",
        sourceUrl: "https://t.me/TestFlightCN/12",
        publishedAt: "2026-12-29T05:40:00Z"
      },
      {
        id: "13",
        channel: "TestFlightCN",
        title: "最新资讯四",
        description: "摘要四",
        sourceUrl: "https://t.me/TestFlightCN/13",
        publishedAt: "2026-12-29T04:40:00Z"
      }
    ];

    render(
      <NewsEditorialFeed
        items={filteredItems}
        activeChannel="TestFlightCN"
        onChannelClick={vi.fn()}
      />
    );

    expect(screen.queryByRole("button", { name: "TestFlightCN" })).not.toBeInTheDocument();
    expect(screen.queryByText("TestFlightCN")).not.toBeInTheDocument();
    expect(screen.queryByText("阅读原文")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "焦点新闻一" })).toHaveAttribute(
      "href",
      "https://t.me/TestFlightCN/10"
    );
    expect(screen.getByRole("link", { name: "最新资讯四" })).toHaveAttribute(
      "href",
      "https://t.me/TestFlightCN/13"
    );
    expect(screen.getByText("共 4 条")).toBeInTheDocument();
  });

  it("NewsCard 在单频道筛选态下隐藏重复频道按钮，未筛选时可正常点击", async () => {
    const user = userEvent.setup();
    const onChannelClick = vi.fn();
    const item = makeItems()[0];

    const { rerender } = render(
      <NewsCard item={item} activeChannel="" onChannelClick={onChannelClick} />
    );
    const btn = screen.getByRole("button", { name: "TestFlightCN" });
    await user.click(btn);
    expect(onChannelClick).toHaveBeenCalledWith("TestFlightCN");

    rerender(<NewsCard item={item} activeChannel="TestFlightCN" onChannelClick={onChannelClick} />);
    expect(screen.queryByRole("button", { name: "TestFlightCN" })).not.toBeInTheDocument();
    expect(screen.queryByText("TestFlightCN")).not.toBeInTheDocument();
  });
});
