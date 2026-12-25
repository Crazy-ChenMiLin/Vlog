import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import MyOrdersPage from "@/pages/MyOrdersPage";
import { marketService } from "@/services/marketService";

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "1001", nickname: "测试买家" },
    tokens: { accessToken: "token-123" }
  })
}));

vi.mock("@/services/marketService", () => ({
  marketService: {
    pendingApplicationCount: vi.fn(),
    myOrders: vi.fn(),
    order: vi.fn(),
    refresh: vi.fn()
  }
}));

const mockedMarket = vi.mocked(marketService);

describe("MyOrdersPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedMarket.pendingApplicationCount.mockResolvedValue({ count: 0 });
  });

  it("展示已支付与待支付订单，并支持确认支付后更新为已支付", async () => {
    mockedMarket.myOrders
      .mockResolvedValueOnce({
        items: [
          {
            id: "1",
            orderNo: "10001",
            listingId: "201",
            postId: "301",
            title: "深入理解分布式事务",
            sellerId: "501",
            sellerNickname: "张老师",
            amountFen: 1990,
            status: "PAID",
            statusLabel: "已支付",
            purchaseUrl: null,
            purchaseQrCode: null,
            alipayTradeNo: "20261207001",
            expiresAt: null,
            paidAt: "2026-12-07T08:00:00Z",
            createdAt: "2026-12-07T07:55:00Z",
            hasEntitlement: true,
            listingStatus: "ON_SALE"
          },
          {
            id: "2",
            orderNo: "10002",
            listingId: "202",
            postId: "302",
            title: "Redis 源码精讲",
            sellerId: "502",
            sellerNickname: "李老师",
            amountFen: 990,
            status: "PENDING_PAYMENT",
            statusLabel: "待支付",
            purchaseUrl: null,
            purchaseQrCode: null,
            alipayTradeNo: null,
            expiresAt: null,
            paidAt: null,
            createdAt: "2026-12-07T08:10:00Z",
            hasEntitlement: false,
            listingStatus: "ON_SALE"
          }
        ],
        total: 2,
        page: 1,
        size: 20,
        paidCount: 1,
        purchasedCount: 1,
        paidTotalFen: 1290
      })
      .mockResolvedValueOnce({
        items: [
          {
            id: "2",
            orderNo: "10002",
            listingId: "202",
            postId: "302",
            title: "Redis 源码精讲",
            sellerId: "502",
            sellerNickname: "李老师",
            amountFen: 990,
            status: "PAID",
            statusLabel: "已支付",
            purchaseUrl: null,
            purchaseQrCode: null,
            alipayTradeNo: "20261207002",
            expiresAt: null,
            paidAt: "2026-12-07T08:12:00Z",
            createdAt: "2026-12-07T08:10:00Z",
            hasEntitlement: true,
            listingStatus: "ON_SALE"
          }
        ],
        total: 1,
        page: 1,
        size: 20,
        paidCount: 1,
        purchasedCount: 1,
        paidTotalFen: 1290
      });

    mockedMarket.refresh.mockResolvedValueOnce({
      orderNo: "10002",
      listingId: "202",
      amountFen: 990,
      status: "PAID",
      purchaseUrl: null,
      purchaseQrCode: null,
      expiresAt: null,
      hasEntitlement: true,
      paymentMessage: null
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/orders"]}>
        <MyOrdersPage />
      </MemoryRouter>
    );

    expect(await screen.findByText("深入理解分布式事务")).toBeInTheDocument();
    expect(screen.getByText("Redis 源码精讲")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "阅读知文" })).toHaveAttribute("href", "/post/301");
    expect(screen.getByRole("button", { name: "继续支付" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "确认支付" }));

    await waitFor(() => {
      expect(mockedMarket.refresh).toHaveBeenCalledWith("10002");
    });
    expect(await screen.findByText("《Redis 源码精讲》付款已确认，可随时永久阅读")).toBeInTheDocument();
  });

  it("在独立收银台直接显示付款码，返回或取消后恢复订单列表", async () => {
    const showModal = vi.fn(function (this: HTMLDialogElement) { this.setAttribute("open", ""); });
    const close = vi.fn(function (this: HTMLDialogElement) { this.removeAttribute("open"); });
    const proto = HTMLDialogElement.prototype;
    const saved = Object.getOwnPropertyDescriptors(proto);
    Object.defineProperties(proto, {
      showModal: { configurable: true, value: showModal },
      close: { configurable: true, value: close }
    });
    try {
      mockedMarket.myOrders.mockResolvedValue({
        items: [{
          id: "2", orderNo: "10002", listingId: "202", postId: "302", title: "付费知文",
          sellerId: "502", sellerNickname: "李老师", amountFen: 100,
          status: "PENDING_PAYMENT", statusLabel: "待支付", hasEntitlement: false,
          purchaseUrl: "https://example.com/pay", purchaseQrCode: "https://example.com/qr.png",
          alipayTradeNo: null, expiresAt: null, paidAt: null, createdAt: "2026-12-07T08:10:00Z", listingStatus: "ON_SALE"
        }],
        total: 1, page: 1, size: 20, paidCount: 0, purchasedCount: 0, paidTotalFen: 0
      });
      const user = userEvent.setup();
      const { unmount } = render(<MemoryRouter><MyOrdersPage /></MemoryRouter>);
      try {
        const pay = await screen.findByRole("button", { name: "去支付" });
        const table = screen.getByRole("table", { name: "我的订单列表" });
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        await user.click(pay);
        const checkout = screen.getByRole("dialog", { name: "扫码支付" });
        expect(showModal).toHaveBeenCalledTimes(1);
        expect(checkout).not.toContainElement(table);
        expect(within(checkout).getByRole("img", { name: "支付宝付款二维码" })).toBeInTheDocument();
        expect(document.body.style.overflow).toBe("hidden");
        const back = within(checkout).getByRole("button", { name: "返回订单" });
        expect(back).toHaveFocus();
        await user.click(back);
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(table).toBeInTheDocument();
        expect(pay).toHaveFocus();
        expect(document.body.style.overflow).toBe("");
        await user.click(pay);
        fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(close).toHaveBeenCalledTimes(2);
      } finally {
        unmount();
      }
    } finally {
      for (const key of ["showModal", "close"] as const) {
        if (saved[key]) Object.defineProperty(proto, key, saved[key]);
        else Reflect.deleteProperty(proto, key);
      }
    }
  });

  it("支持按状态筛选与关键词搜索", async () => {
    mockedMarket.myOrders.mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      size: 20,
      paidCount: 0,
      purchasedCount: 0,
      paidTotalFen: 0
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/orders"]}>
        <MyOrdersPage />
      </MemoryRouter>
    );

    expect(await screen.findByText("还没有购买记录")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("订单状态"), "PAID");
    await waitFor(() => {
      expect(mockedMarket.myOrders).toHaveBeenLastCalledWith(
        { status: "PAID", keyword: "", page: 1, size: 20 },
        expect.any(AbortSignal)
      );
    });

    await user.type(screen.getByLabelText("按知文标题或订单号搜索"), "Redis");
    await user.click(screen.getByRole("button", { name: "搜索" }));
    await waitFor(() => {
      expect(mockedMarket.myOrders).toHaveBeenLastCalledWith(
        { status: "PAID", keyword: "Redis", page: 1, size: 20 },
        expect.any(AbortSignal)
      );
    });
  });
});
