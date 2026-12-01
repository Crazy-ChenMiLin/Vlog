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
  status: "PENDING_NOTIFY" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
  rejectReason: string | null;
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
