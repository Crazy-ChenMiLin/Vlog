import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RelatedPostsRail from "@/components/detail/RelatedPostsRail";
import { ApiError } from "@/services/apiClient";
import { knowpostService } from "@/services/knowpostService";
import type { FeedItem } from "@/types/knowpost";

vi.mock("@/services/knowpostService", () => ({
  knowpostService: {
    relatedFeed: vi.fn()
  }
}));

const mockedKnowpostService = vi.mocked(knowpostService);

let intersectionCallbacks: IntersectionObserverCallback[] = [];

class MockIntersectionObserver implements IntersectionObserver {
  readonly root: Element | Document | null;
  readonly rootMargin: string;
  readonly thresholds: ReadonlyArray<number>;

  constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    intersectionCallbacks.push(callback);
    this.root = options?.root ?? null;
    this.rootMargin = options?.rootMargin ?? "";
    this.thresholds = Array.isArray(options?.threshold)
      ? options.threshold
      : [options?.threshold ?? 0];
  }

  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
  takeRecords = () => [];
}

const triggerIntersection = async () => {
  await waitFor(() => {
    expect(intersectionCallbacks.length).toBeGreaterThan(0);
  });
  const latest = intersectionCallbacks[intersectionCallbacks.length - 1];
  act(() => {
    latest(
      [{ isIntersecting: true } as IntersectionObserverEntry],
      {} as IntersectionObserver
    );
  });
};

const makeItem = (overrides: Partial<FeedItem> & { id: string; title: string }): FeedItem => ({
  description: "",
  tags: ["Netty"],
  authorNickname: "陈默",
  likeCount: 12,
  ...overrides
});

describe("RelatedPostsRail", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    intersectionCallbacks = [];
    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("渲染 YouTube 式横向卡片、高亮命中标签、标注付费角标且不显示手动加载更多按钮", async () => {
    mockedKnowpostService.relatedFeed.mockResolvedValueOnce({
      items: [
        makeItem({
          id: "1024",
          title: "当前文章自身应被防御性过滤"
        }),
        makeItem({
          id: "1088",
          title: "Netty Reactor 线程模型深度拆解",
          tags: ["Netty", "架构"],
          authorNickname: "周工",
          likeCount: 218,
          coverImage: "https://example.com/cover.png"
        }),
        makeItem({
          id: "1102",
          title: "ByteBuf 池化参数调优",
          tags: ["JVM"],
          authorNickname: "苏醒",
          likeCount: 76,
          isPaid: true
        })
      ],
      nextCursor: null
    });

    render(
      <MemoryRouter>
        <RelatedPostsRail postId="1024" currentTags={["Netty"]} />
      </MemoryRouter>
    );

    expect(await screen.findByText("Netty Reactor 线程模型深度拆解")).toBeInTheDocument();
    expect(screen.queryByText("当前文章自身应被防御性过滤")).not.toBeInTheDocument();
    expect(screen.getByText("付费")).toBeInTheDocument();
    expect(screen.getByText("#Netty")).toBeInTheDocument();
    expect(screen.getByText("已经到底了")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /加载更多/ })).not.toBeInTheDocument();
  });

  it("滚到底部通过 IntersectionObserver 无感加载下一页并展示已经到底了", async () => {
    mockedKnowpostService.relatedFeed
      .mockResolvedValueOnce({
        items: [makeItem({ id: "2001", title: "第一批相关知文" })],
        nextCursor: "batch-1:1"
      })
      .mockResolvedValueOnce({
        items: [makeItem({ id: "2002", title: "第二批续航知文" })],
        nextCursor: null
      });

    render(
      <MemoryRouter>
        <RelatedPostsRail postId="1024" currentTags={["Netty"]} />
      </MemoryRouter>
    );

    expect(await screen.findByTitle("第一批相关知文")).toBeInTheDocument();

    await triggerIntersection();

    expect(await screen.findByTitle("第二批续航知文")).toBeInTheDocument();
    expect(mockedKnowpostService.relatedFeed).toHaveBeenNthCalledWith(
      2,
      "1024",
      10,
      "batch-1:1",
      expect.any(AbortSignal)
    );
    expect(screen.getByText("已经到底了")).toBeInTheDocument();
  });

  it("续拉遇到 HTTP 410 时自动清空游标静默重载首屏", async () => {
    mockedKnowpostService.relatedFeed
      .mockResolvedValueOnce({
        items: [makeItem({ id: "3001", title: "过期前第一批" })],
        nextCursor: "expired-batch:1"
      })
      .mockRejectedValueOnce(new ApiError(410, "推荐已过期", null))
      .mockResolvedValueOnce({
        items: [makeItem({ id: "3002", title: "静默重载后的新批次" })],
        nextCursor: null
      });

    render(
      <MemoryRouter>
        <RelatedPostsRail postId="1024" currentTags={["Netty"]} />
      </MemoryRouter>
    );

    expect(await screen.findByTitle("过期前第一批")).toBeInTheDocument();

    await triggerIntersection();

    expect(await screen.findByTitle("静默重载后的新批次")).toBeInTheDocument();
    expect(mockedKnowpostService.relatedFeed).toHaveBeenLastCalledWith(
      "1024",
      10,
      undefined,
      expect.any(AbortSignal)
    );
  });

  it("首屏加载失败时展示重试按钮，点击可重新加载", async () => {
    mockedKnowpostService.relatedFeed
      .mockRejectedValueOnce(new Error("网络异常"))
      .mockResolvedValueOnce({
        items: [makeItem({ id: "4001", title: "重试恢复后的知文" })],
        nextCursor: null
      });

    render(
      <MemoryRouter>
        <RelatedPostsRail postId="1024" currentTags={["Netty"]} />
      </MemoryRouter>
    );

    const retryBtn = await screen.findByRole("button", { name: "加载失败，点击重试" });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByTitle("重试恢复后的知文")).toBeInTheDocument();
    });
  });
});
