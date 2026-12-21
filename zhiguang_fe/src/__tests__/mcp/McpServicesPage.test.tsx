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

const mockStatus = (payload: unknown) => {
  vi.stubGlobal(
    "fetch",
    vi.fn((input: unknown) => {
      const url = String(input);
      if (url === "https://mcp.chenmilin.xyz/status") {
        return Promise.resolve({ ok: true, json: async () => payload });
      }
      return Promise.reject(new Error(`unexpected url ${url}`));
    })
  );
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("McpServicesPage MCP 服务", () => {
  it("展示服务目录、接入地址，并用状态接口更新三个服务的在线状态与工具数", async () => {
    mockStatus({
      ok: true,
      mcp: [
        { id: "zhiguang", status: "online", tools: 81 },
        { id: "pmm", status: "online", tools: 20 },
        { id: "magpie-memory", status: "online", tools: null, authRequired: true }
      ]
    });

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
    expect(screen.getAllByText("在线")).toHaveLength(3);
    expect(screen.getByRole("link", { name: "接入文档" })).toHaveAttribute("href", "/developers");
    expect(screen.getByRole("link", { name: "文档" })).toHaveAttribute(
      "href",
      "https://github.com/Crazy-ChenMiLin/Vlog/tree/main/pmm_mcp"
    );
  });

  it("状态接口失败时三个服务都展示状态未知", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("network error"))));

    renderPage();

    expect(await screen.findAllByText("状态未知")).toHaveLength(3);
  });

  it("服务状态为响应异常时保留接入地址并展示响应异常", async () => {
    mockStatus({
      ok: true,
      mcp: [
        { id: "zhiguang", status: "online", tools: 81 },
        { id: "pmm", status: "invalid", tools: 19 },
        { id: "magpie-memory", status: "online", tools: null }
      ]
    });

    renderPage();

    expect(await screen.findByText("81 个")).toBeInTheDocument();
    expect(await screen.findByText("响应异常")).toBeInTheDocument();
    expect(screen.queryByText("20 个")).not.toBeInTheDocument();
    expect(screen.getAllByText("在线")).toHaveLength(2);
  });

  it("在线但未返回工具数时工具数留空回退", async () => {
    mockStatus({
      ok: true,
      mcp: [
        { id: "zhiguang", status: "online", tools: null },
        { id: "pmm", status: "online", tools: 20 },
        { id: "magpie-memory", status: "online", tools: null }
      ]
    });

    renderPage();

    expect(await screen.findByText("20 个")).toBeInTheDocument();
    expect(screen.getAllByText("在线")).toHaveLength(3);
    expect(screen.queryByText("响应异常")).not.toBeInTheDocument();
    expect(screen.getAllByText("-").length).toBeGreaterThanOrEqual(1);
  });

  it("单个服务超时只影响该服务", async () => {
    mockStatus({
      ok: true,
      mcp: [
        { id: "zhiguang", status: "online", tools: 81 },
        { id: "pmm", status: "timeout", tools: null },
        { id: "magpie-memory", status: "online", tools: null }
      ]
    });

    renderPage();

    expect(await screen.findByText("81 个")).toBeInTheDocument();
    expect(await screen.findByText("检测超时")).toBeInTheDocument();
    expect(screen.getAllByText("在线")).toHaveLength(2);
  });
});
