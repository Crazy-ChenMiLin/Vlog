const MOUNT = "/native-dsh";

export async function endNativeDshSiteSession(): Promise<void> {
  if (import.meta.env.VITE_NATIVE_DSH_ENTRY_ENABLED !== "true") return;
  await fetch(`${MOUNT}/auth/end-site-session`, {
    method: "POST", credentials: "same-origin", redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(2000),
  });
}

type NativeDshExchange = { state: "ready"; destination: string }
  | { state: "legacy" | "pending" | "capacity" | "unavailable" };

export async function exchangeNativeDsh(accessToken: string, signal: AbortSignal): Promise<NativeDshExchange> {
  const response = await fetch(`${MOUNT}/auth/exchange`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal,
  });
  const mediaType = response.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/json") throw new Error("Native DSH exchange rejected");
  const data: unknown = await response.json().catch(() => null);
  const code = typeof data === "object" && data !== null && "error" in data ? data.error : undefined;
  if (response.status === 403 && code === "account_not_provisioned") return { state: "legacy" };
  if (response.status === 202 && code === "tenant_provisioning") return { state: "pending" };
  if (response.status === 503 && code === "tenant_provisioning_capacity") return { state: "capacity" };
  if (response.status === 503 && code === "tenant_provisioning_unavailable") return { state: "unavailable" };
  if (response.status !== 200) throw new Error("Native DSH exchange rejected");
  const location = typeof data === "object" && data !== null && "location" in data ? data.location : undefined;
  if (typeof location !== "string" || !/^(?:\/accounts\/u[1-9][0-9]{0,18}\/|\/admin)$/u.test(location) || /\s/u.test(location)) {
    throw new Error("Invalid native DSH destination");
  }
  return { state: "ready", destination: MOUNT + location };
}
