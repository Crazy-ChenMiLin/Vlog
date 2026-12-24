import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { knowpostService } from "@/services/knowpostService";
import { searchService } from "@/services/searchService";

const authState = {
  user: { id: "1001", nickname: "测试用户" },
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

const { default: HomePage } = await import("@/pages/HomePage");

describe("HomePage 原创文章筛选与付费标价", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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

  it("仅展示公开/付费筛选项与卡片价格标牌，且再次点击已选项可取消筛选", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/"]}>
        <HomePage />
      </MemoryRouter>
    );

    expect(await screen.findByRole("heading", { name: "付费深度架构课" })).toBeInTheDocument();
    expect(screen.getByText("付费 · ¥19.90")).toBeInTheDocument();
    expect(screen.getByText("已购 · ¥9")).toBeInTheDocument();

    expect(mockedKnowpost.feed).toHaveBeenCalledWith(1, 20, "all");
    expect(screen.queryByRole("button", { name: "全部文章" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "公开文章", pressed: false })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "付费文章", pressed: false })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "付费文章" }));
    await waitFor(() => {
      expect(mockedKnowpost.feed).toHaveBeenCalledWith(1, 20, "paid");
    });

    expect(screen.getByRole("button", { name: "付费文章", pressed: true })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "恢复全部" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "公开文章" }));
    await waitFor(() => {
      expect(mockedKnowpost.feed).toHaveBeenLastCalledWith(1, 20, "free");
    });

    await user.click(screen.getByRole("button", { name: "公开文章", pressed: true }));
    await waitFor(() => {
      expect(mockedKnowpost.feed).toHaveBeenLastCalledWith(1, 20, "all");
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
});
