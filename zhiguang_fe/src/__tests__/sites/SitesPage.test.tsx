import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

const siteListMock = vi.hoisted(() => vi.fn());
const statusMock = vi.hoisted(() => vi.fn());
vi.mock("@/services/siteService", () => ({
  siteService: { list: siteListMock }
}));
vi.mock("@/services/statusService", () => ({
  fetchServicesStatus: statusMock
}));

const { default: SitesPage } = await import("@/pages/SitesPage");

type MockSite = {
  id: string;
  name: string;
  domain: string;
  url: string;
  icon: string;
  category: string;
  categoryLabel: string;
  status: string;
  statusText: string;
  description: string;
};

const SITES: MockSite[] = [
  {
    id: "job",
    name: "Get Jobs · 求职投递助手",
    domain: "job.chenmilin.xyz",
    url: "https://job.chenmilin.xyz",
    icon: "💼",
    category: "tools",
    categoryLabel: "求职工具",
    status: "online",
    statusText: "在线运行",
    description: "自动化求职投递工作台"
  },
  {
    id: "ai",
    name: "ChenMiLin AI 助手",
    domain: "ai.chenmilin.xyz",
    url: "https://ai.chenmilin.xyz",
    icon: "🤖",
    category: "ai",
    categoryLabel: "人工智能",
    status: "online",
    statusText: "在线运行",
    description: "大模型智能对话平台"
  },
  {
    id: "openlist",
    name: "OpenList 云盘共享",
    domain: "openlist.chenmilin.xyz",
    url: "https://openlist.chenmilin.xyz",
    icon: "📂",
    category: "cloud",
    categoryLabel: "云盘存储",
    status: "online",
    statusText: "在线运行",
    description: "公开文件共享中心"
  }
];

const CATEGORY_DEFS = [
  { key: "all", label: "全部站点", icon: "🌐" },
  { key: "cloud", label: "云盘存储", icon: "📂" },
  { key: "ai", label: "AI 助手", icon: "🤖" },
  { key: "tools", label: "办公与工具", icon: "🛠️" },
  { key: "portal", label: "博客与主页", icon: "🏠" },
  { key: "service", label: "系统服务", icon: "⚙️" }
];

const matches = (site: MockSite, keyword: string) =>
  [site.id, site.name, site.domain, site.description, site.categoryLabel].some((value) =>
    value.toLowerCase().includes(keyword)
  );

beforeEach(() => {
  statusMock.mockReset();
  statusMock.mockResolvedValue({
    ok: true,
    mcp: [],
    sites: SITES.map((site) => ({ id: site.id, status: "online" }))
  });
  siteListMock.mockReset();
  siteListMock.mockImplementation(
    async ({ q = "", category = "all" }: { q?: string; category?: string } = {}) => {
      const keyword = q.trim().toLowerCase();
      const queryMatched = SITES.filter((site) => !keyword || matches(site, keyword));
      const categories = CATEGORY_DEFS.map((cat) => ({
        ...cat,
        count:
          cat.key === "all"
            ? queryMatched.length
            : queryMatched.filter((site) => site.category === cat.key).length
      }));
      const items =
        category === "all"
          ? queryMatched
          : queryMatched.filter((site) => site.category === category);
      return { categories, items, total: items.length };
    }
  );
});

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/sites"]}>
      <SitesPage />
    </MemoryRouter>
  );

describe("SitesPage 站点导航", () => {
  it("展示分类卡片及数量，并展示站点链接", async () => {
    renderPage();

    expect(await screen.findByText("job.chenmilin.xyz")).toBeInTheDocument();
    expect(screen.queryByText("站长生态站点与服务")).not.toBeInTheDocument();

    const allCategory = screen.getByRole("button", { name: /全部站点/ });
    expect(allCategory).toHaveTextContent("3");
    expect(screen.getByRole("button", { name: /云盘存储/ })).toHaveTextContent("1");
    expect(screen.getByRole("button", { name: /AI 助手/ })).toHaveTextContent("1");

    const links = screen.getAllByRole("link", { name: /访问站点/ });
    expect(links.some((link) => link.getAttribute("href") === "https://job.chenmilin.xyz")).toBe(true);
    expect(await screen.findAllByText("在线运行")).toHaveLength(3);
  });

  it("按状态接口区分在线、超时与无法访问", async () => {
    statusMock.mockResolvedValue({
      ok: true,
      mcp: [],
      sites: [
        { id: "job", status: "online" },
        { id: "ai", status: "timeout" },
        { id: "openlist", status: "offline" }
      ]
    });

    renderPage();

    expect(await screen.findByText("在线运行")).toBeInTheDocument();
    expect(screen.getByText("检测超时")).toBeInTheDocument();
    expect(screen.getByText("无法访问")).toBeInTheDocument();
  });

  it("状态接口失败时非当前站点显示状态未知", async () => {
    statusMock.mockRejectedValue(new Error("status unavailable"));

    renderPage();

    expect(await screen.findByText("job.chenmilin.xyz")).toBeInTheDocument();
    expect(await screen.findAllByText("状态未知")).toHaveLength(3);
  });

  it("点击分类卡片会按分类重新查询", async () => {
    renderPage();
    await screen.findByText("job.chenmilin.xyz");

    fireEvent.click(screen.getByRole("button", { name: /云盘存储/ }));

    await waitFor(() =>
      expect(siteListMock).toHaveBeenLastCalledWith(
        { q: "", category: "cloud" },
        expect.any(AbortSignal)
      )
    );
    expect(await screen.findByText("openlist.chenmilin.xyz")).toBeInTheDocument();
    expect(screen.queryByText("job.chenmilin.xyz")).not.toBeInTheDocument();
  });

  it("支持搜索关键词并在无结果时给出空状态", async () => {
    renderPage();
    await screen.findByText("job.chenmilin.xyz");

    const searchInput = screen.getByLabelText("搜索站点");
    fireEvent.change(searchInput, { target: { value: "AI" } });

    await waitFor(
      () =>
        expect(siteListMock).toHaveBeenLastCalledWith(
          { q: "AI", category: "all" },
          expect.any(AbortSignal)
        ),
      { timeout: 1500 }
    );
    expect(await screen.findByText("ai.chenmilin.xyz")).toBeInTheDocument();
    expect(screen.queryByText("job.chenmilin.xyz")).not.toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: "不存在" } });
    expect(await screen.findByText("没有找到匹配的站点", {}, { timeout: 1500 })).toBeInTheDocument();
  });
});
