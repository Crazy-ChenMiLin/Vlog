import type { ApprovalTone } from "./applicationStatus";
import type { MyOrder } from "@/types/market";

export const ORDER_LABELS: Record<string, string> = {
  PENDING_PAYMENT: "待支付",
  PAID: "已支付",
  CLOSED: "已关闭"
};

export const orderTone = (status: string): ApprovalTone => {
  if (status === "PAID") return "good";
  if (status === "CLOSED") return "bad";
  return "pending";
};

export const hasValidPayLink = (
  order: Pick<MyOrder, "status" | "purchaseUrl" | "expiresAt">,
  nowMs = Date.now()
): boolean => {
  if (order.status !== "PENDING_PAYMENT" || !order.purchaseUrl) return false;
  if (!order.expiresAt) return true;
  const expiresMs = Date.parse(order.expiresAt);
  return !Number.isNaN(expiresMs) && expiresMs > nowMs;
};

export const hasValidPayQr = (
  order: Pick<MyOrder, "status" | "purchaseQrCode" | "expiresAt">,
  nowMs = Date.now()
): boolean => hasValidPayLink({ ...order, purchaseUrl: order.purchaseQrCode }, nowMs);

export const canContinuePay = (
  order: Pick<MyOrder, "status" | "hasEntitlement" | "listingStatus">
): boolean => {
  return order.status === "PENDING_PAYMENT" && !order.hasEntitlement && order.listingStatus === "ON_SALE";
};
