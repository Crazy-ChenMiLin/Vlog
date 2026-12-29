import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "@/App";
import { exchangeNativeDsh } from "@/features/agentWorkspace/nativeDshEntry";

const auth = vi.hoisted(() => ({ user: null as { id: number; role: string } | null, tokens: null as { accessToken: string } | null, isLoading: false }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/features/agentWorkspace/nativeDshEntry", () => ({ exchangeNativeDsh: vi.fn() }));
vi.mock("@/features/rag/components/GlobalRagChat", () => ({ default: () => null }));
vi.mock("@/components/layout/AppLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => <div data-testid="site-layout">{children}</div> }));
vi.mock("@/pages/LoginPage", () => ({ default: () => <h1>登录入口</h1> }));
vi.mock("@/pages/AgentProjectsPage", () => ({ default: () => <div data-testid="site-layout"><h1>旧工作台</h1></div> }));

const page = () => <MemoryRouter initialEntries={["/my-agent"]}><App /></MemoryRouter>;
beforeEach(() => {
  auth.user = null;
  auth.tokens = null;
  vi.mocked(exchangeNativeDsh).mockReset();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

it("does not exchange tokens for a signed-out visitor", () => {
  vi.stubEnv("VITE_NATIVE_DSH_ENTRY_ENABLED", "true");
  render(page());
  expect(screen.getByRole("heading", { name: "登录入口" })).toBeInTheDocument();
  expect(exchangeNativeDsh).not.toHaveBeenCalled();
});

it("keeps the current page when opt-in is disabled", () => {
  auth.user = { id: 41, role: "USER" };
  auth.tokens = { accessToken: "token-a" };
  vi.stubEnv("VITE_NATIVE_DSH_ENTRY_ENABLED", "false");
  render(page());
  expect(screen.getByRole("heading", { name: "旧工作台" })).toBeInTheDocument();
  expect(exchangeNativeDsh).not.toHaveBeenCalled();
});

it("keeps the layout and does not exchange until credentials are available", () => {
  vi.stubEnv("VITE_NATIVE_DSH_ENTRY_ENABLED", "true");
  auth.user = { id: 41, role: "USER" };
  render(page());
  expect(screen.getByTestId("site-layout")).toContainElement(screen.getByRole("status"));
  expect(exchangeNativeDsh).not.toHaveBeenCalled();
});

it("keeps unprovisioned users on the existing workspace without an error", async () => {
  vi.stubEnv("VITE_NATIVE_DSH_ENTRY_ENABLED", "true");
  auth.user = { id: 42, role: "USER" };
  auth.tokens = { accessToken: "token-unprovisioned" };
  vi.mocked(exchangeNativeDsh).mockResolvedValueOnce({ state: "legacy" });
  render(page());
  const heading = await screen.findByRole("heading", { name: "旧工作台" });
  expect(screen.getByTestId("site-layout")).toContainElement(heading);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(exchangeNativeDsh).toHaveBeenCalledTimes(1);
});

it("starts exchange from the signed-in route and aborts it when switching accounts", async () => {
  vi.stubEnv("VITE_NATIVE_DSH_ENTRY_ENABLED", "true");
  auth.user = { id: 41, role: "USER" };
  auth.tokens = { accessToken: "token-a" };
  let deliver!: (next: Awaited<ReturnType<typeof exchangeNativeDsh>>) => void;
  vi.mocked(exchangeNativeDsh).mockImplementationOnce(() => new Promise(resolve => { deliver = resolve; }))
    .mockRejectedValueOnce(new Error("fixture account B exchange declined"));
  const view = render(page());
  expect(screen.getByRole("status")).toHaveTextContent("正在打开 DSH");
  const firstSignal = vi.mocked(exchangeNativeDsh).mock.calls[0][1];
  expect(firstSignal.aborted).toBe(false);
  auth.user = { id: 42, role: "USER" };
  auth.tokens = { accessToken: "token-b" };
  view.rerender(page());
  expect(firstSignal.aborted).toBe(true);
  expect(exchangeNativeDsh).toHaveBeenLastCalledWith("token-b", expect.any(AbortSignal));
  await act(async () => { deliver({ state: "ready", destination: "/native-dsh/accounts/u41/" }); });
  expect(screen.getByRole("alert")).toHaveTextContent("暂时无法打开 DSH");
  expect(screen.getByRole("button", { name: "重试" })).toBeEnabled();
});

function startProvisioning() {
  vi.useFakeTimers();
  vi.stubEnv("VITE_NATIVE_DSH_ENTRY_ENABLED", "true");
  auth.user = { id: 42, role: "USER" };
  auth.tokens = { accessToken: "token-unprovisioned" };
  return vi.mocked(exchangeNativeDsh);
}

it("polls a pending admission without overlap and stops on capacity until manual retry", async () => {
  const exchange = startProvisioning().mockResolvedValueOnce({ state: "pending" })
    .mockResolvedValueOnce({ state: "capacity" }).mockResolvedValueOnce({ state: "legacy" });
  await act(async () => { render(page()); });
  expect(screen.getByRole("status")).toHaveTextContent("正在开通 DSH");
  await act(async () => { await vi.advanceTimersByTimeAsync(2_999); });
  expect(exchange).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(screen.getByRole("alert")).toHaveTextContent("DSH 开通名额暂满");
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(exchange).toHaveBeenCalledTimes(2);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "重试" })); });
  expect(exchange).toHaveBeenCalledTimes(3);
  expect(screen.getByRole("heading", { name: "旧工作台" })).toBeInTheDocument();
});

it("cancels pending polling when the user opens the legacy workspace", async () => {
  const exchange = startProvisioning().mockResolvedValue({ state: "pending" });
  await act(async () => { render(page()); });
  fireEvent.click(screen.getByRole("button", { name: "使用原工作台" }));
  expect(screen.getByRole("heading", { name: "旧工作台" })).toBeInTheDocument();
  expect(exchange.mock.calls[0][1].aborted).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(exchange).toHaveBeenCalledTimes(1);
});

it("bounds repeated pending results so the user can retry or leave", async () => {
  const exchange = startProvisioning().mockResolvedValue({ state: "pending" });
  await act(async () => { render(page()); });
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(screen.getByRole("alert")).toHaveTextContent("暂时无法打开 DSH");
  expect(exchange).toHaveBeenCalledTimes(20);
  expect(exchange.mock.calls[0][1].aborted).toBe(true);
});
