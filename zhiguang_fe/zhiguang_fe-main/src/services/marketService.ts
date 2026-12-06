import { apiFetch } from "./apiClient";
import type { ApplicationRules, ApplyForSale, Goods, GoodsApply, GoodsOrder, MarketNotice } from "@/types/market";

const orderPath = (orderNo: string) => "/api/v1/goods-orders/" + encodeURIComponent(orderNo);

export const marketService = {
  applicationRules: (signal?: AbortSignal) =>
    apiFetch<ApplicationRules>("/api/v1/goods/application-rules", { signal }),
  nextNotice: (after: string, signal: AbortSignal) =>
    apiFetch<MarketNotice[]>(`/api/v1/goods/notices?after=${encodeURIComponent(after)}`, { signal }),
  apply: (postId: string, body: ApplyForSale) =>
    apiFetch<GoodsApply>(`/api/v1/knowposts/${postId}/goods-applies`, {
      method: "POST",
      body
    }),
  order: (goodsId: string) =>
    apiFetch<GoodsOrder>(`/api/v1/goods/${goodsId}/goods-orders`, { method: "POST" }),
  readOrder: (orderNo: string, signal?: AbortSignal) =>
    apiFetch<GoodsOrder>(orderPath(orderNo), { signal }),
  refresh: (orderNo: string, signal?: AbortSignal) =>
    apiFetch<GoodsOrder>(orderPath(orderNo) + "/refresh", { method: "POST", signal }),
  changeStatus: (goodsId: string, status: "ON_SALE" | "OFF_SALE") =>
    apiFetch<Pick<Goods, "id" | "postId" | "status"> & { updatedAt: string }>(
      `/api/v1/goods/${goodsId}/status`,
      { method: "PATCH", body: { status } }
    )
};
