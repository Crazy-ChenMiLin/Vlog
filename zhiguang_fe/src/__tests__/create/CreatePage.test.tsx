import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

const authState = {
  user: { id: "1001", nickname: "测试用户" },
  tokens: { accessToken: "token-123" },
  isLoading: false,
  logout: vi.fn(),
  refresh: vi.fn()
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

const { default: CreatePage } = await import("@/pages/CreatePage");

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/create"]}>
      <CreatePage />
    </MemoryRouter>
  );

describe("CreatePage 发布图文笔记", () => {
  it("标题与正文带必填红星并可通过标签访问", () => {
    renderPage();

    const title = screen.getByLabelText(/标题/);
    const content = screen.getByLabelText(/正文/);
    expect(title).toHaveAttribute("aria-required", "true");
    expect(content).toHaveAttribute("aria-required", "true");

    const titleLabel = document.querySelector('label[for="note-title"]');
    const contentLabel = document.querySelector('label[for="note-content"]');
    expect(titleLabel).toHaveTextContent("标题*");
    expect(contentLabel).toHaveTextContent("正文*");
    expect(titleLabel?.querySelector('[aria-hidden="true"]')).toHaveTextContent("*");
    expect(contentLabel?.querySelector('[aria-hidden="true"]')).toHaveTextContent("*");
  });

  it("空表单发布时在顶部弹出可关闭的错误提示，并聚焦缺失字段", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole("button", { name: "发布" }));

    const toast = screen.getByRole("alert");
    expect(toast).toHaveTextContent("请填写笔记标题");
    expect(screen.getByLabelText(/标题/)).toHaveFocus();
    expect(screen.queryByText("请填写笔记正文描述")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "关闭提示" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/标题/), "一篇笔记");
    await user.click(screen.getByRole("button", { name: "发布" }));

    expect(screen.getByRole("alert")).toHaveTextContent("请填写笔记正文描述");
    expect(screen.getByLabelText(/正文/)).toHaveFocus();
  });

  it("顶部错误提示 4 秒后自动消失", () => {
    vi.useFakeTimers();
    try {
      renderPage();
      fireEvent.click(screen.getByRole("button", { name: "发布" }));
      expect(screen.getByText("请填写笔记标题")).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(4000);
      });
      expect(screen.queryByText("请填写笔记标题")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
