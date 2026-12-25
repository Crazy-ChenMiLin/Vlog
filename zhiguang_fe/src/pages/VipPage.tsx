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

function safeLink(url?: string, protocols: string[] = ["https:", "alipays:"]) {
  if (!url) return undefined;
  try { return protocols.includes(new URL(url).protocol) ? url : undefined; }
  catch { return undefined; }
}

export default function VipPage() {
  const { user, isLoading, tokens } = useAuth();
  const { state } = useLocation();
  const requestedReturn = (state as { returnTo?: string } | null)?.returnTo;
  const returnTo = typeof requestedReturn === "string" && /^\/(?![\/\\])/.test(requestedReturn)
    ? requestedReturn : undefined;
  const [status, setStatus] = useState<PurchaseStatus | null>(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [qrFailed, setQrFailed] = useState(false);
  const requestId = useRef(0);
  const inFlightRef = useRef(false);
  const accessToken = tokens?.accessToken;
  const purchasing = status?.decision === "PURCHASE_REQUIRED" && status.capability_status === "ENABLED";

  const refresh = useCallback(async (manual = false) => {
    if (!accessToken || inFlightRef.current) return;
    const current = ++requestId.current;
    inFlightRef.current = true;
    setChecking(manual);
    setError("");
    try {
      const next = await apiFetch<PurchaseStatus>("/api/v1/payment/consult", { accessToken });
      if (current === requestId.current) setStatus(next);
    } catch (err) {
      if (current !== requestId.current) return;
      if (err instanceof ApiError && err.status === 401) {
        setStatus(null);
        setError("登录状态已过期，请重新登录。");
      } else {
        setError("购买状态暂时无法查询，请稍后重试。");
      }
    } finally {
      if (current === requestId.current) {
        inFlightRef.current = false;
        setChecking(false);
      }
    }
  }, [accessToken]);

  useEffect(() => {
    if (user && accessToken) void refresh();
    return () => {
      requestId.current++;
      inFlightRef.current = false;
    };
  }, [user?.id, accessToken, refresh]);

  useEffect(() => {
    if (!user || !accessToken) return;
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

  useEffect(() => { setQrFailed(false); }, [status?.purchase_qr_code]);

  if (isLoading) return <main className={styles.page}>正在加载登录状态…</main>;
  if (!user || !accessToken) return <Navigate to="/login" state={{ from: "/vip" }} replace />;

  const payUrl = purchasing ? safeLink(status?.purchase_url) : undefined;
  const qrUrl = purchasing ? safeLink(status?.purchase_qr_code, ["https:"]) : undefined;
  const showQrPanel = purchasing && Boolean(qrUrl);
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
              {error && <p className={styles.error} role="alert">{error}</p>}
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
                {(payUrl || qrUrl) && (
                  <div className={styles.actions}>
                    {payUrl && <a className={styles.primary} href={payUrl}>打开支付宝购买</a>}
                    <button className={styles.secondary} type="button" disabled={checking} onClick={() => void refresh(true)}>
                      {checking ? "核对中…" : "确认支付"}
                    </button>
                  </div>
                )}
                {purchasing && !payUrl && !qrUrl && <p>暂时没有获取到购买入口，请稍后再试。</p>}
              </>}
            </div>
          </div>
          <aside className={showQrPanel ? styles.qrAside : styles.aside}>
            {showQrPanel ? (
              <div className={styles.qrPanel}>
                {!qrFailed ? (
                  <img
                    className={styles.qr}
                    src={qrUrl}
                    alt="支付宝付款二维码"
                    onError={() => setQrFailed(true)}
                  />
                ) : (
                  <a className={styles.qrFallback} href={qrUrl} target="_blank" rel="noreferrer">打开扫码入口</a>
                )}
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
