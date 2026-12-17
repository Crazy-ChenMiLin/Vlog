import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { CloseIcon } from "@/components/icons/Icon";
import { useAuth } from "@/context/AuthContext";
import { knowpostService } from "@/services/knowpostService";
import { marketService } from "@/services/marketService";
import type { MarketOrder } from "@/types/market";
import { withTimeout } from "./requestSignal";
import styles from "./QuickPayModal.module.css";

type QuickPayModalProps = {
  postId: string;
  title: string;
  priceFen?: number | null;
  onClose: () => void;
  onPaid?: (postId: string) => void;
};

const formatPrice = (fen: number) =>
  new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" }).format(fen / 100);

// 只允许 https（以及位图 data URL）；防止 javascript: / data:image/svg+xml 进入 src/href
const DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|webp);/i;
const safeImageUrl = (url?: string | null): string | null => {
  if (!url) return null;
  if (DATA_IMAGE_RE.test(url)) return url;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
};

const safePayUrl = (url?: string | null): string | null => {
  if (!url) return null;
  try {
    const protocol = new URL(url).protocol;
    return protocol === "https:" || protocol === "alipays:" ? url : null;
  } catch {
    return null;
  }
};

/**
 * 列表页快速收银台：不进入知文详情，直接解析商品并生成支付宝付款码。
 * 支付成功后提示进入阅读，同时通知列表刷新权益状态。
 */
const QuickPayModal = ({ postId, title, priceFen, onClose, onPaid }: QuickPayModalProps) => {
  const navigate = useNavigate();
  const { user, tokens } = useAuth();
  const accessToken = tokens?.accessToken;
  const [order, setOrder] = useState<MarketOrder | null>(null);
  const [amountFen, setAmountFen] = useState<number | null>(priceFen ?? null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [paid, setPaid] = useState(false);
  const [error, setError] = useState("");
  const [qrFailed, setQrFailed] = useState(false);
  const paidRef = useRef(false);
  const onPaidRef = useRef(onPaid);
  const onCloseRef = useRef(onClose);
  onPaidRef.current = onPaid;
  onCloseRef.current = onClose;

  const markPaid = useCallback(() => {
    if (paidRef.current) return;
    paidRef.current = true;
    setPaid(true);
    onPaidRef.current?.(postId);
  }, [postId]);

  // 同一实例切换到另一篇知文时，重置支付状态，避免沿用上一次的 paidRef
  useEffect(() => {
    paidRef.current = false;
    setPaid(false);
    setOrder(null);
    setError("");
    setQrFailed(false);
  }, [postId]);

  useEffect(() => {
    if (!accessToken) {
      setLoading(false);
      setError("请先登录后再购买");
      return;
    }
    let cancelled = false;
    const start = async () => {
      setLoading(true);
      setError("");
      try {
        const detail = await knowpostService.detail(postId, accessToken);
        if (cancelled) return;
        // 用户 ID 为 10 位内部 ID（小于 2^53），String 比较不会丢精度
        const isOwn = user?.id != null && String(detail.authorId ?? "") === String(user.id);
        if (detail.hasEntitlement || isOwn) {
          onCloseRef.current();
          navigate(`/post/${postId}`);
          return;
        }
        const listing = detail.listing;
        if (!listing) {
          setError("这篇知文暂不可购买");
          return;
        }
        setAmountFen(listing.priceFen ?? priceFen ?? null);
        if (listing.status !== "ON_SALE") {
          setError("这篇知文已停止售卖");
          return;
        }
        // 后端对同一 listing + 买家复用未支付订单（pendingOrder），重复打开不会产生多笔账单
        const created = await marketService.order(listing.id);
        if (cancelled) return;
        setOrder(created);
        if (created.hasEntitlement || created.status === "PAID") markPaid();
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "暂时无法生成付款码");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void start();
    return () => {
      cancelled = true;
    };
  }, [postId, accessToken, user?.id, priceFen, markPaid, navigate]);

  const trackedOrder = order?.status === "PENDING_PAYMENT" && !paid ? order.orderNo : null;

  useEffect(() => {
    if (!trackedOrder || !accessToken) return;
    let stopped = false;
    let inFlight = false;
    const controller = new AbortController();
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
        // 用 refresh（后端会向支付宝查单）而不是 readOrder（只读本地库），
        // 否则付款后要等 30s 定时任务，用户会觉得没自动刷新。
        const latest = await marketService.refresh(trackedOrder, withTimeout(controller.signal));
        if (controller.signal.aborted || stopped) return;
        if (latest.hasEntitlement || latest.status === "PAID") {
          setOrder(latest);
          markPaid();
          return;
        }
        setOrder(current => (current && current.orderNo === latest.orderNo ? latest : current));
        if (latest.status !== "PENDING_PAYMENT") return;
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
  }, [trackedOrder, accessToken, markPaid]);

  // 支付成功后自动返回知文（对齐支付宝「付款成功，1 秒后自动返回商户」）
  useEffect(() => {
    if (!paid) return;
    const timer = setTimeout(() => {
      onCloseRef.current();
      navigate(`/post/${postId}`);
    }, 1200);
    return () => clearTimeout(timer);
  }, [paid, postId, navigate]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const confirmPayment = async () => {
    if (!order || checking) return;
    setChecking(true);
    setError("");
    try {
      const latest = await marketService.refresh(order.orderNo);
      setOrder(latest);
      if (latest.hasEntitlement || latest.status === "PAID") {
        markPaid();
      } else if (latest.paymentMessage) {
        setError(latest.paymentMessage);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "暂时无法确认付款");
    } finally {
      setChecking(false);
    }
  };

  // 金额以当前订单为准，避免详情/轮询/刷新并发覆盖造成展示金额不一致
  const displayAmountFen = order?.amountFen ?? amountFen;
  const qrSrc = safeImageUrl(order?.purchaseQrCode);
  const qrHref = safePayUrl(order?.purchaseQrCode);
  const payUrl = safePayUrl(order?.purchaseUrl);

  return createPortal(
    <div className={styles.overlay} onClick={() => onCloseRef.current()}>
      <div
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-label="扫码支付"
        onClick={event => event.stopPropagation()}
      >
        <button
          type="button"
          className={styles.close}
          onClick={() => onCloseRef.current()}
          aria-label="关闭"
        >
          <CloseIcon width={18} height={18} />
        </button>

        {paid ? (
          <div className={styles.success}>
            <div className={styles.successIcon} aria-hidden="true">✓</div>
            <h3 className={styles.successTitle}>支付成功</h3>
            <p className={styles.successText}>{title}</p>
            {displayAmountFen !== null ? <strong className={styles.amount}>{formatPrice(displayAmountFen)}</strong> : null}
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.primary}
                onClick={() => {
                  onCloseRef.current();
                  navigate(`/post/${postId}`);
                }}
              >
                开始阅读
              </button>
              <button type="button" className={styles.secondary} onClick={() => onCloseRef.current()}>
                完成
              </button>
            </div>
          </div>
        ) : (
          <>
            <h3 className={styles.title}>{title}</h3>
            {displayAmountFen !== null ? <strong className={styles.amount}>{formatPrice(displayAmountFen)}</strong> : null}

            {loading ? (
              <div className={styles.placeholder}>正在生成付款码…</div>
            ) : !order && error ? (
              <div className={styles.error} role="alert">{error}</div>
            ) : (
              <>
                {qrSrc && !qrFailed ? (
                  <img
                    className={styles.qr}
                    src={qrSrc}
                    alt="支付宝付款二维码"
                    onError={() => setQrFailed(true)}
                  />
                ) : (
                  <div className={styles.placeholder}>暂未获取到付款码</div>
                )}
                <div className={styles.actions}>
                  {payUrl ? (
                    <a className={styles.primary} href={payUrl} target="_blank" rel="noreferrer">
                      打开支付宝
                    </a>
                  ) : null}
                  {qrHref && qrFailed ? (
                    <a
                      className={styles.secondary}
                      href={qrHref}
                      target="_blank"
                      rel="noreferrer"
                    >
                      打开扫码入口
                    </a>
                  ) : null}
                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={checking}
                    onClick={() => void confirmPayment()}
                  >
                    {checking ? "核对中…" : "确认支付"}
                  </button>
                </div>
                {error ? (
                  <div className={styles.error} role="alert">{error}</div>
                ) : null}
              </>
            )}
          </>
        )}
      </div>
    </div>,
    document.body
  );
};

export default QuickPayModal;
