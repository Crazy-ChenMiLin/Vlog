import { StrictMode, type ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import VipPage from "@/pages/VipPage";
import { apiFetch } from "@/services/apiClient";

vi.mock("@/components/layout/AppLayout", () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>
}));
vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "1" }, tokens: { accessToken: "test" }, isLoading: false })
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

  it("已开通时不展示二维码", async () => {
    vi.mocked(apiFetch).mockResolvedValue({ ...pending, decision: "ALLOW" });
    renderVip();
    expect(await screen.findByRole("heading", { name: "你已经是知光 VIP" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "支付宝付款二维码" })).not.toBeInTheDocument();
  });

  it("首次查询失败时提供页内重试，重试成功后展示二维码", async () => {
    vi.mocked(apiFetch).mockRejectedValue(new Error("network"));
    renderVip();
    expect(await screen.findByRole("alert")).toHaveTextContent("购买状态暂时无法查询，请稍后重试。");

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

  it("支持 data:image 二维码图片", async () => {
    const dataUrl = "data:image/svg+xml;utf8,%3Csvg%20xmlns='http://www.w3.org/2000/svg'/%3E";
    vi.mocked(apiFetch).mockResolvedValue({ ...pending, purchase_qr_code: dataUrl });
    renderVip();
    expect(await screen.findByRole("img", { name: "支付宝付款二维码" })).toHaveAttribute("src", dataUrl);
  });

  it("忽略非安全二维码地址", async () => {
    vi.mocked(apiFetch).mockResolvedValue({ ...pending, purchase_qr_code: "javascript:alert(1)" });
    renderVip();
    expect(await screen.findByText("暂时没有获取到购买入口，请稍后再试。")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "支付宝付款二维码" })).not.toBeInTheDocument();
  });
});
