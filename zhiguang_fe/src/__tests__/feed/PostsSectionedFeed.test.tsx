import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatPaidBadgeText, splitHeroKickerTags } from "@/components/cards/cardHelpers";
import type { FeedItem } from "@/types/knowpost";

const authState = {
  user: { id: "1001", nickname: "测试用户" },
  tokens: { accessToken: "token-123" },
  isLoading: false,
  logout: vi.fn()
};

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => authState
}));

vi.mock("@/services/knowpostService", () => ({
  knowpostService: {
    like: vi.fn(),
    unlike: vi.fn(),
    fav: vi.fn(),
    unfav: vi.fn()
  }
}));

const { default: PostsSectionedFeed } = await import("@/components/cards/PostsSectionedFeed");

const makeItem = (id: string, title: string, extra: Partial<FeedItem> = {}): FeedItem => ({
  id,
  title,
  description: `${title}摘要`,
  tags: ["RAG", "大模型"],
  authorNickname: "陈再强",
  likeCount: 10,
  favoriteCount: 3,
  ...extra
});

class MockObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = MockObserver as unknown as typeof ResizeObserver;
}

describe("cardHelpers", () => {
  it("避免在 priceFen 缺失时拼接重复的付费文案", () => {
    expect(formatPaidBadgeText(false, null)).toBe("付费");
    expect(formatPaidBadgeText(true, undefined)).toBe("已购");
    expect(formatPaidBadgeText(false, 1990)).toBe("付费 · ¥19.90");
    expect(formatPaidBadgeText(true, 900)).toBe("已购 · ¥9");
  });

  it("提取主卡 Kicker 并从标签列表中移除重复项", () => {
    expect(splitHeroKickerTags(["#rag", "大模型"])).toEqual({
      kicker: "RAG",
      remainingTags: ["大模型"]
    });
    expect(splitHeroKickerTags(["并发", "架构"])).toEqual({
      kicker: "并发",
      remainingTags: ["架构"]
    });
    expect(splitHeroKickerTags([])).toEqual({
      kicker: "知光",
      remainingTags: []
    });
  });
});

describe("PostsSectionedFeed 原创文章板块化视图", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("恰好 3 篇文章时只展示编辑焦点区，不渲染精选速读与更多知文", () => {
    const items = [
      makeItem("1", "RAG 最佳实践", { isTop: true }),
      makeItem("2", "RAG 概念解析", { isPaid: true, priceFen: 1900, hasEntitlement: false }),
      makeItem("3", "MCP Server 指南", { isPaid: true, priceFen: null, hasEntitlement: true })
    ];

    render(
      <MemoryRouter>
        <PostsSectionedFeed
          items={items}
          estimateHeight={() => 320}
          onPurchased={vi.fn()}
          renderCard={(item) => (
            <article key={item.id}>
              <h3>{item.title}</h3>
            </article>
          )}
        />
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { name: "编辑焦点" })).toBeInTheDocument();
    expect(screen.getByText("焦点 01")).toBeInTheDocument();
    expect(screen.getByText("焦点 02")).toBeInTheDocument();
    expect(screen.getByText("焦点 03")).toBeInTheDocument();
    expect(screen.getByText("付费 · ¥19")).toBeInTheDocument();
    expect(screen.getByText("已购")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "精选速读" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "更多知文" })).not.toBeInTheDocument();
  });

  it("包含公开与付费多篇文章时划分精选速读、付费专栏与更多知文板块", () => {
    const items = [
      makeItem("1", "焦点一"),
      makeItem("2", "焦点二"),
      makeItem("3", "焦点三"),
      makeItem("4", "速读主推"),
      makeItem("5", "速读条目一"),
      makeItem("6", "速读条目二"),
      makeItem("7", "速读条目三"),
      makeItem("8", "付费小册一", { isPaid: true, priceFen: 2900 }),
      makeItem("9", "瀑布流长文一")
    ];

    render(
      <MemoryRouter>
        <PostsSectionedFeed
          items={items}
          estimateHeight={() => 320}
          onPurchased={vi.fn()}
          renderCard={(item) => (
            <article key={item.id}>
              <h3>{item.title}</h3>
            </article>
          )}
        />
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { name: "编辑焦点" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "精选速读" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "付费专栏" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "更多知文" })).toBeInTheDocument();
    expect(screen.getByText("01")).toBeInTheDocument();
    expect(screen.getByText("02")).toBeInTheDocument();
    expect(screen.getByText("03")).toBeInTheDocument();
    expect(screen.getByText("付费 · ¥29")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "瀑布流长文一" })).toBeInTheDocument();
  });

  it("空列表或不足 3 篇时不崩溃并走标准瀑布流回退", () => {
    const { rerender } = render(
      <MemoryRouter>
        <PostsSectionedFeed
          items={[]}
          estimateHeight={() => 320}
          onPurchased={vi.fn()}
          renderCard={(item) => (
            <article key={item.id}>
              <h3>{item.title}</h3>
            </article>
          )}
        />
      </MemoryRouter>
    );
    expect(screen.queryByRole("heading", { name: "编辑焦点" })).not.toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <PostsSectionedFeed
          items={[makeItem("1", "短列表文章")]}
          estimateHeight={() => 320}
          onPurchased={vi.fn()}
          renderCard={(item) => (
            <article key={item.id}>
              <h3>{item.title}</h3>
            </article>
          )}
        />
      </MemoryRouter>
    );

    expect(screen.queryByRole("heading", { name: "编辑焦点" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "短列表文章" })).toBeInTheDocument();
  });
});
