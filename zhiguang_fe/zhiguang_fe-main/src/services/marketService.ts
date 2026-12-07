import { apiFetch } from "./apiClient";
import type {
  ApplicationLine,
  ApplicationRules,
  ApplyForSale,
  MarketListing,
  MarketNotice,
  MarketOrder,
  MyApplicationsPage,
  MyOrdersPage,
  MyWork
} from "@/types/market";

const orderPath = (orderNo: string) => "/api/v1/market/order-lines/" + encodeURIComponent(orderNo);

export const marketService = {
  applicationRules: (signal?: AbortSignal) =>
    apiFetch<ApplicationRules>("/api/v1/market/application-rules", { signal }),
  nextNotice: (after: string, signal: AbortSignal) =>
    apiFetch<MarketNotice[]>(`/api/v1/market/notices?after=${encodeURIComponent(after)}`, { signal }),
  apply: (postId: string, body: ApplyForSale) =>
    apiFetch<ApplicationLine>(`/api/v1/knowposts/${postId}/apply-lines`, {
      method: "POST",
      body
    }),
  order: (listingId: string) =>
    apiFetch<MarketOrder>(`/api/v1/market/listings/${listingId}/order-lines`, { method: "POST" }),
  readOrder: (orderNo: string, signal?: AbortSignal) =>
    apiFetch<MarketOrder>(orderPath(orderNo), { signal }),
  refresh: (orderNo: string, signal?: AbortSignal) =>
    apiFetch<MarketOrder>(orderPath(orderNo) + "/refresh", { method: "POST", signal }),
  myWorks: (signal?: AbortSignal) =>
    apiFetch<MyWork[]>("/api/v1/market/my-works", { signal }),

  pendingApplicationCount: (signal?: AbortSignal) =>
    apiFetch<{ count: number }>("/api/v1/market/my-applications/pending-count", { signal }),

  myApplications: (
    params: {
      approvalStatus?: string;
      listingStatus?: string;
      keyword?: string;
      page?: number;
      size?: number;
    },
    signal?: AbortSignal
  ) => {
    const query = new URLSearchParams();
    if (params.approvalStatus) query.set("approvalStatus", params.approvalStatus);
    if (params.listingStatus) query.set("listingStatus", params.listingStatus);
    if (params.keyword?.trim()) query.set("keyword", params.keyword.trim());
    if (params.page) query.set("page", String(params.page));
    if (params.size) query.set("size", String(params.size));
    const suffix = query.toString();
    return apiFetch<MyApplicationsPage>(
      "/api/v1/market/my-applications" + (suffix ? `?${suffix}` : ""),
      { signal }
    );
  },

  myOrders: (
    params: {
      status?: string;
      keyword?: string;
      page?: number;
      size?: number;
    },
    signal?: AbortSignal
  ) => {
    const query = new URLSearchParams();
    if (params.status) query.set("status", params.status);
    if (params.keyword?.trim()) query.set("keyword", params.keyword.trim());
    if (params.page) query.set("page", String(params.page));
    if (params.size) query.set("size", String(params.size));
    const suffix = query.toString();
    return apiFetch<MyOrdersPage>(
      "/api/v1/market/my-orders" + (suffix ? `?${suffix}` : ""),
      { signal }
    );
  },

  changeStatus: (listingId: string, status: "ON_SALE" | "OFF_SALE") =>
    apiFetch<Pick<MarketListing, "id" | "postId" | "status"> & { updatedAt: string }>(
      `/api/v1/market/listings/${listingId}/status`,
      { method: "PATCH", body: { status } }
    )
};
