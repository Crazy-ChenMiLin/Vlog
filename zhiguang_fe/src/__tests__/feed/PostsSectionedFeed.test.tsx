import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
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

describe("PostsSectionedFeed 原创文章板块化视图", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("至少 3 篇文章时渲染编辑焦点 Bento 布局与更多知文区，并保留付费标签", () => {
    const items = [
      makeItem("1", "RAG 最佳实践", { isTop: true }),
      makeItem("2", "RAG 概念解析", { isPaid: true, priceFen: 1900, hasEntitlement: false }),
      makeItem("3", "MCP Server 指南", { isPaid: true, priceFen: 900, hasEntitlement: true }),
      makeItem("4", "并查集排查手册")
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
    expect(screen.getByRole("heading", { name: "RAG 最佳实践" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "RAG 概念解析" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "MCP Server 指南" })).toBeInTheDocument();
    expect(screen.getByText("付费 · ¥19")).toBeInTheDocument();
    expect(screen.getByText("已购 · ¥9")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "更多知文" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "并查集排查手册" })).toBeInTheDocument();
  });

  it("不足 3 篇文章时直接回退标准卡片列表", () => {
    const items = [makeItem("1", "短列表文章")];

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

    expect(screen.queryByRole("heading", { name: "编辑焦点" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "短列表文章" })).toBeInTheDocument();
  });
});
