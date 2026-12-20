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

const { default: AppLayout } = await import("@/components/layout/AppLayout");
const { default: MainHeader } = await import("@/components/layout/MainHeader");
const { default: AuthStatus } = await import("@/features/auth/AuthStatus");

describe("顶部全局操作栏常显（用户 / GitHub / API 文档 / CLI · MCP 文档 / 反馈）", () => {
  it("未传 header 的 AppLayout 页面也渲染 GitHub、API 文档、反馈与用户入口", () => {
    render(
      <MemoryRouter>
        <AppLayout variant="cardless">
          <div>商品申请内容</div>
        </AppLayout>
      </MemoryRouter>
    );

    expect(screen.getByRole("link", { name: "在新标签页打开知光的 GitHub 仓库" })).toHaveAttribute(
      "href",
      "https://github.com/Crazy-ChenMiLin/Vlog"
    );
    expect(screen.getByRole("link", { name: "打开 API 接口文档" })).toHaveAttribute(
      "href",
      "/developers/api"
    );
    expect(screen.getByRole("link", { name: "打开开发者文档（CLI / MCP）" })).toHaveAttribute(
      "href",
      "/developers"
    );
    expect(screen.getByRole("link", { name: "反馈与建议" })).toHaveAttribute("href", "/feedback");
    expect(screen.getByRole("button", { name: "VIP" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /测试用户/ })).toBeInTheDocument();
  });

  it("MainHeader 正常渲染 GitHub、API 文档、反馈与用户入口", () => {
    render(
      <MemoryRouter>
        <AppLayout header={<MainHeader headline="测试页" rightSlot={<AuthStatus />} />}>
          <div>内容</div>
        </AppLayout>
      </MemoryRouter>
    );

    expect(screen.getByRole("link", { name: "在新标签页打开知光的 GitHub 仓库" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "打开 API 接口文档" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "打开开发者文档（CLI / MCP）" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "反馈与建议" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /测试用户/ })).toBeInTheDocument();
  });
});
