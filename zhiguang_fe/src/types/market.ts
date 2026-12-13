export type MarketListing = {
  id: string;
  postId: string;
  sellerId: string;
  priceFen: number | null;
  totalStock: number | null;
  status: "UNLISTED" | "ON_SALE" | "OFF_SALE";
};

export type ApplicationLine = {
  id: string;
  listingId: string;
  requestedPriceFen: number;
  requestedTotalStock: number | null;
  applyReason: string | null;
  attachmentUrl: string | null;
  status: "PENDING_NOTIFY" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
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
  createdAt?: string | null;
};

export type MarketNoticePage = {
  items: MarketNotice[];
  total: number;
  unreadCount: number;
  lastReadId: string;
  page: number;
  size: number;
};

export type MarketNoticeStatus = {
  unreadCount: number;
  lastReadId: string;
};

export type MarketOrder = {
  orderNo: string;
  listingId: string;
  amountFen: number;
  status: "PENDING_PAYMENT" | "PAID" | "CLOSED";
  purchaseUrl: string | null;
  purchaseQrCode: string | null;
  expiresAt: string | null;
  hasEntitlement: boolean;
  paymentMessage: string | null;
};

export type MyApplication = {
  id: string;
  listingId: string;
  postId: string;
  title: string;
  requestedPriceFen: number;
  requestedTotalStock: number | null;
  approvalStatus: "PENDING_NOTIFY" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
  approvalStatusLabel: string;
  rejectReason: string | null;
  listingStatus: "UNLISTED" | "ON_SALE" | "OFF_SALE";
  listingStatusLabel: string;
  finalPriceFen: number | null;
  createdAt: string;
  updatedAt: string;
};

export type MyApplicationsPage = {
  items: MyApplication[];
  total: number;
  page: number;
  size: number;
};

export type MyWork = {
  postId: string;
  title: string;
  visible: string;
  publishTime: string | null;
  listingStatus: "UNLISTED" | "ON_SALE" | "OFF_SALE" | null;
  listingStatusLabel: string | null;
  priceFen: number | null;
  approvalStatus: "PENDING_NOTIFY" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED" | null;
  approvalStatusLabel: string | null;
  rejectReason: string | null;
  requestedPriceFen: number | null;
  canApply: boolean;
  soldCount: number;
  revenueFen: number;
};

export type MyWorkPage = {
  items: MyWork[];
  total: number;
  page: number;
  size: number;
};

export type MyOrder = {
  id: string;
  orderNo: string;
  listingId: string;
  postId: string;
  title: string;
  sellerId: string;
  sellerNickname: string | null;
  amountFen: number;
  status: "PENDING_PAYMENT" | "PAID" | "CLOSED";
  statusLabel: string;
  purchaseUrl: string | null;
  purchaseQrCode: string | null;
  alipayTradeNo: string | null;
  expiresAt: string | null;
  paidAt: string | null;
  createdAt: string;
  hasEntitlement: boolean;
  listingStatus: "UNLISTED" | "ON_SALE" | "OFF_SALE" | null;
};

export type MyOrdersPage = {
  items: MyOrder[];
  total: number;
  page: number;
  size: number;
  paidCount: number;
  purchasedCount: number;
  paidTotalFen: number;
};
