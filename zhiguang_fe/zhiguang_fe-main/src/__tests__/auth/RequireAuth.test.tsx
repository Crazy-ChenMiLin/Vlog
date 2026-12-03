import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authState = { user: null as null | { id: number }, isLoading: false };
vi.mock("@/context/AuthContext", () => ({
  useAuth: () => authState
}));

const { default: RequireAuth } = await import("@/components/RequireAuth");

const renderGuard = () =>
  render(
    <MemoryRouter initialEntries={["/create"]}>
      <Routes>
        <Route
          path="/create"
          element={
            <RequireAuth>
              <div>创作页</div>
            </RequireAuth>
          }
        />
        <Route path="/login" element={<div>登录页</div>} />
      </Routes>
    </MemoryRouter>
  );

describe("RequireAuth", () => {
  beforeEach(() => {
    authState.user = null;
    authState.isLoading = false;
  });

  it("未登录时跳转登录页", async () => {
    renderGuard();
    expect(await screen.findByText("登录页")).toBeInTheDocument();
  });

  it("已登录时渲染子内容", () => {
    authState.user = { id: 1 };
    renderGuard();
    expect(screen.getByText("创作页")).toBeInTheDocument();
  });

  it("加载中不闪跳", () => {
    authState.isLoading = true;
    renderGuard();
    expect(screen.queryByText("登录页")).not.toBeInTheDocument();
    expect(screen.getByText("加载中...")).toBeInTheDocument();
  });
});
