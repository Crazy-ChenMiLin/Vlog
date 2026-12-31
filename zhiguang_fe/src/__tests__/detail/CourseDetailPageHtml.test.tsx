import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { knowpostService } from "@/services/knowpostService";

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "1001", nickname: "测试用户" },
    tokens: { accessToken: "token-123" },
    isLoading: false,
    logout: vi.fn(),
    refresh: vi.fn()
  })
}));

vi.mock("@/services/marketService", () => ({
  marketService: {
    pendingApplicationCount: vi.fn().mockResolvedValue({ count: 0 }),
    noticeStatus: vi.fn().mockResolvedValue({ unreadCount: 0, lastReadId: "0" })
  }
}));

vi.mock("@/services/knowpostService", () => ({
  knowpostService: {
    detail: vi.fn()
  }
}));

vi.mock("@/components/common/LikeFavBar", () => ({
  default: () => <div data-testid="like-fav-bar" />
}));

vi.mock("@/components/common/FollowButton", () => ({
  default: () => <button type="button">关注</button>
}));

vi.mock("@/components/common/CommentSection", () => ({
  default: () => <div data-testid="comment-section" />
}));

vi.mock("@/features/market/MarketPanel", () => ({
  default: () => null
}));

const mockedKnowpost = vi.mocked(knowpostService);
const { default: CourseDetailPage } = await import("@/pages/CourseDetailPage");

const renderDetail = () =>
  render(
    <MemoryRouter initialEntries={["/post/890421"]}>
      <Routes>
        <Route path="/post/:id" element={<CourseDetailPage />} />
      </Routes>
    </MemoryRouter>
  );

describe("CourseDetailPage 交互网页渲染", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn()
      }))
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("interactive_html 知文在沙箱中展示并隐藏 AI 问答面板", async () => {
    mockedKnowpost.detail.mockResolvedValue({
      id: "890421",
      title: "知光推荐评分模型",
      description: "实时拖拽滑块模拟推荐权重",
      contentUrl: "https://cdn.example.com/posts/890421/content.html",
      images: [],
      tags: ["推荐算法"],
      authorNickname: "ChenMiLin",
      authorId: "1001",
      likeCount: 10,
      favoriteCount: 5,
      isTop: false,
      visible: "public",
      type: "interactive_html",
      publishTime: "2026-12-31T04:00:00Z",
      canRead: true
    });
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response("<!doctype html><html><body><h2>实时评分</h2></body></html>", { status: 200 })
    ) as unknown as typeof fetch;

    renderDetail();

    const iframe = await screen.findByTitle("知光推荐评分模型");
    expect(iframe.getAttribute("sandbox")).toBe("allow-scripts");
    expect(iframe.getAttribute("srcdoc")).toContain("实时评分");
    expect(screen.getByText("交互网页")).toBeInTheDocument();
    expect(screen.queryByLabelText("知文问答")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "打开知文问答" })).not.toBeInTheDocument();
  });

  it("普通 image_text 知文继续按 Markdown 展示并保留 AI 问答入口", async () => {
    mockedKnowpost.detail.mockResolvedValue({
      id: "890421",
      title: "普通图文笔记",
      description: "",
      contentUrl: "https://cdn.example.com/posts/890421/content.md",
      images: [],
      tags: ["笔记"],
      authorNickname: "ChenMiLin",
      authorId: "1001",
      likeCount: 3,
      favoriteCount: 1,
      isTop: false,
      visible: "public",
      type: "image_text",
      publishTime: "2026-12-31T04:00:00Z",
      canRead: true
    });
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response("## Markdown 正文段落", { status: 200 })
    ) as unknown as typeof fetch;

    renderDetail();

    await waitFor(() => expect(screen.getByText("Markdown 正文段落")).toBeInTheDocument());
    expect(screen.getByLabelText("知文问答")).toBeInTheDocument();
  });

  it("交互网页正文加载失败时展示降级提示且不暴露原始 HTML 直链", async () => {
    mockedKnowpost.detail.mockResolvedValue({
      id: "890422",
      title: "加载失败的交互页",
      description: "",
      contentUrl: "https://cdn.example.com/posts/890422/content.html",
      images: [],
      tags: [],
      authorNickname: "ChenMiLin",
      authorId: "1001",
      likeCount: 0,
      favoriteCount: 0,
      isTop: false,
      visible: "public",
      type: "interactive_html",
      publishTime: "2026-12-31T04:00:00Z",
      canRead: true
    });
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("network down")) as unknown as typeof fetch;

    renderDetail();

    await waitFor(() =>
      expect(screen.getByText("正文暂时无法加载，可能为非公开内容或网络受限。")).toBeInTheDocument()
    );
    expect(screen.queryByRole("link", { name: "查看原文" })).not.toBeInTheDocument();
  });

  it("兼容 type=image_text 但 contentUrl 为 .html 的知文，并从 SEO description 中剥离脚本", async () => {
    mockedKnowpost.detail.mockResolvedValue({
      id: "890423",
      title: "兼容历史 HTML 链接",
      description: "",
      contentUrl: "https://cdn.example.com/posts/890423/content.html?sig=1",
      images: [],
      tags: [],
      authorNickname: "ChenMiLin",
      authorId: "1001",
      likeCount: 1,
      favoriteCount: 0,
      isTop: false,
      visible: "public",
      type: "image_text",
      publishTime: "2026-12-31T04:00:00Z",
      canRead: true
    });
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        "<!doctype html><html><head><style>body{color:red}</style></head><body><h1>系统流转</h1><script>var secretToken=123;</script></body></html>",
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    renderDetail();

    const iframe = await screen.findByTitle("兼容历史 HTML 链接");
    expect(iframe.getAttribute("sandbox")).toBe("allow-scripts");
    await waitFor(() => {
      const metaDesc = document.querySelector('meta[name="description"]')?.getAttribute("content") ?? "";
      expect(metaDesc).toContain("系统流转");
      expect(metaDesc).not.toContain("secretToken");
      expect(metaDesc).not.toContain("color:red");
    });
  });
});
