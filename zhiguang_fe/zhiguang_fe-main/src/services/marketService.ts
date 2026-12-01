import { apiFetch } from "./apiClient";
import type { ApplicationLine, MarketListing, MarketOrder } from "@/types/market";

const orderPath = (orderNo: string) => "/api/v1/market/order-lines/" + encodeURIComponent(orderNo);

export const marketService = {
  apply: (postId: string, requestedPriceFen: number, requestedTotalStock: number | null) =>
    apiFetch<ApplicationLine>(`/api/v1/knowposts/${postId}/apply-lines`, {
      method: "POST",
      body: { requestedPriceFen, requestedTotalStock }
    }),
  order: (listingId: string) =>
    apiFetch<MarketOrder>(`/api/v1/market/listings/${listingId}/order-lines`, { method: "POST" }),
  readOrder: (orderNo: string, signal?: AbortSignal) =>
    apiFetch<MarketOrder>(orderPath(orderNo), { signal }),
  refresh: (orderNo: string, signal?: AbortSignal) =>
    apiFetch<MarketOrder>(orderPath(orderNo) + "/refresh", { method: "POST", signal }),
  changeStatus: (listingId: string, status: "ON_SALE" | "OFF_SALE") =>
    apiFetch<Pick<MarketListing, "id" | "postId" | "status"> & { updatedAt: string }>(
      `/api/v1/market/listings/${listingId}/status`,
      { method: "PATCH", body: { status } }
    )
};
