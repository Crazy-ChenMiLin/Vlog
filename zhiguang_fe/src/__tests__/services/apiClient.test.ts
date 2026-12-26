import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/services/apiClient";

describe("apiClient", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("旧令牌的迟到 401 不清理新登录", async () => {
    const storedTokens = JSON.stringify({ accessToken: "new-token" });
    window.localStorage.setItem("zhiguang_auth_tokens", storedTokens);
    try {
      vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 401 }));
      await expect(apiFetch("/api/v1/agent-workspace/conversations", { accessToken: "old-token" })).rejects.toMatchObject({ status: 401 });
      expect(window.localStorage.getItem("zhiguang_auth_tokens")).toBe(storedTokens);
    } finally {
      window.localStorage.removeItem("zhiguang_auth_tokens");
    }
  });

  it("已取消的 401 不触发全局登录失效处理", async () => {
    const controller = new AbortController();
    const storedTokens = JSON.stringify({ accessToken: "current" });
    window.localStorage.setItem("zhiguang_auth_tokens", storedTokens);
    try {
      vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
        controller.abort();
        return new Response("", { status: 401 });
      });
      await expect(apiFetch("/api/v1/agent-workspace/conversations", {
        accessToken: "current", signal: controller.signal
      })).rejects.toMatchObject({ name: "AbortError" });
      expect(window.localStorage.getItem("zhiguang_auth_tokens")).toBe(storedTokens);
    } finally {
      window.localStorage.removeItem("zhiguang_auth_tokens");
    }
  });

  it("将 AbortSignal 透传给 fetch", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })
    );
    const controller = new AbortController();

    await expect(apiFetch<{ ok: boolean }>("/api/v1/payment/consult", {
      accessToken: "test",
      signal: controller.signal
    })).resolves.toEqual({ ok: true });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/payment/consult",
      expect.objectContaining({ signal: controller.signal, credentials: "include" })
    );
  });
});
