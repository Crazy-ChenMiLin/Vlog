import { apiFetch } from "./apiClient";
import type { AdminProductPage } from "@/types/admin";

export const adminService = {
  listProducts: (
    params: { page?: number; size?: number; keyword?: string },
    signal?: AbortSignal
  ) => {
    const query = new URLSearchParams();
    query.set("page", String(params.page ?? 1));
    query.set("size", String(params.size ?? 10));
    if (params.keyword?.trim()) query.set("keyword", params.keyword.trim());
    return apiFetch<AdminProductPage>(`/api/v1/admin/products?${query.toString()}`, { signal });
  },

  deleteProduct: (id: string) =>
    apiFetch<void>(`/api/v1/admin/products/${encodeURIComponent(id)}`, { method: "DELETE" })
};
