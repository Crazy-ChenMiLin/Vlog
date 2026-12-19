import { apiFetch } from "./apiClient";
import type { components } from "@/types/generated/openapi";

export type SiteListResponse = components["schemas"]["SiteListResponse"];
export type SiteItem = components["schemas"]["SiteItemResponse"];
export type SiteCategory = components["schemas"]["SiteCategoryResponse"];

export const siteService = {
  list: (params: { q?: string; category?: string } = {}, signal?: AbortSignal) => {
    const query = new URLSearchParams();
    const keyword = params.q?.trim();
    if (keyword) query.set("q", keyword);
    if (params.category) query.set("category", params.category);
    const suffix = query.toString();
    return apiFetch<SiteListResponse>(`/api/v1/sites${suffix ? `?${suffix}` : ""}`, { signal });
  }
};
