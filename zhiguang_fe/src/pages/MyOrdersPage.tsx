import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import AppLayout from "@/components/layout/AppLayout";
import { marketService } from "@/services/marketService";
import type { MarketOrder, MyOrder } from "@/types/market";
import { formatFen, formatTime } from "@/features/market/applicationStatus";
import { ORDER_LABELS, canContinuePay, hasValidPayLink, orderTone } from "@/features/market/orderStatus";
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

  const load = useCallback(
    (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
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
          if (!signal?.aborted) setError("加载订单列表失败，请稍后重试");
        })
        .finally(() => {
          if (!signal?.aborted) setLoading(false);
        });
    },
    [status, searching, page]
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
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
      if (next.purchaseQrCode || next.purchaseUrl) {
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
      } else {
        setNotice(updated.paymentMessage ?? "暂未查询到付款结果，如已完成支付请稍后再点确认");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "核对支付状态失败，请稍后重试");
    } finally {
      setBusyOrderNo(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <AppLayout variant="cardless">
      <div className={styles.page}>
        <header className={styles.header}>
          <div>
            <h1 className={styles.title}>我的购买</h1>
            <p className={styles.subtitle}>
              共 {total} 笔订单 · 已购付费知文支持永久阅读
            </p>
          </div>
          <Link className={styles.exploreLink} to="/">
            逛逛知识广场
          </Link>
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

        {notice ? (
          <div className={styles.notice} role="status">
            {notice}
          </div>
        ) : null}

        {qrOrder && qrOrder.status === "PENDING_PAYMENT" ? (
          <section className={styles.qrCard} aria-label="继续支付">
            <div className={styles.qrInfo}>
              <strong>继续支付：{qrOrder.title}</strong>
              <p>
                金额 {formatFen(qrOrder.amountFen)} · 订单号 {qrOrder.orderNo}
                {qrOrder.expiresAt ? ` · 有效期至 ${formatTime(qrOrder.expiresAt)}` : ""}
              </p>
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
                  onClick={() => setQrOrder(null)}
                >
                  收起
                </button>
              </div>
            </div>
            {qrOrder.purchaseQrCode && !qrFailed ? (
              <img
                className={styles.qrImage}
                src={qrOrder.purchaseQrCode}
                alt="支付宝付款二维码"
                onError={() => setQrFailed(true)}
              />
            ) : null}
          </section>
        ) : null}

        {error ? (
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
          <div className={styles.table} role="table" aria-label="我的订单列表">
            <div className={styles.rowHead} role="row">
              <span role="columnheader">知文 / 订单</span>
              <span role="columnheader">金额</span>
              <span role="columnheader">订单状态</span>
              <span role="columnheader">时间</span>
              <span role="columnheader">操作</span>
            </div>
            {items.map(item => {
              const validPayLink = hasValidPayLink(item);
              const busy = busyOrderNo === item.orderNo;
              return (
                <div key={item.id} className={styles.row} role="row">
                  <div className={styles.titleCell} role="cell">
                    <Link to={`/post/${item.postId}`}>{item.title}</Link>
                    <div className={styles.metaRow}>
                      {item.sellerNickname ? <span>作者：{item.sellerNickname}</span> : null}
                      <span>订单号：{item.orderNo}</span>
                    </div>
                  </div>

                  <div className={styles.amountCell} role="cell">
                    {formatFen(item.amountFen)}
                  </div>

                  <div className={styles.statusCell} role="cell">
                    <span className={clsx(styles.badge, styles[orderTone(item.status)])}>
                      {item.statusLabel || ORDER_LABELS[item.status] || item.status}
                    </span>
                    {item.hasEntitlement ? (
                      <span className={styles.muted}>已获永久阅读权</span>
                    ) : item.status === "PENDING_PAYMENT" && item.listingStatus === "OFF_SALE" ? (
                      <span className={styles.muted}>商品已停售</span>
                    ) : null}
                  </div>

                  <div className={styles.timeCell} role="cell">
                    <span className={styles.time}>下单 {formatTime(item.createdAt)}</span>
                    {item.paidAt ? (
                      <span className={styles.muted}>支付 {formatTime(item.paidAt)}</span>
                    ) : null}
                  </div>

                  <div className={styles.actionCell} role="cell">
                    {item.hasEntitlement || item.status === "PAID" ? (
                      <Link className={styles.primaryAction} to={`/post/${item.postId}`}>
                        阅读知文
                      </Link>
                    ) : item.status === "PENDING_PAYMENT" ? (
                      <>
                        {validPayLink && item.purchaseUrl ? (
                          <a
                            className={styles.primaryAction}
                            href={item.purchaseUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            去支付
                          </a>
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
                        {validPayLink && item.purchaseQrCode ? (
                          <button
                            type="button"
                            className={styles.ghostLink}
                            onClick={() => {
                              setQrFailed(false);
                              setQrOrder(item);
                            }}
                          >
                            扫码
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
                </div>
              );
            })}
          </div>
        )}

        {totalPages > 1 ? (
          <div className={styles.pager}>
            <button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
              上一页
            </button>
            <span>
              {page} / {totalPages}
            </span>
            <button type="button" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>
              下一页
            </button>
          </div>
        ) : null}
      </div>
    </AppLayout>
  );
};

export default MyOrdersPage;
