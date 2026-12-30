import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { knowpostService } from "@/services/knowpostService";
import { botpostService } from "@/services/botpostService";
import { ApiError } from "@/services/apiClient";
import { searchService } from "@/services/searchService";
import type { RecommendedFeedResponse } from "@/types/knowpost";

const signedInUser = { id: "1001", nickname: "测试用户" };
const authState = {
  user: signedInUser as typeof signedInUser | null,
  tokens: { accessToken: "token-123" },
  isLoading: false,
  logout: vi.fn()
};

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => authState
}));

vi.mock("@/components/common/HomeSplash", () => ({
  default: () => null
}));

vi.mock("@/services/marketService", () => ({
  marketService: {
    pendingApplicationCount: vi.fn().mockResolvedValue({ count: 0 }),
    noticeStatus: vi.fn().mockResolvedValue({ unreadCount: 0, lastReadId: "0" })
  }
}));

vi.mock("@/services/knowpostService", () => ({
  knowpostService: {
    feed: vi.fn(),
    recommendedFeed: vi.fn(),
    like: vi.fn(),
    unlike: vi.fn(),
    fav: vi.fn(),
    unfav: vi.fn()
  }
}));

vi.mock("@/services/botpostService", () => ({
  botpostService: {
    feed: vi.fn().mockResolvedValue({ items: [], page: 1, size: 20, hasMore: false }),
    channels: vi.fn().mockResolvedValue({ channels: [] })
  }
}));

vi.mock("@/services/searchService", () => ({
  searchService: {
    query: vi.fn(),
    suggest: vi.fn().mockResolvedValue({ items: [] })
  }
}));

const mockedKnowpost = vi.mocked(knowpostService);
const mockedBotpost = vi.mocked(botpostService);
const mockedSearch = vi.mocked(searchService);

class MockObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = MockObserver as unknown as typeof ResizeObserver;
}
if (!globalThis.IntersectionObserver) {
  globalThis.IntersectionObserver = MockObserver as unknown as typeof IntersectionObserver;
}

const { default: HomePage, estimateFeedItemHeight } = await import("@/pages/HomePage");

describe("HomePage 原创文章筛选与付费标价", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.user = signedInUser;
    mockedKnowpost.recommendedFeed.mockResolvedValue({ items: [], nextCursor: null });
    mockedKnowpost.feed.mockResolvedValue({
      items: [
        {
          id: "101",
          title: "付费深度架构课",
          description: "系统讲解高并发",
          tags: ["架构"],
          authorNickname: "陈老师",
          likeCount: 10,
          favoriteCount: 5,
          isPaid: true,
          priceFen: 1990,
          hasEntitlement: false
        },
        {
          id: "102",
          title: "已购缓存专栏",
          description: "已解锁可阅读",
          tags: ["Redis"],
          authorNickname: "李老师",
          likeCount: 8,
          favoriteCount: 3,
          isPaid: true,
          priceFen: 900,
          hasEntitlement: true
        }
      ],
      page: 1,
      size: 20,
      hasMore: false
    });
    mockedSearch.query.mockResolvedValue({
      items: [],
      nextAfter: null,
      hasMore: false
    });
  });

  it("estimateFeedItemHeight 根据摘要与标签开关区分搜索完整卡与首页媒体卡高度", () => {
    const item = {
      id: "h-1",
      title: "长标题用于验证多行卡片高度估算表现",
      description: "这是一段较长的搜索命中摘要，用来检验摘要行高是否被正确计入估算。",
      tags: ["架构", "前端", "性能", "缓存"],
      authorNickname: "作者",
      coverImage: "https://cdn.example.com/c.png"
    };

    const fullHeight = estimateFeedItemHeight(item, { showSummary: true, showTags: true });
    const mediaHeight = estimateFeedItemHeight(item, { showSummary: false, showTags: false });
    const summaryOnlyHeight = estimateFeedItemHeight(item, { showSummary: true, showTags: false });

    expect(estimateFeedItemHeight(item)).toBe(fullHeight);
    expect(fullHeight).toBeGreaterThan(summaryOnlyHeight);
    expect(summaryOnlyHeight).toBeGreaterThan(mediaHeight);
  });

  it("仅展示公开/付费筛选项与卡片价格标牌，且再次点击已选项可取消筛选", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/?sort=latest"]}>
        <HomePage />
      </MemoryRouter>
    );

    expect(await screen.findByRole("heading", { name: "付费深度架构课" })).toBeInTheDocument();
    expect(screen.getByText("付费 · ¥19.90")).toBeInTheDocument();
    expect(screen.getByText("已购 · ¥9")).toBeInTheDocument();

    expect(mockedKnowpost.feed).toHaveBeenCalledWith(1, 20, "all", expect.any(AbortSignal));
    expect(screen.queryByRole("button", { name: "全部文章" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "公开文章", pressed: false })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "付费文章", pressed: false })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "付费文章" }));
    await waitFor(() => {
      expect(mockedKnowpost.feed).toHaveBeenCalledWith(1, 20, "paid", expect.any(AbortSignal));
    });

    expect(screen.getByRole("button", { name: "付费文章", pressed: true })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "恢复全部" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "公开文章" }));
    await waitFor(() => {
      expect(mockedKnowpost.feed).toHaveBeenLastCalledWith(1, 20, "free", expect.any(AbortSignal));
    });

    await user.click(screen.getByRole("button", { name: "公开文章", pressed: true }));
    await waitFor(() => {
      expect(mockedKnowpost.feed).toHaveBeenLastCalledWith(1, 20, "all", expect.any(AbortSignal));
    });
  });

  it("搜索结果支持按公开/付费文章筛选", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/?q=Redis"]}>
        <HomePage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(mockedSearch.query).toHaveBeenCalledWith({
        q: "Redis",
        size: 20,
        priceType: "all"
      });
    });

    expect(screen.queryByRole("heading", { name: "搜索「Redis」" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "返回知识广场" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "返回科技资讯" })).not.toBeInTheDocument();
    expect(screen.queryByText(/继续下滑加载更多/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "付费文章" }));
    await waitFor(() => {
      expect(mockedSearch.query).toHaveBeenCalledWith({
        q: "Redis",
        size: 20,
        priceType: "paid"
      });
    });
    expect(screen.queryByRole("button", { name: "全部文章" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "恢复全部" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "付费文章", pressed: true }));
    await waitFor(() => {
      expect(mockedSearch.query).toHaveBeenLastCalledWith({
        q: "Redis",
        size: 20,
        priceType: "all"
      });
    });
  });

  it("登录时默认推荐，切换价格或排序时从第一页开始", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><HomePage /></MemoryRouter>);

    await waitFor(() => expect(mockedKnowpost.recommendedFeed)
      .toHaveBeenCalledWith(20, "all", undefined, expect.any(AbortSignal)));
    expect(screen.getByRole("button", { name: "推荐", pressed: true })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "付费文章" }));
    await waitFor(() => expect(mockedKnowpost.recommendedFeed)
      .toHaveBeenLastCalledWith(20, "paid", undefined, expect.any(AbortSignal)));

    await user.click(screen.getByRole("button", { name: "最新" }));
    await waitFor(() => expect(mockedKnowpost.feed).toHaveBeenCalledWith(1, 20, "paid", expect.any(AbortSignal)));
    expect(await screen.findByRole("heading", { name: "付费深度架构课" })).toBeInTheDocument();
  });

  it("登出后只显示最新知文，丢弃上一账号晚到的推荐响应", async () => {
    let resolvePrevious: (value: RecommendedFeedResponse) => void = () => {};
    mockedKnowpost.recommendedFeed.mockImplementationOnce(() => new Promise(resolve => {
      resolvePrevious = resolve;
    }));
    const app = <MemoryRouter><HomePage /></MemoryRouter>;
    const { rerender } = render(app);
    await waitFor(() => expect(mockedKnowpost.recommendedFeed).toHaveBeenCalledTimes(1));
    const requestSignal = mockedKnowpost.recommendedFeed.mock.calls[0]?.[3];

    authState.user = null;
    rerender(<MemoryRouter><HomePage /></MemoryRouter>);
    expect(await screen.findByRole("heading", { name: "付费深度架构课" })).toBeInTheDocument();
    expect(requestSignal?.aborted).toBe(true);
    await act(async () => resolvePrevious({
      items: [{ id: "old", title: "上一账号的推荐", description: "", tags: [], authorNickname: "旧作者" }],
      nextCursor: null
    }));
    expect(screen.queryByRole("heading", { name: "上一账号的推荐" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "推荐" })).not.toBeInTheDocument();
  });

  it("推荐游标过期后保留已读列表，主动重载时从第一页开始", async () => {
    const user = userEvent.setup();
    mockedKnowpost.recommendedFeed.mockResolvedValueOnce({
      items: [{ id: "1", title: "第一批推荐", description: "", tags: [], authorNickname: "作者" }],
      nextCursor: "first-batch"
    }).mockRejectedValueOnce(new ApiError(410, "推荐已过期", null));
    render(<MemoryRouter><HomePage /></MemoryRouter>);
    expect(await screen.findByRole("heading", { name: "第一批推荐" })).toBeInTheDocument();

    fireEvent.wheel(window, { deltaY: 100 });
    const reload = await screen.findByRole("button", { name: "重新加载推荐" });
    expect(mockedKnowpost.recommendedFeed).toHaveBeenLastCalledWith(20, "all", "first-batch", expect.any(AbortSignal));
    expect(screen.getByRole("heading", { name: "第一批推荐" })).toBeInTheDocument();
    fireEvent.wheel(window, { deltaY: 100 });
    expect(mockedKnowpost.recommendedFeed).toHaveBeenCalledTimes(2);

    await user.click(reload);
    await waitFor(() => expect(mockedKnowpost.recommendedFeed)
      .toHaveBeenLastCalledWith(20, "all", undefined, expect.any(AbortSignal)));
  });

  it("科技资讯支持进入全部频道，取消频道筛选时保留在资讯流，点击原创文章才切回知文", async () => {
    const user = userEvent.setup();
    mockedBotpost.channels.mockResolvedValue({
      channels: [
        { channel: "TestFlightCN", count: 12 },
        { channel: "sspai", count: 8 }
      ]
    });
    mockedBotpost.feed.mockResolvedValue({
      items: [
        {
          id: "n-1",
          channel: "TestFlightCN",
          title: "资讯标题一",
          description: "资讯摘要",
          sourceUrl: "https://t.me/TestFlightCN/1",
          publishedAt: "2026-12-29T07:40:00Z"
        }
      ],
      page: 1,
      size: 20,
      hasMore: false
    });

    render(<MemoryRouter><HomePage /></MemoryRouter>);

    await user.click(await screen.findByRole("button", { name: "TestFlightCN" }));
    await waitFor(() => expect(mockedBotpost.feed).toHaveBeenCalledWith(1, 20, "TestFlightCN"));
    expect(screen.getByRole("button", { name: "科技资讯", pressed: true })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "TestFlightCN", pressed: true }));
    await waitFor(() => expect(mockedBotpost.feed).toHaveBeenLastCalledWith(1, 20, undefined));
    expect(screen.getByRole("button", { name: "科技资讯", pressed: true })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "原创文章" }));
    expect(screen.getByRole("button", { name: "原创文章", pressed: true })).toBeInTheDocument();
    await waitFor(() => expect(mockedKnowpost.recommendedFeed).toHaveBeenCalled());
  });
});
