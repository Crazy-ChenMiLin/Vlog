import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import { useAuth } from "@/context/AuthContext";
import { ApiError, apiFetch } from "@/services/apiClient";
import styles from "./VipPage.module.css";

type PurchaseStatus = {
  decision: "ALLOW" | "PURCHASE_REQUIRED" | "DENY";
  product_name?: string;
  reason_code?: string;
  capability_status?: string;
  purchase_url?: string;
  purchase_qr_code?: string;
  charging_options?: { sku_id: string; display_name: string; price: string }[];
};

type PurchaseError = { message: string; retryable: boolean };

function safeLink(url?: string, protocols: string[] = ["https:", "alipays:"]) {
  if (!url) return undefined;
  try { return protocols.includes(new URL(url).protocol) ? url : undefined; }
  catch { return undefined; }
}

function safeQrSource(url?: string) {
  if (!url) return undefined;
  if (/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/]+={0,2}$/i.test(url)) return url;
  return safeLink(url, ["https:"]);
}

export default function VipPage() {
  const { user, isLoading, tokens } = useAuth();
  const { state } = useLocation();
  const requestedReturn = (state as { returnTo?: string } | null)?.returnTo;
  const returnTo = typeof requestedReturn === "string" && /^\/(?![\/\\])/.test(requestedReturn)
    ? requestedReturn : undefined;
  const [status, setStatus] = useState<PurchaseStatus | null>(null);
  const [error, setError] = useState<PurchaseError | null>(null);
  const [checking, setChecking] = useState(false);
  const [failedQrUrl, setFailedQrUrl] = useState<string | null>(null);
  const activeRequest = useRef<{ controller: AbortController; manual: boolean } | null>(null);
  const accessToken = tokens?.accessToken;
  const purchasing = status?.decision === "PURCHASE_REQUIRED" && status.capability_status === "ENABLED";

  const refresh = useCallback(async (manual = false) => {
    // A manual recheck may replace a poll, but never another manual check or a poll over a manual check.
    const currentRequest = activeRequest.current;
    if (!accessToken || (currentRequest && (!manual || currentRequest.manual))) return;
    currentRequest?.controller.abort();
    const request = { controller: new AbortController(), manual };
    activeRequest.current = request;
    setChecking(manual);
    try {
      // apiFetch forwards AbortSignal to fetch, so aborting a replaced request cancels it.
      const next = await apiFetch<PurchaseStatus>("/api/v1/payment/consult", {
        accessToken,
        signal: request.controller.signal
      });
      if (activeRequest.current !== request || request.controller.signal.aborted) return;
      setStatus(next);
      setError(null);
      setFailedQrUrl(failed => {
        const nextQr = safeQrSource(next.purchase_qr_code);
        // Manual recheck retries the same image; polling resets only when the URL changes.
        return manual || !failed || failed !== nextQr ? null : failed;
      });
    } catch (err) {
      if (activeRequest.current !== request || request.controller.signal.aborted) return;
      if (err instanceof ApiError && err.status === 401) {
        setStatus(null);
        setError({ message: "登录状态已过期，请重新登录。", retryable: false });
      } else {
        setError({ message: "购买状态暂时无法查询。", retryable: true });
      }
    } finally {
      if (activeRequest.current === request) {
        activeRequest.current = null;
        setChecking(false);
      }
    }
  }, [accessToken]);

  useEffect(() => {
    setStatus(null);
    setError(null);
    setFailedQrUrl(null);
    setChecking(false);
    if (user && accessToken) void refresh();
    return () => {
      const request = activeRequest.current;
      activeRequest.current = null;
      request?.controller.abort();
    };
  }, [user?.id, accessToken, refresh]);

  useEffect(() => {
    if (!user || !accessToken) return;
    // Focus and tab visibility both check immediately; the interval below is only a fallback.
    const recheck = () => { if (document.visibilityState === "visible") void refresh(); };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [user?.id, accessToken, refresh]);

  useEffect(() => {
    if (!purchasing || !accessToken) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [purchasing, accessToken, refresh]);

  if (isLoading) return <main className={styles.page}>正在加载登录状态…</main>;
  if (!user || !accessToken) return <Navigate to="/login" state={{ from: "/vip" }} replace />;

  const payUrl = purchasing ? safeLink(status?.purchase_url) : undefined;
  const qrSource = purchasing ? safeQrSource(status?.purchase_qr_code) : undefined;
  const qrLink = purchasing ? safeLink(status?.purchase_qr_code, ["https:"]) : undefined;
  const qrFailed = Boolean(qrSource) && failedQrUrl === qrSource;
  const showQrPanel = Boolean(qrSource);
  return (
    <AppLayout variant="cardless">
      <main className={styles.page}>
      <div className={styles.shell}>
        <Link className={styles.back} to={returnTo ?? "/"}>
          {returnTo ? "← 返回问答" : "← 返回知光"}
        </Link>
        <section className={styles.card}>
          <div className={styles.content}>
            <span className={styles.eyebrow}>ZHIGUANG MEMBERSHIP</span>
            <h1>知光 VIP</h1>
            <p className={styles.subtitle}>
              {returnTo && status?.decision !== "ALLOW" ? "开通知光 VIP 后即可发起知识问答。" : "一次购买，长期拥有。"}
            </p>
            <div className={styles.divider} />
            <p className={styles.account}>当前账号：<strong>{user.nickname || user.phone || user.email || "知光用户"}</strong></p>
            <div aria-live="polite" className={styles.status}>
              {!status && !error && <p>正在查询购买状态…</p>}
              {error && <>
                <p className={styles.error} role="alert">{error.message}</p>
                {error.retryable && (
                  <div className={styles.actions}>
                    <button className={styles.secondary} type="button" disabled={checking} onClick={() => void refresh(true)}>
                      {checking ? "核对中…" : "重新查询"}
                    </button>
                  </div>
                )}
              </>}
              {!error && status?.decision === "ALLOW" && <>
                <span className={styles.badge}>已开通</span>
                <h2>你已经是知光 VIP</h2>
                <p>感谢你的支持，购买权益已确认。</p>
              </>}
              {!error && status?.decision === "DENY" && <>
                <h2>暂时无法开通</h2>
                <p>当前权益或商品状态暂不可用，请稍后重试。</p>
              </>}
              {!error && status?.decision === "PURCHASE_REQUIRED" && <>
                <span className={styles.badge}>永久买断</span>
                <h2>{status.product_name || "知光 VIP"}</h2>
                {status.charging_options?.map(option => (
                  <div className={styles.price} key={option.sku_id}>
                    <span>{option.display_name}</span><strong>¥{option.price}</strong>
                  </div>
                ))}
                {!purchasing && <p>商品暂未开放购买，请稍后再试。</p>}
                {(payUrl || qrSource) && (
                  <div className={styles.actions}>
                    {payUrl && <a className={styles.primary} href={payUrl}>打开支付宝购买</a>}
                    <button className={styles.secondary} type="button" disabled={checking} onClick={() => void refresh(true)}>
                      {checking ? "核对中…" : "已完成支付，核对权益"}
                    </button>
                  </div>
                )}
                {purchasing && !payUrl && !qrSource && <p>暂时没有获取到购买入口，请稍后再试。</p>}
              </>}
            </div>
          </div>
          <aside className={showQrPanel ? styles.qrAside : styles.aside}>
            {showQrPanel ? (
              <div className={styles.qrPanel}>
                {!qrFailed ? (
                  <img
                    className={styles.qr}
                    src={qrSource}
                    alt="支付宝付款二维码"
                    onError={() => setFailedQrUrl(qrSource ?? null)}
                  />
                ) : qrLink ? (
                  <a className={styles.qrFallback} href={qrLink} target="_blank" rel="noreferrer">打开扫码入口</a>
                ) : null}
                <small>支付由支付宝安全处理</small>
              </div>
            ) : (
              <><span>✦</span><p>为每一次<br />知识的积累</p><small>支付由支付宝安全处理</small></>
            )}
          </aside>
        </section>
      </div>
      </main>
    </AppLayout>
  );
}
