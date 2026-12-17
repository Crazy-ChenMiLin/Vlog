import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CourseCard from "@/components/cards/CourseCard";
import { knowpostService } from "@/services/knowpostService";
import { marketService } from "@/services/marketService";

const authState: { user: { id: number; nickname: string } | null; tokens: { accessToken: string } | null } = {
  user: { id: 1001, nickname: "测试买家" },
  tokens: { accessToken: "token-123" }
};

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => authState
}));

vi.mock("@/services/knowpostService", () => ({
  knowpostService: {
    detail: vi.fn()
  }
}));

vi.mock("@/services/marketService", () => ({
  marketService: {
    order: vi.fn(),
    readOrder: vi.fn(),
    refresh: vi.fn()
  }
}));

const mockedKnowpost = vi.mocked(knowpostService);
const mockedMarket = vi.mocked(marketService);

const pendingOrder = {
  orderNo: "3001",
  listingId: "201",
  amountFen: 1990,
  status: "PENDING_PAYMENT" as const,
  purchaseUrl: "https://openapi.alipay.com/gateway.do?mock=1",
  purchaseQrCode: "https://qr.alipay.com/mock-code",
  expiresAt: "2099-01-01T00:00:00Z",
  hasEntitlement: false,
  paymentMessage: null
};

const renderCard = () =>
  render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route
          path="/"
          element={
            <CourseCard
              id="101"
              title="付费知文"
              summary="摘要"
              tags={["架构"]}
              isPaid
              priceFen={1990}
              hasEntitlement={false}
              teacher={{ name: "陈老师" }}
              to="/post/101"
            />
          }
        />
        <Route path="/post/101" element={<div>DETAIL_PAGE</div>} />
        <Route path="/login" element={<div>LOGIN_PAGE</div>} />
      </Routes>
    </MemoryRouter>
  );

describe("CourseCard 列表页快速收银台", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.user = { id: 1001, nickname: "测试买家" };
    authState.tokens = { accessToken: "token-123" };
    mockedKnowpost.detail.mockResolvedValue({
      id: "101",
      title: "付费知文",
      description: "摘要",
      contentUrl: null,
      canRead: false,
      hasEntitlement: false,
      canApply: false,
      needsPrivateContent: false,
      listing: { id: "201", postId: "101", sellerId: "99", priceFen: 1990, totalStock: null, status: "ON_SALE" },
      applyLine: null,
      images: [],
      tags: [],
      authorNickname: "陈老师",
      authorId: "99",
      likeCount: 0,
      favoriteCount: 0,
      isTop: false,
      visible: "public",
      type: "image_text"
    });
    mockedMarket.order.mockResolvedValue(pendingOrder);
    mockedMarket.readOrder.mockResolvedValue(pendingOrder);
    mockedMarket.refresh.mockResolvedValue({
      ...pendingOrder,
      status: "PAID",
      hasEntitlement: true
    });
  });

  it("点击付费卡片直接弹出收银台，不进入详情页", async () => {
    const user = userEvent.setup();
    renderCard();

    await user.click(screen.getByRole("link", { name: "扫码购买《付费知文》" }));

    expect(await screen.findByRole("dialog", { name: "扫码支付" })).toBeInTheDocument();
    await waitFor(() => {
      expect(mockedKnowpost.detail).toHaveBeenCalledWith("101", "token-123");
      expect(mockedMarket.order).toHaveBeenCalledWith("201");
    });
    expect(await screen.findByAltText("支付宝付款二维码")).toHaveAttribute(
      "src",
      "https://qr.alipay.com/mock-code"
    );
    expect(screen.getByText("¥19.90")).toBeInTheDocument();
    expect(screen.queryByText("DETAIL_PAGE")).not.toBeInTheDocument();
  });

  it("确认支付成功后展示支付成功与开始阅读入口", async () => {
    const user = userEvent.setup();
    renderCard();

    await user.click(screen.getByRole("button", { name: "购买《付费知文》" }));
    await screen.findByAltText("支付宝付款二维码");
    await user.click(screen.getByRole("button", { name: "确认支付" }));

    await waitFor(() => expect(mockedMarket.refresh).toHaveBeenCalledWith("3001"));
    expect(await screen.findByText("支付成功")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "开始阅读" })).toBeInTheDocument();
    expect(screen.getByText("已购 · ¥19.90")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "开始阅读" }));
    expect(await screen.findByText("DETAIL_PAGE")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "扫码支付" })).not.toBeInTheDocument();
  });

  it("回到页面自动核对支付结果，并自动返回知文", async () => {
    const user = userEvent.setup();
    renderCard();

    await user.click(screen.getByRole("button", { name: "购买《付费知文》" }));
    await screen.findByAltText("支付宝付款二维码");

    // 模拟从支付宝返回页面（触发 focus）：无需点「确认支付」或手动刷新
    window.dispatchEvent(new Event("focus"));

    expect(await screen.findByText("支付成功", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(await screen.findByText("DETAIL_PAGE", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "扫码支付" })).not.toBeInTheDocument();
  });

  it("未登录点击付费卡片跳转登录页", async () => {
    authState.user = null;
    authState.tokens = null;
    const user = userEvent.setup();
    renderCard();

    await user.click(screen.getByRole("link", { name: "扫码购买《付费知文》" }));

    expect(await screen.findByText("LOGIN_PAGE")).toBeInTheDocument();
    expect(mockedMarket.order).not.toHaveBeenCalled();
  });
});
