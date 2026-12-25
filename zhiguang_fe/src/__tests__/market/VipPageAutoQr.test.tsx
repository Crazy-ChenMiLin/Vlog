import { StrictMode, type ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import VipPage from "@/pages/VipPage";
import { apiFetch } from "@/services/apiClient";

vi.mock("@/components/layout/AppLayout", () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>
}));
let accessToken = "test";
vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "1" }, tokens: { accessToken }, isLoading: false })
}));
vi.mock("@/services/apiClient", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/apiClient")>()),
  apiFetch: vi.fn()
}));

const qrUrl = "https://example.com/payment-qr.png";
const pending = {
  decision: "PURCHASE_REQUIRED",
  capability_status: "ENABLED",
  purchase_qr_code: qrUrl
};

function renderVip() {
  return render(<StrictMode><MemoryRouter><VipPage /></MemoryRouter></StrictMode>);
}

beforeEach(() => {
  accessToken = "test";
  vi.mocked(apiFetch).mockReset();
});

describe("VIP 页内付款二维码", () => {
  it("未付款时默认展示二维码，并在图片失败时显示备用入口", async () => {
    vi.mocked(apiFetch).mockResolvedValue(pending);
    renderVip();
    const image = await screen.findByRole("img", { name: "支付宝付款二维码" });
    expect(image).toHaveAttribute("src", qrUrl);
    expect(screen.queryByRole("link", { name: "打开扫码入口" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "刷新购买状态" })).not.toBeInTheDocument();

    fireEvent.error(image);
    expect(screen.getByRole("link", { name: "打开扫码入口" })).toHaveAttribute("href", qrUrl);
  });

  it("手动核对后重新尝试同一个失败的二维码地址", async () => {
    vi.mocked(apiFetch).mockResolvedValue(pending);
    renderVip();
    fireEvent.error(await screen.findByRole("img", { name: "支付宝付款二维码" }));
    expect(screen.getByRole("link", { name: "打开扫码入口" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "已完成支付，核对权益" }));
    expect(await screen.findByRole("img", { name: "支付宝付款二维码" })).toHaveAttribute("src", qrUrl);
    expect(screen.queryByRole("link", { name: "打开扫码入口" })).not.toBeInTheDocument();
  });

  it("令牌更换时取消旧查询，旧结果不能覆盖状态或解锁新查询", async () => {
    vi.mocked(apiFetch).mockResolvedValue(pending);
    const { rerender } = renderVip();
    const button = await screen.findByRole("button", { name: "已完成支付，核对权益" });
    let resolveOld!: (value: typeof pending) => void;
    let resolveNew!: (value: typeof pending) => void;
    const oldRequest = new Promise<typeof pending>(resolve => { resolveOld = resolve; });
    const newRequest = new Promise<typeof pending>(resolve => { resolveNew = resolve; });
    const fetch = vi.mocked(apiFetch);
    fetch.mockImplementationOnce(async () => oldRequest).mockImplementationOnce(async () => newRequest);
    fireEvent.click(button);
    const oldSignal = fetch.mock.lastCall?.[1]?.signal;

    accessToken = "renewed";
    rerender(<StrictMode><MemoryRouter><VipPage /></MemoryRouter></StrictMode>);
    expect(oldSignal?.aborted).toBe(true);
    expect(fetch.mock.lastCall?.[1]?.accessToken).toBe("renewed");
    await act(async () => resolveOld({ ...pending, decision: "ALLOW" }));
    expect(screen.queryByRole("heading", { name: "你已经是知光 VIP" })).not.toBeInTheDocument();
    expect(screen.getByText("正在查询购买状态…")).toBeInTheDocument();
    await act(async () => resolveNew(pending));
    expect(screen.getByRole("button", { name: "已完成支付，核对权益" })).toBeEnabled();
  });

  it("后台核对进行中时仍可手动核对并取代旧请求", async () => {
    vi.mocked(apiFetch).mockResolvedValue(pending);
    renderVip();
    const button = await screen.findByRole("button", { name: "已完成支付，核对权益" });
    const fetch = vi.mocked(apiFetch);
    let resolveBackground!: (value: typeof pending) => void;
    let resolveManual!: (value: typeof pending) => void;
    const background = new Promise<typeof pending>(resolve => { resolveBackground = resolve; });
    const manual = new Promise<typeof pending>(resolve => { resolveManual = resolve; });
    fetch.mockImplementationOnce(async () => background).mockImplementationOnce(async () => manual);
    const callsBefore = fetch.mock.calls.length;

    act(() => { window.dispatchEvent(new Event("focus")); });
    await waitFor(() => expect(fetch.mock.calls.length).toBeGreaterThan(callsBefore));
    const backgroundSignal = fetch.mock.lastCall?.[1]?.signal;
    expect(button).toBeEnabled();

    fireEvent.click(button);
    expect(await screen.findByRole("button", { name: "核对中…" })).toBeDisabled();
    expect(backgroundSignal?.aborted).toBe(true);

    await act(async () => resolveBackground({ ...pending, decision: "ALLOW" }));
    expect(screen.queryByRole("heading", { name: "你已经是知光 VIP" })).not.toBeInTheDocument();
    await act(async () => resolveManual(pending));
    expect(screen.getByRole("button", { name: "已完成支付，核对权益" })).toBeEnabled();
  });

  it("从后台回到页面时立即刷新购买状态", async () => {
    vi.mocked(apiFetch).mockResolvedValue(pending);
    renderVip();
    await screen.findByRole("img", { name: "支付宝付款二维码" });
    const fetch = vi.mocked(apiFetch);
    const before = fetch.mock.calls.length;
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");

    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(fetch.mock.calls.length).toBe(before);

    visibility.mockReturnValue("visible");
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    await waitFor(() => expect(fetch.mock.calls.length).toBeGreaterThan(before));
    visibility.mockRestore();
  });

  it("已开通时不展示二维码", async () => {
    vi.mocked(apiFetch).mockResolvedValue({ ...pending, decision: "ALLOW" });
    renderVip();
    expect(await screen.findByRole("heading", { name: "你已经是知光 VIP" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "支付宝付款二维码" })).not.toBeInTheDocument();
  });

  it("首次查询失败时提供页内重试，重试成功后展示二维码", async () => {
    vi.mocked(apiFetch).mockRejectedValue(new Error("network"));
    renderVip();
    expect(await screen.findByRole("alert")).toHaveTextContent("购买状态暂时无法查询。");

    vi.mocked(apiFetch).mockResolvedValue(pending);
    fireEvent.click(screen.getByRole("button", { name: "重新查询" }));
    expect(await screen.findByRole("img", { name: "支付宝付款二维码" })).toHaveAttribute("src", qrUrl);
  });

  it("手动核对期间按钮禁用并显示核对中，完成后展示最新结果", async () => {
    vi.mocked(apiFetch).mockResolvedValue(pending);
    renderVip();
    const button = await screen.findByRole("button", { name: "已完成支付，核对权益" });
    let resolveCheck!: (value: typeof pending) => void;
    const nextCheck = new Promise<typeof pending>((resolve) => {
      resolveCheck = resolve;
    });
    vi.mocked(apiFetch).mockImplementationOnce(async () => nextCheck);

    fireEvent.click(button);
    const checking = await screen.findByRole("button", { name: "核对中…" });
    expect(checking).toBeDisabled();

    resolveCheck({ ...pending, decision: "ALLOW" });
    expect(await screen.findByRole("heading", { name: "你已经是知光 VIP" })).toBeInTheDocument();
  });

  it("支持 base64 PNG 二维码图片", async () => {
    const dataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
    vi.mocked(apiFetch).mockResolvedValue({ ...pending, purchase_qr_code: dataUrl });
    renderVip();
    expect(await screen.findByRole("img", { name: "支付宝付款二维码" })).toHaveAttribute("src", dataUrl);
  });

  it.each(["javascript:alert(1)", "data:image/svg+xml;base64,PHN2Zy8+"])("忽略不支持的二维码地址 %s", async (url) => {
    vi.mocked(apiFetch).mockResolvedValue({ ...pending, purchase_qr_code: url });
    renderVip();
    expect(await screen.findByText("暂时没有获取到购买入口，请稍后再试。")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "支付宝付款二维码" })).not.toBeInTheDocument();
  });
});
