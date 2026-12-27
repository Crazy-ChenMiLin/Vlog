const MOUNT = "/native-dsh";

export async function exchangeNativeDsh(accessToken: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(`${MOUNT}/auth/exchange`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal,
  });
  if (!response.ok) throw new Error("Native DSH exchange rejected");
  const data: unknown = await response.json();
  const location = typeof data === "object" && data !== null && "location" in data ? data.location : undefined;
  if (typeof location !== "string" || !/^(?:\/accounts\/u[1-9][0-9]{0,18}\/|\/admin)$/u.test(location) || /\s/u.test(location)) {
    throw new Error("Invalid native DSH destination");
  }
  return MOUNT + location;
}
