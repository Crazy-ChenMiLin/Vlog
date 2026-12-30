import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatCompactCount,
  formatPaidBadgeText,
  formatPriceLabel,
  resolveCoverTopic,
  splitHeroKickerTags
} from "@/components/cards/cardHelpers";
import {
  computeWaterfallColumns,
  estimateInitialWaterfallColumns
} from "@/components/common/WaterfallLayout";
import type { FeedItem } from "@/types/knowpost";

const mockNavigate = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate
  };
});

const signedInUser = { id: "1001", nickname: "测试用户" };
const authState = {
  user: signedInUser as typeof signedInUser | null,
  tokens: { accessToken: "token-123" } as { accessToken: string } | null,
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

vi.mock("@/features/market/QuickPayModal", () => ({
  default: ({ title, onPaid, postId }: { title: string; postId: string; onPaid: (id: string) => void }) => (
    <div role="dialog" aria-label={`收银台-${title}`}>
      <button type="button" onClick={() => onPaid(postId)}>
        模拟支付完成
      </button>
    </div>
  )
}));

const { default: CourseCard } = await import("@/components/cards/CourseCard");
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

describe("cardHelpers & WaterfallLayout 列数计算", () => {
  it("formatPriceLabel 返回纯金额且 formatPaidBadgeText 统一拼装前缀", () => {
    expect(formatPriceLabel(null)).toBe("");
    expect(formatPriceLabel(undefined)).toBe("");
    expect(formatPriceLabel(1990)).toBe("¥19.90");
    expect(formatPaidBadgeText(false, null)).toBe("付费");
    expect(formatPaidBadgeText(true, undefined)).toBe("已购");
    expect(formatPaidBadgeText(false, 1990)).toBe("付费 · ¥19.90");
    expect(formatPaidBadgeText(true, 900)).toBe("已购 · ¥9");
  });

  it("splitHeroKickerTags 与 resolveCoverTopic 共用一致规则并去重", () => {
    expect(splitHeroKickerTags(["#rag", "大模型"])).toEqual({
      kicker: "RAG",
      remainingTags: ["大模型"]
    });
    expect(resolveCoverTopic(["#rag", "大模型"])).toBe("RAG");
    expect(splitHeroKickerTags(["并发", "架构"])).toEqual({
      kicker: "并发",
      remainingTags: ["架构"]
    });
    expect(splitHeroKickerTags([])).toEqual({
      kicker: "知光",
      remainingTags: []
    });
  });

  it("formatCompactCount 将万级以上数字缩写为简洁读数", () => {
    expect(formatCompactCount(0)).toBe("0");
    expect(formatCompactCount(9999)).toBe("9999");
    expect(formatCompactCount(10000)).toBe("1万");
    expect(formatCompactCount(108708)).toBe("10.9万");
    expect(formatCompactCount(25002)).toBe("2.5万");
    expect(formatCompactCount(1000000)).toBe("100万");
  });

  it("WaterfallLayout 在宽屏断点下使用单处列数阈值（offsetWidth=1400 返回 4 列）", () => {
    expect(computeWaterfallColumns(500)).toBe(1);
    expect(computeWaterfallColumns(760)).toBe(2);
    expect(computeWaterfallColumns(1100)).toBe(3);
    expect(computeWaterfallColumns(1400)).toBe(4);
    expect(estimateInitialWaterfallColumns(1920)).toBe(4);
    expect(estimateInitialWaterfallColumns(1440)).toBe(3);
    expect(estimateInitialWaterfallColumns(600)).toBe(1);
  });
});

describe("PostsSectionedFeed 原创文章板块化视图", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.user = signedInUser;
    authState.tokens = { accessToken: "token-123" };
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

    expect(screen.getByRole("region", { name: "精选推荐" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "编辑焦点" })).not.toBeInTheDocument();
    expect(screen.getAllByText("RAG 最佳实践")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "RAG 最佳实践" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "RAG 概念解析" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "MCP Server 指南" })).toBeInTheDocument();
    expect(screen.queryByText("焦点 01")).not.toBeInTheDocument();
    expect(screen.queryByText("焦点 02")).not.toBeInTheDocument();
    expect(screen.queryByText("焦点 03")).not.toBeInTheDocument();
    expect(screen.getByText("付费 · ¥19")).toBeInTheDocument();
    expect(screen.getByText("已购")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "精选速读" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "更多知文" })).not.toBeInTheDocument();
  });

  it("板块划分互斥且完整覆盖所有文章，并支持购买弹窗与未登录跳登录", async () => {
    const user = userEvent.setup();
    const onPurchased = vi.fn();
    const items = [
      makeItem("1", "焦点一"),
      makeItem("2", "焦点二"),
      makeItem("3", "焦点三"),
      makeItem("4", "速读主推"),
      makeItem("5", "速读条目一"),
      makeItem("6", "速读条目二"),
      makeItem("7", "速读条目三"),
      makeItem("8", "付费小册一", { isPaid: true, priceFen: 2900 }),
      makeItem("9", "付费小册二", { isPaid: true, priceFen: 1900 }),
      makeItem("10", "瀑布流长文一")
    ];

    render(
      <MemoryRouter>
        <PostsSectionedFeed
          items={items}
          estimateHeight={() => 320}
          onPurchased={onPurchased}
          renderCard={(item) => (
            <article key={item.id}>
              <h3>{item.title}</h3>
            </article>
          )}
        />
      </MemoryRouter>
    );

    for (const item of items) {
      expect(screen.getAllByRole("heading", { name: item.title })).toHaveLength(1);
    }

    expect(screen.getByRole("region", { name: "精选推荐" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "编辑焦点" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "焦点一" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "精选速读" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "付费专栏" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "更多知文" })).toBeInTheDocument();
    expect(screen.getByLabelText("推荐第 1 篇")).toHaveTextContent("01");
    expect(screen.getByText("02")).toBeInTheDocument();
    expect(screen.getByText("03")).toBeInTheDocument();
    expect(screen.getByText("付费 · ¥29")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "瀑布流长文一" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "购买《付费小册一》" }));
    expect(screen.getByRole("dialog", { name: "收银台-付费小册一" })).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "模拟支付完成" }));
    expect(onPurchased).toHaveBeenCalledWith("8");
  });

  it("封面加载失败时回退到纯文本主题舞台并保持标题唯一", () => {
    const items = [
      makeItem("1", "首屏焦点文章", { coverImage: "https://cdn.example.com/broken-hero.jpg" }),
      makeItem("2", "次焦点二"),
      makeItem("3", "次焦点三")
    ];

    const { container } = render(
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

    const heroImg = container.querySelector('img[src="https://cdn.example.com/broken-hero.jpg"]');
    expect(heroImg).not.toBeNull();
    expect(heroImg).toHaveAttribute("loading", "eager");
    fireEvent.error(heroImg!);

    expect(container.querySelector('img[src="https://cdn.example.com/broken-hero.jpg"]')).toBeNull();
    expect(screen.getAllByText("首屏焦点文章")).toHaveLength(1);
  });

  it("未登录点击未购付费卡片时跳转登录页", async () => {
    const user = userEvent.setup();
    authState.user = null;
    authState.tokens = null;
    const items = [
      makeItem("1", "焦点一"),
      makeItem("2", "焦点二"),
      makeItem("3", "焦点三"),
      makeItem("4", "付费小册二", { isPaid: true, priceFen: 1900 })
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

    await user.click(screen.getByRole("link", { name: "阅读《付费小册二》" }));
    expect(mockNavigate).toHaveBeenCalledWith("/login", expect.any(Object));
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
    expect(screen.queryByRole("region", { name: "精选推荐" })).not.toBeInTheDocument();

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

    expect(screen.queryByRole("region", { name: "精选推荐" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "短列表文章" })).toBeInTheDocument();
  });
});

describe("CourseCard media 变体与显式字段控制", () => {
  afterEach(() => {
    cleanup();
  });

  it("variant=media 配合 showSummary/showTags=false 隐藏摘要与标签并格式化统计，默认仍保留传入字段", () => {
    const { rerender } = render(
      <MemoryRouter>
        <CourseCard
          id="m1"
          title="媒体网格测试标题"
          summary="测试<em>摘要</em>内容"
          tags={["架构", "前端"]}
          variant="media"
          showSummary={false}
          showTags={false}
          teacher={{ name: "林小满", avatarUrl: "https://cdn.example.com/broken-avatar.png" }}
          stats={{ likes: 108708, views: 25002 }}
          to="/post/m1"
        />
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { name: "媒体网格测试标题" })).toBeInTheDocument();
    expect(screen.queryByText(/摘要/)).not.toBeInTheDocument();
    expect(screen.queryByText("#架构")).not.toBeInTheDocument();
    expect(screen.getByText("10.9万")).toHaveAttribute("title", "108708");
    expect(screen.getByText(/2\.5万/)).toHaveAttribute("title", "25002");

    const avatarImg = screen.getByRole("img", { name: "林小满" });
    fireEvent.error(avatarImg);
    expect(screen.getByText("林")).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <CourseCard
          id="m2"
          title="默认变体测试标题"
          summary="命中<em>关键词</em>说明"
          tags={["架构"]}
          variant="default"
          teacher={{ name: "陈再强" }}
          to="/post/m2"
        />
      </MemoryRouter>
    );

    expect(screen.getByText("关键词").tagName.toLowerCase()).toBe("em");
    expect(screen.getByText("#架构")).toBeInTheDocument();
  });
});
