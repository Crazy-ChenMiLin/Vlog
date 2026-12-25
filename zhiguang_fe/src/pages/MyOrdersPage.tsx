import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import AppLayout from "@/components/layout/AppLayout";
import { marketService } from "@/services/marketService";
import type { MarketOrder, MyOrder } from "@/types/market";
import { formatFen, formatTime } from "@/features/market/applicationStatus";
import { ORDER_LABELS, canContinuePay, hasValidPayLink, hasValidPayQr, orderTone } from "@/features/market/orderStatus";
import { withTimeout } from "@/features/market/requestSignal";
import styles from "./MyOrdersPage.module.css";

const PAGE_SIZE = 20;

const mergeOrderUpdate = (row: MyOrder, updated: MarketOrder): MyOrder => ({
  ...row,
  status: updated.status,
  statusLabel: ORDER_LABELS[updated.status] ?? updated.status,
  purchaseUrl: updated.purchaseUrl,
  purchaseQrCode: updated.purchaseQrCode,
  expiresAt: updated.expiresAt,
  hasEntitlement: updated.hasEntitlement || updated.status === "PAID"
});

const MyOrdersPage = () => {
  const [items, setItems] = useState<MyOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState({ paidCount: 0, purchasedCount: 0, paidTotalFen: 0 });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [keyword, setKeyword] = useState("");
  const [searching, setSearching] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyOrderNo, setBusyOrderNo] = useState<string | null>(null);
  const [qrOrder, setQrOrder] = useState<MyOrder | null>(null);
  const [qrFailed, setQrFailed] = useState(false);
  const checkoutRef = useRef<HTMLDialogElement>(null);
  const checkoutOpen = qrOrder?.status === "PENDING_PAYMENT";

  useEffect(() => {
    const dialog = checkoutRef.current;
    if (!checkoutOpen || !dialog) return;
    const trigger = document.activeElement;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLButtonElement>("[data-checkout-close]")?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      try {
        if (dialog.open) dialog.close();
      } finally {
        document.body.style.overflow = previousOverflow;
        if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
      }
    };
  }, [checkoutOpen]);

  const closeCheckout = () => {
    setQrOrder(null);
    setQrFailed(false);
    setNotice(null);
    setError(null);
  };

  const load = useCallback(
    (signal?: AbortSignal, silent = false) => {
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      marketService
        .myOrders({ status, keyword: searching, page, size: PAGE_SIZE }, signal)
        .then(resp => {
          if (signal?.aborted) return;
          setItems(resp.items ?? []);
          setTotal(resp.total ?? 0);
          setSummary({
            paidCount: resp.paidCount ?? 0,
            purchasedCount: resp.purchasedCount ?? 0,
            paidTotalFen: resp.paidTotalFen ?? 0
          });
        })
        .catch(() => {
          if (signal?.aborted) return;
          setError(silent ? "刷新订单状态失败，请稍后重试" : "加载订单列表失败，请稍后重试");
        })
        .finally(() => {
          if (!signal?.aborted && !silent) setLoading(false);
        });
    },
    [status, searching, page]
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  // 从支付宝自动回跳后静默刷新列表，权益状态自动更新、不用手动刷新
  useEffect(() => {
    const onFocus = () => {
      if (document.visibilityState === "visible") load(undefined, true);
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [load]);

  const handleContinuePay = async (item: MyOrder) => {
    setBusyOrderNo(item.orderNo);
    setError(null);
    setNotice(null);
    try {
      const updated = await marketService.order(item.listingId);
      const next = mergeOrderUpdate(item, updated);
      setItems(prev => prev.map(row => (row.orderNo === item.orderNo ? next : row)));
      if (next.hasEntitlement) {
        setQrOrder(null);
        setNotice(`《${item.title}》已确认支付并解锁永久阅读`);
        load();
        return;
      }
      if (hasValidPayQr(next) || hasValidPayLink(next)) {
        setQrFailed(false);
        setQrOrder(next);
      }
      if (updated.paymentMessage) {
        setNotice(updated.paymentMessage);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "暂时无法获取支付入口，请稍后重试");
    } finally {
      setBusyOrderNo(null);
    }
  };

  const handleRefreshOrder = async (item: MyOrder) => {
    setBusyOrderNo(item.orderNo);
    setError(null);
    setNotice(null);
    try {
      const updated = await marketService.refresh(item.orderNo);
      const next = mergeOrderUpdate(item, updated);
      setItems(prev => prev.map(row => (row.orderNo === item.orderNo ? next : row)));
      if (next.hasEntitlement) {
        setQrOrder(current => (current?.orderNo === item.orderNo ? null : current));
        setNotice(`《${item.title}》付款已确认，可随时永久阅读`);
        load();
      } else if (next.status === "CLOSED") {
        setQrOrder(current => (current?.orderNo === item.orderNo ? null : current));
        setNotice(updated.paymentMessage ?? "订单已关闭");
      } else {
        setNotice(updated.paymentMessage ?? "暂未查询到付款结果，如已完成支付请稍后再点确认");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "核对支付状态失败，请稍后重试");
    } finally {
      setBusyOrderNo(null);
    }
  };

  // 扫码/继续支付卡片打开时自动向支付宝查单，付款成功后自动解锁，无需手动刷新
  const qrOrderNo = qrOrder?.status === "PENDING_PAYMENT" ? qrOrder.orderNo : null;
  const qrOrderTitle = qrOrder?.title ?? "";

  useEffect(() => {
    if (!qrOrderNo) return;
    let stopped = false;
    let inFlight = false;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      if (stopped || inFlight) return;
      // 页面不可见时不轮询，等切回来由 focus/visibilitychange 立即核对
      if (document.visibilityState === "hidden") {
        timer = setTimeout(() => void poll(), 5000);
        return;
      }
      inFlight = true;
      clearTimeout(timer);
      try {
        const updated = await marketService.refresh(qrOrderNo, withTimeout(controller.signal));
        if (stopped) return;
        if (updated.hasEntitlement || updated.status === "PAID") {
          setItems(prev => prev.map(row => (row.orderNo === qrOrderNo ? mergeOrderUpdate(row, updated) : row)));
          setQrOrder(null);
          setNotice(`《${qrOrderTitle}》付款已确认，可随时永久阅读`);
          load();
          return;
        }
        setItems(prev => prev.map(row => (row.orderNo === qrOrderNo ? mergeOrderUpdate(row, updated) : row)));
        if (updated.status === "CLOSED") {
          setQrOrder(current => (current?.orderNo === qrOrderNo ? null : current));
          setNotice(updated.paymentMessage ?? "订单已关闭");
          return;
        }
      } catch {
        if (stopped || controller.signal.aborted) return;
      } finally {
        inFlight = false;
      }
      if (!stopped) timer = setTimeout(() => void poll(), 5000);
    };
    const recheck = () => {
      if (document.visibilityState === "visible") void poll();
    };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    timer = setTimeout(() => void poll(), 2500);
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller.abort();
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [qrOrderNo, qrOrderTitle, load]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <AppLayout variant="cardless">
      <div className={styles.page}>
        <header className={styles.header}>
          <div>
            <h1 className={styles.title}>我的购买</h1>
          </div>
        </header>

        <div className={styles.stats}>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>已支付金额</span>
            <strong className={styles.statValue}>{formatFen(summary.paidTotalFen)}</strong>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>已购买知文</span>
            <strong className={styles.statValue}>{summary.purchasedCount} 篇</strong>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>已支付订单</span>
            <strong className={styles.statValue}>{summary.paidCount} 笔</strong>
          </div>
        </div>

        <div className={styles.filters}>
          <label className={styles.field}>
            <span>订单状态</span>
            <select
              value={status}
              onChange={event => {
                setStatus(event.target.value);
                setPage(1);
              }}
            >
              <option value="">全部</option>
              {Object.entries(ORDER_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>

          <form
            className={styles.search}
            onSubmit={event => {
              event.preventDefault();
              setSearching(keyword);
              setPage(1);
            }}
          >
            <input
              value={keyword}
              onChange={event => setKeyword(event.target.value)}
              placeholder="按知文标题或订单号搜索"
              aria-label="按知文标题或订单号搜索"
            />
            <button type="submit">搜索</button>
          </form>
        </div>

        {!checkoutOpen && notice ? (
          <div className={styles.notice} role="status">
            {notice}
          </div>
        ) : null}

        {qrOrder && qrOrder.status === "PENDING_PAYMENT" ? (
          <dialog
            ref={checkoutRef}
            className={styles.checkout}
            aria-label="扫码支付"
            onCancel={event => {
              event.preventDefault();
              closeCheckout();
            }}
          >
            <div className={styles.qrCard}>
              <strong className={styles.qrTitle}>{qrOrder.title}</strong>
              <span className={styles.qrAmount}>{formatFen(qrOrder.amountFen)}</span>
              {qrOrder.purchaseQrCode && !qrFailed ? (
                <img
                  className={styles.qrImage}
                  src={qrOrder.purchaseQrCode}
                  alt="支付宝付款二维码"
                  onError={() => setQrFailed(true)}
                />
              ) : null}
              <div className={styles.qrActions}>
                {qrOrder.purchaseUrl ? (
                  <a
                    className={styles.primaryAction}
                    href={qrOrder.purchaseUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    打开支付宝
                  </a>
                ) : null}
                {qrOrder.purchaseQrCode && qrFailed ? (
                  <a
                    className={styles.ghostLink}
                    href={qrOrder.purchaseQrCode}
                    target="_blank"
                    rel="noreferrer"
                  >
                    打开扫码入口
                  </a>
                ) : null}
                <button
                  type="button"
                  className={styles.actionButton}
                  disabled={busyOrderNo === qrOrder.orderNo}
                  onClick={() => void handleRefreshOrder(qrOrder)}
                >
                  {busyOrderNo === qrOrder.orderNo ? "核对中…" : "确认支付"}
                </button>
                <button
                  type="button"
                  className={styles.ghostLink}
                  onClick={closeCheckout}
                  data-checkout-close
                >
                  返回订单
                </button>
              </div>
              {notice ? <div role="status">{notice}</div> : null}
              {error ? <div role="alert">{error}</div> : null}
            </div>
          </dialog>
        ) : null}

        {!checkoutOpen && error ? (
          <div className={styles.error} role="alert">
            {error}
            <Link className={styles.relogin} to="/login">
              重新登录
            </Link>
          </div>
        ) : null}

        {loading ? (
          <div className={styles.placeholder}>加载中…</div>
        ) : items.length === 0 ? (
          <div className={styles.placeholder}>
            还没有购买记录
            <span>在知识广场购买单篇付费知文后，订单与阅读权益会出现在这里</span>
          </div>
        ) : (
          <div className={styles.tableCard}>
            <div className={styles.tableWrap}>
              <table className={styles.table} aria-label="我的订单列表">
                <thead>
                  <tr>
                    <th className={styles.colTitle}>知文标题</th>
                    <th className={styles.colOrderNo}>订单号</th>
                    <th className={styles.colAuthor}>作者</th>
                    <th className={styles.colAmount}>金额</th>
                    <th className={styles.colStatus}>订单状态</th>
                    <th className={styles.colTime}>下单时间</th>
                    <th className={styles.colAction}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map(item => {
                    const canOpenCheckout = hasValidPayLink(item) || hasValidPayQr(item);
                    const busy = busyOrderNo === item.orderNo;
                    return (
                      <tr key={item.id}>
                        <td className={styles.colTitle}>
                          <Link className={styles.postLink} to={`/post/${item.postId}`} title={item.title}>
                            {item.title}
                          </Link>
                        </td>
                        <td className={styles.colOrderNo}>
                          <span className={styles.orderNo} title={item.orderNo}>
                            {item.orderNo}
                          </span>
                        </td>
                        <td className={styles.colAuthor}>{item.sellerNickname || "-"}</td>
                        <td className={styles.colAmount}>{formatFen(item.amountFen)}</td>
                        <td className={styles.colStatus}>
                          <span className={clsx(styles.badge, styles[orderTone(item.status)])}>
                            {item.statusLabel || ORDER_LABELS[item.status] || item.status}
                          </span>
                          {!item.hasEntitlement && item.status === "PENDING_PAYMENT" && item.listingStatus === "OFF_SALE" ? (
                            <span className={styles.subHint}>商品已停售</span>
                          ) : null}
                        </td>
                        <td className={styles.colTime}>
                          <span>{formatTime(item.createdAt) || "-"}</span>
                        </td>
                        <td className={styles.colAction}>
                          <div className={styles.actionGroup}>
                            {item.hasEntitlement || item.status === "PAID" ? (
                              <Link className={styles.primaryAction} to={`/post/${item.postId}`}>
                                阅读知文
                              </Link>
                            ) : item.status === "PENDING_PAYMENT" ? (
                              <>
                                {canOpenCheckout ? (
                                  <button
                                    type="button"
                                    className={styles.primaryAction}
                                    disabled={busy}
                                    onClick={() => {
                                      setNotice(null);
                                      setError(null);
                                      setQrFailed(false);
                                      setQrOrder(item);
                                    }}
                                  >
                                    去支付
                                  </button>
                                ) : canContinuePay(item) ? (
                                  <button
                                    type="button"
                                    className={styles.primaryAction}
                                    disabled={busy}
                                    onClick={() => void handleContinuePay(item)}
                                  >
                                    {busy ? "准备中…" : "继续支付"}
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  className={styles.actionButton}
                                  disabled={busy}
                                  onClick={() => void handleRefreshOrder(item)}
                                >
                                  {busy ? "核对中…" : "确认支付"}
                                </button>
                              </>
                            ) : (
                              <Link className={styles.ghostLink} to={`/post/${item.postId}`}>
                                查看知文
                              </Link>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className={styles.tableFooter}>
              <span className={styles.totalText}>共 {total} 条</span>
              {totalPages > 1 ? (
                <div className={styles.pager}>
                  <button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
                    上一页
                  </button>
                  <span className={styles.pageInfo}>
                    {page} / {totalPages}
                  </span>
                  <button type="button" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>
                    下一页
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
};

export default MyOrdersPage;
