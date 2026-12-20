import { render, screen } from "@testing-library/react";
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

const { default: McpServicesPage } = await import("@/pages/McpServicesPage");

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/mcp"]}>
      <McpServicesPage />
    </MemoryRouter>
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("McpServicesPage MCP 服务", () => {
  it("展示服务目录、接入地址，并用 /health 更新在线状态与工具数", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: unknown) => {
        const url = String(input);
        if (url === "https://mcp.chenmilin.xyz/health") {
          return Promise.resolve({
            ok: true,
            json: async () => ({ ok: true, service: "zhiguang-mcp", tools: 81 })
          });
        }
        if (url === "https://pmm-mcp.chenmilin.xyz/health") {
          return Promise.resolve({
            ok: true,
            json: async () => ({ ok: true, service: "pmm-mcp", tools: 20 })
          });
        }
        return Promise.reject(new Error(`unexpected url ${url}`));
      })
    );

    renderPage();

    expect(screen.getByRole("heading", { name: "MCP 服务" })).toBeInTheDocument();
    expect(screen.getByText("陈米林（chenmilin.xyz）的远程 MCP 服务")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "知光 MCP" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "PMM MCP" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Magpie Memory" })).toBeInTheDocument();

    expect(screen.getByText("https://mcp.chenmilin.xyz/mcp")).toBeInTheDocument();
    expect(screen.getByText("https://pmm-mcp.chenmilin.xyz/mcp")).toBeInTheDocument();
    expect(screen.getByText("https://api.chenmilin.xyz/mcp/magpie/memory")).toBeInTheDocument();
    expect(screen.getByText("记忆读写")).toBeInTheDocument();

    expect(await screen.findByText("81 个")).toBeInTheDocument();
    expect(await screen.findByText("20 个")).toBeInTheDocument();
    expect(screen.getAllByText("在线")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "接入文档" })).toHaveAttribute("href", "/developers");
    expect(screen.getByRole("link", { name: "文档" })).toHaveAttribute(
      "href",
      "https://github.com/Crazy-ChenMiLin/Vlog/tree/main/pmm_mcp"
    );
  });

  it("健康检查失败时展示状态未知", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("network error"))));

    renderPage();

    expect(await screen.findAllByText("状态未知")).toHaveLength(2);
  });

  it("服务名或工具数与约定不符时该服务不显示在线", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: unknown) => {
        const url = String(input);
        if (url === "https://mcp.chenmilin.xyz/health") {
          return Promise.resolve({
            ok: true,
            json: async () => ({ ok: true, service: "zhiguang-mcp", tools: 81 })
          });
        }
        if (url === "https://pmm-mcp.chenmilin.xyz/health") {
          return Promise.resolve({
            ok: true,
            json: async () => ({ ok: true, service: "pmm-mcp", tools: 19 })
          });
        }
        return Promise.reject(new Error(`unexpected url ${url}`));
      })
    );

    renderPage();

    expect(await screen.findByText("81 个")).toBeInTheDocument();
    expect(await screen.findByText("响应异常")).toBeInTheDocument();
    expect(screen.queryByText("20 个")).not.toBeInTheDocument();
    expect(screen.getAllByText("在线")).toHaveLength(1);
  });

  it("知光 /health 仅返回 ok 时仍显示在线，工具数留空", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: unknown) => {
        const url = String(input);
        if (url === "https://mcp.chenmilin.xyz/health") {
          return Promise.resolve({ ok: true, json: async () => ({ ok: true }) });
        }
        if (url === "https://pmm-mcp.chenmilin.xyz/health") {
          return Promise.resolve({
            ok: true,
            json: async () => ({ ok: true, service: "pmm-mcp", tools: 20 })
          });
        }
        return Promise.reject(new Error(`unexpected url ${url}`));
      })
    );

    renderPage();

    expect(await screen.findByText("20 个")).toBeInTheDocument();
    expect(screen.getAllByText("在线")).toHaveLength(2);
    expect(screen.queryByText("响应异常")).not.toBeInTheDocument();
  });

  it("单个健康检查超时只影响该服务", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: unknown) => {
        const url = String(input);
        if (url === "https://mcp.chenmilin.xyz/health") {
          return Promise.resolve({
            ok: true,
            json: async () => ({ ok: true, service: "zhiguang-mcp", tools: 81 })
          });
        }
        return Promise.reject(new DOMException("aborted", "AbortError"));
      })
    );

    renderPage();

    expect(await screen.findByText("81 个")).toBeInTheDocument();
    expect(await screen.findByText("检测超时")).toBeInTheDocument();
    expect(screen.getAllByText("在线")).toHaveLength(1);
  });
});
