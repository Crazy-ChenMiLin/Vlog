import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { knowpostService } from "@/services/knowpostService";
import { marketService } from "@/services/marketService";
import type { KnowpostDetailResponse } from "@/types/knowpost";
import type { ApplicationRules, MarketOrder } from "@/types/market";
import { ensurePrivateContent } from "./privateContent";
import SaleApplicationFields, {
  emptySaleFields, prepareSaleApplication, validateSaleFields
} from "./SaleApplicationFields";
import { withTimeout } from "./requestSignal";
import styles from "./MarketPanel.module.css";

type Props = {
  detail: KnowpostDetailResponse;
  content: string;
  accessToken?: string;
  returnedOrder: string | null;
  onLogin: () => void;
  onChanged: () => void;
};

const formatPrice = (fen: number) =>
  new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" }).format(fen / 100);

const statusLabel = {
  PENDING_NOTIFY: "正在提交审批",
  PENDING_APPROVAL: "等待审批",
  APPROVED: "收费申请已通过",
  REJECTED: "收费申请未通过"
};

export default function MarketPanel({ detail, content, accessToken, returnedOrder, onLogin, onChanged }: Props) {
  const [application, setApplication] = useState(detail.applyLine);
  const [order, setOrder] = useState<MarketOrder>();
  const [saleFields, setSaleFields] = useState(emptySaleFields);
  const [saleRules, setSaleRules] = useState<ApplicationRules>();
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [qrFailed, setQrFailed] = useState(false);
  const autoOrderedKeyRef = useRef<string | null>(null);
  const listing = detail.listing;
  const locked = detail.canRead === false;
  const pendingApplication = application?.status === "PENDING_NOTIFY" || application?.status === "PENDING_APPROVAL";
  const trackedOrder = order?.status === "PENDING_PAYMENT" ? order.orderNo : null;

  useEffect(() => {
    setApplication(detail.applyLine);
    if (detail.applyLine?.status === "REJECTED") {
      const { requestedPriceFen, requestedTotalStock, applyReason } = detail.applyLine;
      setSaleFields({ price: (requestedPriceFen / 100).toFixed(2), stock: requestedTotalStock?.toString() ?? "",
        reason: applyReason ?? "", attachment: null });
    }
  }, [detail.applyLine]);

  useEffect(() => {
    if (!detail.canApply || !accessToken) return;
    const controller = new AbortController();
    void marketService.applicationRules(controller.signal).then(setSaleRules).catch(() => {
      if (!controller.signal.aborted) setError("暂时无法读取收费申请规则");
    });
    return () => controller.abort();
  }, [detail.canApply, accessToken]);

  useEffect(() => {
    if (!accessToken || !returnedOrder || !listing || !locked || !/^\d{1,64}$/.test(returnedOrder)) return;
    const controller = new AbortController();
    setChecking(true);
    void marketService.refresh(returnedOrder, controller.signal).then(result => {
      if (controller.signal.aborted || result.listingId !== listing.id) return;
      if (result.hasEntitlement) onChanged();
      else setOrder(result);
    }).catch(() => {
      if (!controller.signal.aborted) setError("暂时无法确认付款，请在本篇知文重新查看订单");
    }).finally(() => {
      if (!controller.signal.aborted) setChecking(false);
    });
    return () => controller.abort();
  }, [accessToken, returnedOrder, listing?.id, locked, onChanged]);

  useEffect(() => {
    if (!accessToken || !trackedOrder) return;
    const controller = new AbortController();
    let stopped = false;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      if (stopped || inFlight) return;
      // 页面不可见时不轮询，等切回来由 focus/visibilitychange 立即核对
      if (document.visibilityState === "hidden") {
        timer = setTimeout(() => void poll(), 4000);
        return;
      }
      inFlight = true;
      clearTimeout(timer);
      try {
        // 用 refresh 主动向支付宝查单，付款成功后页面自动解锁，无需用户手动刷新
        const result = await marketService.refresh(trackedOrder, withTimeout(controller.signal));
        if (controller.signal.aborted || stopped) return;
        if (result.hasEntitlement) {
          onChanged();
          return;
        }
        setOrder(current => current?.status === "PENDING_PAYMENT" ? result : current);
        if (result.status !== "PENDING_PAYMENT") return;
      } catch {
        if (controller.signal.aborted || stopped) return;
      } finally {
        inFlight = false;
      }
      if (!stopped) timer = setTimeout(() => void poll(), 4000);
    };
    const recheck = () => {
      if (document.visibilityState === "visible") void poll();
    };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    timer = setTimeout(() => void poll(), 3000);
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller.abort();
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [accessToken, trackedOrder, onChanged]);

  useEffect(() => {
    if (!accessToken || !pendingApplication) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const latest = await knowpostService.detail(detail.id, accessToken);
        if (stopped) return;
        setApplication(latest.applyLine);
        if (latest.applyLine?.status === "APPROVED") {
          onChanged();
          return;
        }
      } catch {
        if (stopped) return;
      }
      timer = setTimeout(poll, 15000);
    };
    timer = setTimeout(poll, 15000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [accessToken, pendingApplication, detail.id, onChanged]);

  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saleRules?.available) return;
    setBusy(true);
    setError("");
    try {
      const previousAttachment = application?.attachmentUrl;
      const fields = validateSaleFields(saleFields, saleRules, previousAttachment);
      await ensurePrivateContent(detail, content);
      const request = await prepareSaleApplication(detail.id, fields, saleFields.attachment, previousAttachment);
      setApplication(await marketService.apply(detail.id, request));
    } catch (err) {
      setError(err instanceof Error ? err.message : "暂时无法提交收费申请");
    } finally {
      setBusy(false);
    }
  }

  const startOrder = useCallback(async () => {
    if (!accessToken) {
      onLogin();
      return;
    }
    if (!listing) return;
    setBusy(true);
    setError("");
    try {
      const result = await marketService.order(listing.id);
      setQrFailed(false);
      setOrder(result);
      if (result.hasEntitlement) onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "暂时无法创建订单");
    } finally {
      setBusy(false);
    }
  }, [accessToken, listing, onChanged, onLogin]);

  // 已登录用户点开无限售付费知文时自动生成支付宝付款码，实现“点开即可扫码”
  useEffect(() => {
    if (!locked || !listing || listing.status !== "ON_SALE") return;
    if (listing.totalStock != null) return;
    if (!accessToken || returnedOrder || order) return;
    const autoKey = `${listing.id}:${accessToken}`;
    if (autoOrderedKeyRef.current === autoKey) return;
    autoOrderedKeyRef.current = autoKey;
    void startOrder();
  }, [locked, listing, accessToken, returnedOrder, order, startOrder]);

  async function confirmOrder() {
    if (!order) return;
    setChecking(true);
    setError("");
    try {
      const result = await marketService.refresh(order.orderNo);
      setOrder(result);
      if (result.hasEntitlement) onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "暂时无法确认付款");
    } finally {
      setChecking(false);
    }
  }

  if (locked && listing) {
    const purchasable = listing.status === "ON_SALE";
    const autoQrMode = purchasable && listing.totalStock == null && Boolean(accessToken);
    const status = order?.paymentMessage
      ?? (checking ? "正在核对付款" : busy && autoQrMode ? "正在生成支付宝付款码…" : null);
    const showQr = Boolean(order?.purchaseQrCode) && !qrFailed;
    return (
      <section className={`${styles.section} ${showQr ? styles.cashier : ""}`} aria-label="购买知文">
        <h2>解锁完整知文</h2>
        {listing.priceFen !== null && <strong className={styles.amount}>{formatPrice(listing.priceFen)}</strong>}
        {!purchasable && <p>这篇知文已停止新购</p>}
        {showQr && (
          <img className={styles.qr} src={order?.purchaseQrCode ?? undefined} alt="支付宝付款二维码" onError={() => setQrFailed(true)} />
        )}
        <div className={styles.actions}>
          {order?.purchaseUrl && <a className={styles.primary} href={order.purchaseUrl}>打开支付宝</a>}
          {order?.purchaseQrCode && qrFailed && (
            <a className={styles.secondary} href={order.purchaseQrCode} target="_blank" rel="noreferrer">打开扫码入口</a>
          )}
          {purchasable && !order?.purchaseUrl && (
            <button className={styles.primary} type="button" onClick={() => void startOrder()} disabled={busy || checking}>
              {busy
                ? "正在准备…"
                : !accessToken
                  ? "登录后扫码购买"
                  : order
                    ? "继续支付"
                    : autoQrMode
                      ? "重新获取付款码"
                      : "购买知文"}
            </button>
          )}
          {order?.status === "PENDING_PAYMENT" && (
            <button className={styles.secondary} type="button" onClick={confirmOrder} disabled={busy || checking}>
              {checking ? "正在确认…" : "确认支付"}
            </button>
          )}
        </div>
        {status && <p role="status">{status}</p>}
        {error && <p className={styles.error} role="alert">{error}</p>}
      </section>
    );
  }

  if (!detail.canApply && !application && !detail.hasEntitlement) return null;
  return (
    <section className={styles.section} aria-label={detail.hasEntitlement ? "购买权益" : "收费申请"}>
      {detail.hasEntitlement ? <p>已购买，可永久阅读。</p> : (
        <>
          <h2>单篇收费</h2>
          {application && (
            <p role="status">
              {statusLabel[application.status]} · {formatPrice(application.requestedPriceFen)}
              {application.rejectReason ? ` · ${application.rejectReason}` : ""}
            </p>
          )}
          {detail.canApply && !pendingApplication && application?.status !== "APPROVED" && (
            <form onSubmit={apply} className={styles.form}>
              <SaleApplicationFields values={saleFields} rules={saleRules} onChange={fields => {
                setSaleFields(fields);
                setError("");
              }}
                previousAttachment={application?.attachmentUrl} />
              <button className={styles.primary} type="submit"
                disabled={busy || !saleRules?.available || (detail.needsPrivateContent && !content)}>
                {busy ? "正在提交…" : application ? "重新申请收费" : "申请收费"}
              </button>
            </form>
          )}
          {error && <p className={styles.error} role="alert">{error}</p>}
        </>
      )}
    </section>
  );
}
