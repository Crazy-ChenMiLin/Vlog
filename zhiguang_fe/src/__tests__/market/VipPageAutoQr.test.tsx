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
});
