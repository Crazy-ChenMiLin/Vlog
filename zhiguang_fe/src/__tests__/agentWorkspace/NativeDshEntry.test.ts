import { afterEach, describe, expect, it, vi } from "vitest";
import { exchangeNativeDsh } from "@/features/agentWorkspace/nativeDshEntry";

afterEach(() => { vi.unstubAllGlobals(); });

describe("native DSH entry exchange", () => {
  it("posts the existing access token only as a same-origin header and returns a scoped path", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ location: "/accounts/u41/" }));
    vi.stubGlobal("fetch", fetcher);
    const signal = new AbortController().signal;
    await expect(exchangeNativeDsh("fixture-token", signal)).resolves.toBe("/native-dsh/accounts/u41/");
    expect(fetcher).toHaveBeenCalledWith("/native-dsh/auth/exchange", {
      method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error", signal,
      headers: { Authorization: "Bearer fixture-token", Accept: "application/json" },
    });
  });

  it.each(["https://elsewhere.test", "//elsewhere.test", "/admin\n", "/admin?x=1", "/accounts/u41/../../", "/accounts/u0/"])("rejects the unsupported destination %s", async location => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ location })));
    await expect(exchangeNativeDsh("fixture-token", new AbortController().signal)).rejects.toThrow("Invalid native DSH destination");
  });
});
