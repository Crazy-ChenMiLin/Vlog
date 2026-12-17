import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { CloseIcon } from "@/components/icons/Icon";
import { useAuth } from "@/context/AuthContext";
import { knowpostService } from "@/services/knowpostService";
import { marketService } from "@/services/marketService";
import type { MarketOrder } from "@/types/market";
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
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const latest = await marketService.readOrder(trackedOrder, controller.signal);
        if (stopped) return;
        if (latest.hasEntitlement || latest.status === "PAID") {
          setOrder(latest);
          markPaid();
          return;
        }
        setOrder(current => (current && current.orderNo === latest.orderNo ? latest : current));
        if (latest.status !== "PENDING_PAYMENT") return;
      } catch {
        if (controller.signal.aborted || stopped) return;
      }
      timer = setTimeout(poll, 5000);
    };
    timer = setTimeout(poll, 5000);
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [trackedOrder, accessToken, markPaid]);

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
            {amountFen !== null ? <strong className={styles.amount}>{formatPrice(amountFen)}</strong> : null}
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.primary}
                onClick={() => navigate(`/post/${postId}`)}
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
            {amountFen !== null ? <strong className={styles.amount}>{formatPrice(amountFen)}</strong> : null}

            {loading ? (
              <div className={styles.placeholder}>正在生成付款码…</div>
            ) : !order && error ? (
              <div className={styles.error} role="alert">{error}</div>
            ) : (
              <>
                {order?.purchaseQrCode && !qrFailed ? (
                  <img
                    className={styles.qr}
                    src={order.purchaseQrCode}
                    alt="支付宝付款二维码"
                    onError={() => setQrFailed(true)}
                  />
                ) : (
                  <div className={styles.placeholder}>暂未获取到付款码</div>
                )}
                <div className={styles.actions}>
                  {order?.purchaseUrl ? (
                    <a
                      className={styles.primary}
                      href={order.purchaseUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      打开支付宝
                    </a>
                  ) : null}
                  {order?.purchaseQrCode && qrFailed ? (
                    <a
                      className={styles.secondary}
                      href={order.purchaseQrCode}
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
