import { apiFetch } from "./apiClient";
import type {
  ApplicationLine,
  ApplicationRules,
  ApplyForSale,
  MarketListing,
  MarketNotice,
  MarketNoticePage,
  MarketNoticeStatus,
  MarketOrder,
  MyApplicationsPage,
  MyOrdersPage,
  MyWork,
  MyWorkPage
} from "@/types/market";

const orderPath = (orderNo: string) => "/api/v1/market/order-lines/" + encodeURIComponent(orderNo);

export const marketService = {
  applicationRules: (signal?: AbortSignal) =>
    apiFetch<ApplicationRules>("/api/v1/market/application-rules", { signal }),
  nextNotice: (after: string, signal: AbortSignal) =>
    apiFetch<MarketNotice[]>(`/api/v1/market/notice-reads?after=${encodeURIComponent(after)}`, { signal }),
  noticesPage: (
    params: {
      page?: number;
      size?: number;
      event?: string;
      unreadOnly?: boolean;
      keyword?: string;
    } = {},
    signal?: AbortSignal
  ) => {
    const query = new URLSearchParams();
    if (params.page) query.set("page", String(params.page));
    if (params.size) query.set("size", String(params.size));
    if (params.event) query.set("event", params.event);
    if (params.unreadOnly) query.set("unreadOnly", "true");
    if (params.keyword?.trim()) query.set("keyword", params.keyword.trim());
    const suffix = query.toString();
    return apiFetch<MarketNoticePage>(
      "/api/v1/market/notice-reads/page" + (suffix ? `?${suffix}` : ""),
      { signal }
    );
  },
  noticeStatus: (signal?: AbortSignal) =>
    apiFetch<MarketNoticeStatus>("/api/v1/market/notice-reads/status", { signal }),
  markNoticesRead: (lastReadId?: string) =>
    apiFetch<MarketNoticeStatus>("/api/v1/market/notice-reads/read", {
      method: "POST",
      body: lastReadId ? { lastReadId } : {}
    }),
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
  myWorks: (page = 1, size = 10, signal?: AbortSignal) =>
    apiFetch<MyWorkPage | MyWork[]>(`/api/v1/market/listings/mine?page=${page}&size=${size}`, { signal })
      .then(response => {
        if (!Array.isArray(response)) return response;
        // 兼容尚未升级的后端：返回整个数组时在前端按页切片。
        const offset = (page - 1) * size;
        return {
          items: response.slice(offset, offset + size),
          total: response.length,
          page,
          size
        };
      }),

  pendingApplicationCount: (signal?: AbortSignal) =>
    apiFetch<{ count: number }>("/api/v1/market/listing-apply-lines/pending-count", { signal }),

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
      "/api/v1/market/listing-apply-lines" + (suffix ? `?${suffix}` : ""),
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
      "/api/v1/market/listing-order-lines" + (suffix ? `?${suffix}` : ""),
      { signal }
    );
  },

  changeStatus: (listingId: string, status: "ON_SALE" | "OFF_SALE") =>
    apiFetch<Pick<MarketListing, "id" | "postId" | "status"> & { updatedAt: string }>(
      `/api/v1/market/listings/${listingId}/status`,
      { method: "PATCH", body: { status } }
    )
};
