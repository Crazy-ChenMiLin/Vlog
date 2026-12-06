export type Goods = {
  id: string;
  postId: string;
  sellerId: string;
  priceFen: number | null;
  totalStock: number | null;
  status: "UNLISTED" | "ON_SALE" | "OFF_SALE";
};

export type GoodsApply = {
  id: string;
  goodsId: string;
  requestedPriceFen: number | null;
  requestedTotalStock: number | null;
  applyReason: string | null;
  attachmentUrl: string | null;
  status: "DRAFT" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
  rejectReason: string | null;
};

export type ApplicationRules = { available: boolean; minPriceFen: number; maxPriceFen: number };

export type ApplyForSale = {
  requestedPriceFen: number;
  requestedTotalStock: number | null;
  applyReason: string;
  attachmentUrl: string;
};

export type MarketNotice = {
  id: string;
  postId: string;
  title: string;
  event: "APPROVAL_APPROVED" | "APPROVAL_REJECTED" | "ORDER_PAID";
  remark?: string | null;
};

export type GoodsOrder = {
  orderNo: string;
  goodsId: string;
  amountFen: number;
  status: "PENDING_PAYMENT" | "PAID" | "CLOSED";
  purchaseUrl: string | null;
  purchaseQrCode: string | null;
  expiresAt: string | null;
  hasRight: boolean;
  paymentMessage: string | null;
};
