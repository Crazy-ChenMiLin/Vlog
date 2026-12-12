import { describe, expect, it } from "vitest";
import { ORDER_LABELS, canContinuePay, hasValidPayLink, orderTone } from "@/features/market/orderStatus";

describe("订单状态与支付动作", () => {
  it("订单状态有中文标签且映射到对应的色板", () => {
    expect(ORDER_LABELS.PENDING_PAYMENT).toBe("待支付");
    expect(ORDER_LABELS.PAID).toBe("已支付");
    expect(ORDER_LABELS.CLOSED).toBe("已关闭");
    expect(orderTone("PAID")).toBe("good");
    expect(orderTone("CLOSED")).toBe("bad");
    expect(orderTone("PENDING_PAYMENT")).toBe("pending");
  });

  it("仅待支付且未过期的支付链接判定为有效", () => {
    const now = Date.parse("2026-12-07T10:00:00Z");
    expect(
      hasValidPayLink(
        {
          status: "PENDING_PAYMENT",
          purchaseUrl: "https://pay.example.com/1",
          expiresAt: "2026-12-07T10:15:00Z"
        },
        now
      )
    ).toBe(true);
    expect(
      hasValidPayLink(
        {
          status: "PENDING_PAYMENT",
          purchaseUrl: "https://pay.example.com/1",
          expiresAt: "2026-12-07T09:59:00Z"
        },
        now
      )
    ).toBe(false);
    expect(
      hasValidPayLink(
        {
          status: "PAID",
          purchaseUrl: "https://pay.example.com/1",
          expiresAt: "2026-12-07T10:15:00Z"
        },
        now
      )
    ).toBe(false);
  });

  it("仅待支付、无权益且商品在售时允许继续发起支付", () => {
    expect(canContinuePay({ status: "PENDING_PAYMENT", hasEntitlement: false, listingStatus: "ON_SALE" })).toBe(true);
    expect(canContinuePay({ status: "PENDING_PAYMENT", hasEntitlement: false, listingStatus: "OFF_SALE" })).toBe(false);
    expect(canContinuePay({ status: "PENDING_PAYMENT", hasEntitlement: true, listingStatus: "ON_SALE" })).toBe(false);
    expect(canContinuePay({ status: "PAID", hasEntitlement: true, listingStatus: "ON_SALE" })).toBe(false);
  });
});
