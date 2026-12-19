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

describe("DeveloperDocsPage 开发者文档", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("展示 MCP 接入信息、工具目录与接口文档入口", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: true, tools: 80 })
      })
    );

    renderPage();

    expect(
      screen.getByRole("heading", { level: 2, name: /用 MCP 把知光接进你的 AI 客户端/ })
    ).toBeInTheDocument();
    expect(screen.getAllByText("https://mcp.chenmilin.xyz/mcp").length).toBeGreaterThan(0);
    expect(screen.getAllByText("search_posts").length).toBeGreaterThan(0);
    expect(screen.getAllByText("get_site_directory").length).toBeGreaterThan(0);

    const apiDocsLinks = screen.getAllByRole("link", { name: /API 接口文档/ });
    expect(apiDocsLinks.some(link => link.getAttribute("href") === "/developers/api")).toBe(true);
    const openapiLinks = screen.getAllByRole("link", { name: /OpenAPI JSON/ });
    expect(openapiLinks.some(link => link.getAttribute("href") === "/openapi.json")).toBe(true);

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
