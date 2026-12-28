const MOUNT = "/native-dsh";

export async function endNativeDshSiteSession(): Promise<void> {
  if (import.meta.env.VITE_NATIVE_DSH_ENTRY_ENABLED !== "true") return;
  await fetch(`${MOUNT}/auth/end-site-session`, {
    method: "POST", credentials: "same-origin", redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(2000),
  });
}

// null means the server explicitly declined pilot admission for this account.
export async function exchangeNativeDsh(accessToken: string, signal: AbortSignal): Promise<string | null> {
  const response = await fetch(`${MOUNT}/auth/exchange`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal,
  });
  const mediaType = response.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase();
  if (response.status === 403 && mediaType === "application/json") {
    const denied: unknown = await response.json().catch(() => null);
    if (typeof denied === "object" && denied !== null && "error" in denied && denied.error === "account_not_provisioned") return null;
  }
  if (!response.ok) throw new Error("Native DSH exchange rejected");
  const data: unknown = await response.json();
  const location = typeof data === "object" && data !== null && "location" in data ? data.location : undefined;
  if (typeof location !== "string" || !/^(?:\/accounts\/u[1-9][0-9]{0,18}\/|\/admin)$/u.test(location) || /\s/u.test(location)) {
    throw new Error("Invalid native DSH destination");
  }
  return MOUNT + location;
}
