import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const loginMock = vi.fn();

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    login: (...args: unknown[]) => loginMock(...args),
    isLoading: false,
    user: null
  })
}));

vi.mock("@/services/authService", () => ({
  authService: {
    getOAuthProviders: vi.fn().mockResolvedValue({ providers: [] }),
    getGitHubLoginUrl: vi.fn(),
    getCampusLoginUrl: vi.fn(),
    getOAuthLoginUrl: vi.fn()
  }
}));

const { default: LoginPage } = await import("@/pages/LoginPage");

const renderLogin = () =>
  render(
    <MemoryRouter initialEntries={["/login"]}>
      <LoginPage />
    </MemoryRouter>
  );

describe("LoginPage 浮动标签与自动填充交互", () => {
  beforeEach(() => {
    loginMock.mockReset().mockResolvedValue(undefined);
  });

  it("初始空态下按钮禁用且输入框带空格 placeholder 兜底", () => {
    renderLogin();
    const emailInput = screen.getByLabelText("邮箱");
    const passwordInput = screen.getByLabelText("密码");
    const submitBtn = screen.getByRole("button", { name: "登录" });

    expect(emailInput).toHaveAttribute("placeholder", " ");
    expect(passwordInput).toHaveAttribute("placeholder", " ");
    expect(submitBtn).toBeDisabled();
  });

  it("手动输入启用登录按钮，清空后恢复禁用", async () => {
    const user = userEvent.setup();
    renderLogin();

    const emailInput = screen.getByLabelText("邮箱");
    const passwordInput = screen.getByLabelText("密码");
    const submitBtn = screen.getByRole("button", { name: "登录" });

    await user.type(emailInput, "user@example.com");
    await user.type(passwordInput, "Secret123");
    expect(submitBtn).toBeEnabled();

    await user.clear(emailInput);
    expect(submitBtn).toBeDisabled();
  });

  it("浏览器自动填充触发 autofillStart 后立即解锁登录按钮，autofillCancel 后回退禁用", () => {
    renderLogin();

    const emailInput = screen.getByLabelText("邮箱");
    const passwordInput = screen.getByLabelText("密码");
    const submitBtn = screen.getByRole("button", { name: "登录" });

    const dispatchAnimationStart = (el: HTMLElement, animationName: string, value?: string) => {
      // 真实浏览器先填充值再触发 autofill 动画
      if (value !== undefined) fireEvent.change(el, { target: { value } });
      const ev = new Event("animationstart", { bubbles: true });
      Object.defineProperty(ev, "animationName", { value: animationName });
      fireEvent(el, ev);
    };

    expect(submitBtn).toBeDisabled();

    // 空输入上触发 autofill 动画不应解锁（浏览器会对空框误触发）
    dispatchAnimationStart(emailInput, "_autofillStart_test");
    dispatchAnimationStart(passwordInput, "_autofillStart_test");
    expect(submitBtn).toBeDisabled();

    dispatchAnimationStart(emailInput, "_autofillStart_test", "user@example.com");
    dispatchAnimationStart(passwordInput, "_autofillStart_test", "Secret123");
    expect(submitBtn).toBeEnabled();

    // 真实浏览器 cancel 时字段已被清空
    dispatchAnimationStart(emailInput, "_autofillCancel_test", "");
    dispatchAnimationStart(passwordInput, "_autofillCancel_test", "");
    expect(submitBtn).toBeDisabled();
  });
});
