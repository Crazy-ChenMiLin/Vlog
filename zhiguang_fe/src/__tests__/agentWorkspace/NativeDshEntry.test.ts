import { afterEach, describe, expect, it, vi } from "vitest";
import { exchangeNativeDsh } from "@/features/agentWorkspace/nativeDshEntry";

afterEach(() => { vi.unstubAllGlobals(); });

describe("native DSH entry exchange", () => {
  it("posts the existing access token only as a same-origin header and returns a scoped path", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ location: "/accounts/u41/" }));
    vi.stubGlobal("fetch", fetcher);
    const signal = new AbortController().signal;
    await expect(exchangeNativeDsh("fixture-token", signal)).resolves.toEqual({ state: "ready", destination: "/native-dsh/accounts/u41/" });
    expect(fetcher).toHaveBeenCalledWith("/native-dsh/auth/exchange", {
      method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error", signal,
      headers: { Authorization: "Bearer fixture-token", Accept: "application/json" },
    });
  });

  it("distinguishes unprovisioned accounts from generic access denial", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ error: "account_not_provisioned" }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ error: "forbidden" }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ error: "account_not_provisioned" }, { status: 502 }))
      .mockResolvedValueOnce(new Response("not valid JSON", { status: 403, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response('{"error":"account_not_provisioned"}', { status: 403, headers: { "Content-Type": "application/json-patch+json" } }))
      .mockResolvedValueOnce(Response.json({ error: "account_not_provisioned" }, { status: 403, headers: { "Content-Type": "Application/JSON; charset=utf-8" } }));
    vi.stubGlobal("fetch", fetcher);
    const signal = new AbortController().signal;
    await expect(exchangeNativeDsh("fixture-token", signal)).resolves.toEqual({ state: "legacy" });
    await expect(exchangeNativeDsh("fixture-token", signal)).rejects.toThrow("exchange rejected");
    await expect(exchangeNativeDsh("fixture-token", signal)).rejects.toThrow("exchange rejected");
    await expect(exchangeNativeDsh("fixture-token", signal)).rejects.toThrow("exchange rejected");
    await expect(exchangeNativeDsh("fixture-token", signal)).rejects.toThrow("exchange rejected");
    await expect(exchangeNativeDsh("fixture-token", signal)).resolves.toEqual({ state: "legacy" });
  });

  it.each([
    [202, "tenant_provisioning", "pending"],
    [503, "tenant_provisioning_capacity", "capacity"],
    [503, "tenant_provisioning_unavailable", "unavailable"],
  ])("recognizes %i %s without following a destination", async (status, error, state) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error, location: "/admin" }, { status })));
    await expect(exchangeNativeDsh("fixture-token", new AbortController().signal)).resolves.toEqual({ state });
  });

  it("does not treat an unexpected 202 as a ready exchange", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ location: "/admin" }, { status: 202 })));
    await expect(exchangeNativeDsh("fixture-token", new AbortController().signal)).rejects.toThrow("exchange rejected");
  });

  it.each(["https://elsewhere.test", "//elsewhere.test", "/admin\n", "/admin?x=1", "/accounts/u41/../../", "/accounts/u0/"])("rejects the unsupported destination %s", async location => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ location })));
    await expect(exchangeNativeDsh("fixture-token", new AbortController().signal)).rejects.toThrow("Invalid native DSH destination");
  });
});
