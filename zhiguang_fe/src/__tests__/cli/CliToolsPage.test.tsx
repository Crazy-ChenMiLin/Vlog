import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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

const { default: CliToolsPage } = await import("@/pages/CliToolsPage");

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/cli"]}>
      <CliToolsPage />
    </MemoryRouter>
  );

describe("CliToolsPage CLI 工具", () => {
  it("展示 CLI 安装命令、常用命令与文档入口", () => {
    renderPage();

    expect(screen.getByRole("heading", { name: "CLI 工具" })).toBeInTheDocument();
    expect(screen.getByText("陈米林（chenmilin.xyz）的命令行工具")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "知光 CLI" })).toBeInTheDocument();
    expect(screen.getByText("npm install -g zhiguang-cli")).toBeInTheDocument();
    expect(screen.getByText("Node.js ≥ 18")).toBeInTheDocument();
    expect(screen.getByText("zg publish <文件>")).toBeInTheDocument();
    expect(screen.getByText("zg login")).toBeInTheDocument();

    expect(screen.getByRole("link", { name: "完整文档" })).toHaveAttribute("href", "/developers");
    expect(screen.getByRole("link", { name: "npm" })).toHaveAttribute(
      "href",
      "https://www.npmjs.com/package/zhiguang-cli"
    );
    expect(screen.getByRole("link", { name: "源码" })).toHaveAttribute(
      "href",
      "https://github.com/Crazy-ChenMiLin/Vlog/tree/main/zhiguang_cli"
    );
  });

  it("复制安装命令后给出已复制反馈", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true
    });

    renderPage();

    const copyButton = screen.getByRole("button", { name: "复制 知光 CLI 安装命令" });
    fireEvent.click(copyButton);

    await waitFor(() => expect(copyButton).toHaveTextContent("已复制"));
    expect(writeText).toHaveBeenCalledWith("npm install -g zhiguang-cli");
  });
});
