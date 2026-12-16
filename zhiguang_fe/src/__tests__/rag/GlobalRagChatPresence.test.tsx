import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authState = {
  user: null as null | { id: number; nickname?: string },
  tokens: null as null | { accessToken: string },
  isLoading: false,
  reloadUser: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  refresh: vi.fn()
};

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => authState
}));

vi.mock("@/pages/HomePage", () => ({
  default: () => <div>首页页面</div>
}));
vi.mock("@/pages/LearningPage", () => ({
  default: () => <div>打赏页面</div>
}));
vi.mock("@/pages/SitesPage", () => ({
  default: () => <div>站点页面</div>
}));
vi.mock("@/pages/CourseDetailPage", () => ({
  default: () => <div>详情页面</div>
}));
vi.mock("@/pages/VipPage", () => ({
  default: () => <div>VIP页面</div>
}));
vi.mock("@/pages/LoginPage", () => ({
  default: () => <div>登录页面</div>
}));

const { default: App } = await import("@/App");

const renderAt = (initialEntry: string) =>
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <App />
    </MemoryRouter>
  );

describe("GlobalRagChat 全局常显", () => {
  beforeEach(() => {
    authState.user = null;
    authState.tokens = null;
    authState.isLoading = false;
  });

  it.each(["/", "/learn", "/sites", "/post/123", "/vip", "/login"])(
    "在路由 %s 下常显且唯一展示「问小马」悬浮按钮",
    (route) => {
      renderAt(route);
      const buttons = screen.getAllByRole("button", { name: "展开知识问答" });
      expect(buttons).toHaveLength(1);
    }
  );

  it("在登录页未登录提问时给出提示，不残留卡死加载态", async () => {
    const user = userEvent.setup();
    renderAt("/login");

    await user.click(screen.getByRole("button", { name: "展开知识问答" }));
    await user.type(screen.getByLabelText("输入知识库问题"), "什么是 RAG？");
    await user.click(screen.getByRole("button", { name: "发送问题" }));

    expect(screen.getByRole("alert")).toHaveTextContent("请先登录账号后再发起知识问答");
  });

  it("在非登录页未登录提问时收起面板并跳转登录页，同时悬浮按钮仍常显", async () => {
    const user = userEvent.setup();
    renderAt("/sites");

    await user.click(screen.getByRole("button", { name: "展开知识问答" }));
    await user.type(screen.getByLabelText("输入知识库问题"), "Redis 缓存穿透");
    await user.click(screen.getByRole("button", { name: "发送问题" }));

    expect(await screen.findByText("登录页面")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "展开知识问答" })).toBeInTheDocument();
  });
});
