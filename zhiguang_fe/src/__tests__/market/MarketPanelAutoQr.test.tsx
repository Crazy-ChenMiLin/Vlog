import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import MarketPanel from "@/features/market/MarketPanel";
import { marketService } from "@/services/marketService";
import type { KnowpostDetailResponse } from "@/types/knowpost";

vi.mock("@/services/marketService", () => ({
  marketService: {
    applicationRules: vi.fn(),
    order: vi.fn(),
    readOrder: vi.fn(),
    refresh: vi.fn(),
    apply: vi.fn()
  }
}));

const mockedMarket = vi.mocked(marketService);

const makeDetail = (totalStock: number | null): KnowpostDetailResponse => ({
  id: "101",
  title: "付费知文",
  description: "精选付费内容",
  contentUrl: null,
  canRead: false,
  hasEntitlement: false,
  canApply: false,
  needsPrivateContent: false,
  listing: {
    id: "201",
    postId: "101",
    sellerId: "99",
    priceFen: 1990,
    totalStock,
    status: "ON_SALE"
  },
  applyLine: null,
  images: [],
  tags: [],
  authorNickname: "作者",
  likeCount: 0,
  favoriteCount: 0,
  isTop: false,
  visible: "public",
  type: "image_text"
});

describe("MarketPanel 点开即扫码交互", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedMarket.order.mockResolvedValue({
      orderNo: "3001",
      listingId: "201",
      amountFen: 1990,
      status: "PENDING_PAYMENT",
      purchaseUrl: "https://openapi.alipay.com/gateway.do?mock=1",
      purchaseQrCode: "https://qr.alipay.com/mock-code",
      expiresAt: "2099-01-01T00:00:00Z",
      hasEntitlement: false,
      paymentMessage: null
    });
  });

  it("已登录且无限售库存限制时，点开自动下单并直接显示支付宝付款码", async () => {
    render(
      <MarketPanel
        detail={makeDetail(null)}
        accessToken="token-123"
        returnedOrder={null}
        onLogin={vi.fn()}
        onChanged={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(mockedMarket.order).toHaveBeenCalledTimes(1);
      expect(mockedMarket.order).toHaveBeenCalledWith("201");
    });

    const qrImg = await screen.findByAltText("支付宝付款二维码");
    expect(qrImg).toHaveAttribute("src", "https://qr.alipay.com/mock-code");
    expect(screen.getByText("¥19.90")).toBeInTheDocument();
    expect(screen.queryByText(/请使用支付宝扫码/)).not.toBeInTheDocument();
  });

  it("有限售名额时保持手动点击购买，避免浏览误占库存", () => {
    render(
      <MarketPanel
        detail={makeDetail(10)}
        accessToken="token-123"
        returnedOrder={null}
        onLogin={vi.fn()}
        onChanged={vi.fn()}
      />
    );

    expect(mockedMarket.order).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "购买知文" })).toBeInTheDocument();
  });

  it("未登录游客点开时不自动下单或强制跳登录，展示登录后扫码购买按钮", () => {
    const onLogin = vi.fn();
    render(
      <MarketPanel
        detail={makeDetail(null)}
        accessToken={undefined}
        returnedOrder={null}
        onLogin={onLogin}
        onChanged={vi.fn()}
      />
    );

    expect(mockedMarket.order).not.toHaveBeenCalled();
    expect(onLogin).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "登录后扫码购买" })).toBeInTheDocument();
  });

  it("作者查看刚发布的免费知文时不展示收费申请表单（收费申请统一在商品申请页）", () => {
    const authorDetail: KnowpostDetailResponse = {
      ...makeDetail(null),
      canRead: true,
      canApply: true,
      listing: null,
      applyLine: null,
      hasEntitlement: false
    };
    const { container } = render(
      <MarketPanel
        detail={authorDetail}
        accessToken="token-123"
        returnedOrder={null}
        onLogin={vi.fn()}
        onChanged={vi.fn()}
      />
    );

    expect(container).toBeEmptyDOMElement();
    expect(mockedMarket.applicationRules).not.toHaveBeenCalled();
    expect(screen.queryByText("单篇收费")).not.toBeInTheDocument();
  });

  it("已购买读者保留权益提示", () => {
    const purchasedDetail: KnowpostDetailResponse = {
      ...makeDetail(null),
      canRead: true,
      hasEntitlement: true,
      canApply: false
    };
    render(
      <MarketPanel
        detail={purchasedDetail}
        accessToken="token-123"
        returnedOrder={null}
        onLogin={vi.fn()}
        onChanged={vi.fn()}
      />
    );

    expect(screen.getByText("已购买，可永久阅读。")).toBeInTheDocument();
  });
});
