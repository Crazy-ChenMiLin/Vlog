import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const authState = {
  user: { id: "1001", nickname: "测试用户" },
  tokens: { accessToken: "token-123" },
  isLoading: false,
  logout: vi.fn()
};

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => authState
}));

vi.mock("@/services/marketService", () => ({
  marketService: {
    pendingApplicationCount: vi.fn().mockResolvedValue({ count: 0 }),
    noticeStatus: vi.fn().mockResolvedValue({ unreadCount: 0, lastReadId: "0" })
  }
}));

const { default: DeveloperDocsPage } = await import("@/pages/DeveloperDocsPage");

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/developers"]}>
      <DeveloperDocsPage />
    </MemoryRouter>
  );

describe("DeveloperDocsPage 开发者文档（CLI / MCP）", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("同时展示 CLI 与 MCP 入口、CLI 命令和 MCP 工具目录", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: true, tools: 80 })
      })
    );

    renderPage();

    expect(screen.getByRole("heading", { level: 1, name: "开发者文档" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "在终端里阅读、发布与管理文章" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "接进 AI 客户端" })).toBeInTheDocument();
    expect(screen.getAllByText("https://mcp.chenmilin.xyz/mcp").length).toBeGreaterThan(0);
    expect(screen.getAllByText("npm install -g zhiguang-cli").length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { level: 2, name: /安装与登录/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: /发布文章/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: /常用命令/ })).toBeInTheDocument();
    expect(screen.getAllByText("zg login").length).toBeGreaterThan(0);
    expect(screen.getAllByText("zg send-code").length).toBeGreaterThan(0);
    expect(screen.getAllByText("zg register").length).toBeGreaterThan(0);
    expect(screen.getAllByText("zg feed").length).toBeGreaterThan(0);
    expect(screen.getAllByText("zg search <关键词>").length).toBeGreaterThan(0);
    expect(screen.getAllByText("zg markdown <文章ID>").length).toBeGreaterThan(0);
    expect(screen.getAllByText("zg news").length).toBeGreaterThan(0);
    expect(screen.getAllByText("zg directory").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/zg publish article\.md/).length).toBeGreaterThan(0);
    expect(screen.getAllByText("search_posts").length).toBeGreaterThan(0);
    expect(screen.getAllByText("get_site_directory").length).toBeGreaterThan(0);

    const apiDocsLinks = screen.getAllByRole("link", { name: /API 接口文档/ });
    expect(apiDocsLinks.some(link => link.getAttribute("href") === "/developers/api")).toBe(true);
    const openapiLinks = screen.getAllByRole("link", { name: /OpenAPI JSON/ });
    expect(openapiLinks.some(link => link.getAttribute("href") === "/openapi.json")).toBe(true);
    const cliNpmLinks = screen.getAllByRole("link", { name: /CLI npm 包/ });
    expect(cliNpmLinks.some(link => link.getAttribute("href") === "https://www.npmjs.com/package/zhiguang-cli")).toBe(true);
    const cliSourceLinks = screen.getAllByRole("link", { name: /CLI 源码与 README/ });
    expect(cliSourceLinks.some(link => link.getAttribute("href") === "https://github.com/Crazy-ChenMiLin/Vlog/tree/main/zhiguang_cli")).toBe(true);

    await waitFor(() => {
      expect(screen.getByText("服务在线 · 80 个工具")).toBeInTheDocument();
    });
  });

  it("健康检查失败时仍展示文档并降级状态提示", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));

    renderPage();

    expect(screen.getByRole("heading", { level: 2, name: /快速开始/ })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("服务状态暂时不可用")).toBeInTheDocument();
    });
  });
});
