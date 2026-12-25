import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/services/apiClient";

describe("apiClient", () => {
  afterEach(() => {
    vi.restoreAllMocks();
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
