import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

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

const { default: ApiDocsPage } = await import("@/pages/ApiDocsPage");

describe("ApiDocsPage API 接口文档", () => {
  it("在站点布局内嵌 Swagger UI，并保留导航与工具栏入口", () => {
    render(
      <MemoryRouter initialEntries={["/developers/api"]}>
        <ApiDocsPage />
      </MemoryRouter>
    );

    const frame = screen.getByTitle("知光 API 接口文档（Swagger UI）");
    expect(frame).toHaveAttribute("src", "/swagger-ui/index.html?embed=1");

    expect(screen.getByRole("link", { name: "知识广场" })).toBeInTheDocument();
    expect(screen.getByText(/已识别站点登录态/)).toBeInTheDocument();

    const rawJsonLinks = screen.getAllByRole("link", { name: /原始 JSON/ });
    expect(rawJsonLinks.some(link => link.getAttribute("href") === "/openapi.json")).toBe(true);

    const docsLinks = screen.getAllByRole("link", { name: /CLI \/ MCP 开发者文档/ });
    expect(docsLinks.some(link => link.getAttribute("href") === "/developers")).toBe(true);
  });
});
