import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import { formatTime } from "@/features/market/applicationStatus";
import { marketService } from "@/services/marketService";
import type { MarketNotice } from "@/types/market";
import styles from "./MyMessagesPage.module.css";

const PAGE_SIZE = 20;

const EVENT_LABELS: Record<string, string> = {
  APPROVAL_APPROVED: "收费申请已通过",
  APPROVAL_REJECTED: "收费申请未通过",
  ORDER_PAID: "付款成功"
};

const EVENT_TONES: Record<string, string> = {
  APPROVAL_APPROVED: styles.good,
  APPROVAL_REJECTED: styles.bad,
  ORDER_PAID: styles.paid
};

const MyMessagesPage = () => {
  const [items, setItems] = useState<MarketNotice[]>([]);
  const [total, setTotal] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [lastReadId, setLastReadId] = useState("0");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [marking, setMarking] = useState(false);

  const load = useCallback(async (targetPage: number, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const resp = await marketService.noticesPage(targetPage, PAGE_SIZE, signal);
      setItems(resp.items ?? []);
      setTotal(resp.total ?? 0);
      setUnreadCount(resp.unreadCount ?? 0);
      setLastReadId(resp.lastReadId ?? "0");
      setPage(resp.page ?? targetPage);
    } catch (err) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : "加载消息失败");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(1, controller.signal);
    return () => controller.abort();
  }, [load]);

  const markAllRead = async () => {
    setMarking(true);
    try {
      const status = await marketService.markNoticesRead();
      setUnreadCount(status.unreadCount);
      setLastReadId(status.lastReadId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "标记已读失败");
    } finally {
      setMarking(false);
    }
  };

  const isUnread = (notice: MarketNotice) => {
    const id = Number(notice.id);
    const read = Number(lastReadId);
    return Number.isFinite(id) && Number.isFinite(read) && id > read;
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <AppLayout variant="cardless">
      <div className={styles.page}>
        <header className={styles.header}>
          <div>
            <h1 className={styles.title}>我的消息</h1>
            <p className={styles.subtitle}>
              {unreadCount > 0 ? `${unreadCount} 条未读 · 共 ${total} 条消息` : `共 ${total} 条消息`}
            </p>
          </div>
          <button
            type="button"
            className={styles.markReadButton}
            onClick={markAllRead}
            disabled={marking || unreadCount === 0}
          >
            {marking ? "处理中…" : "全部标为已读"}
          </button>
        </header>

        {error ? <div className={styles.error}>{error}</div> : null}

        {loading ? (
          <div className={styles.state}>加载中…</div>
        ) : items.length === 0 ? (
          <div className={styles.state}>
            <strong>暂无消息</strong>
            <span>收费申请通过、被拒或付款成功后，消息会出现在这里</span>
          </div>
        ) : (
          <ul className={styles.list}>
            {items.map(notice => (
              <li key={notice.id} className={isUnread(notice) ? `${styles.item} ${styles.itemUnread}` : styles.item}>
                <span className={styles.dot} aria-hidden="true" />
                <div className={styles.body}>
                  <div className={styles.itemHead}>
                    <span className={`${styles.badge} ${EVENT_TONES[notice.event] ?? ""}`}>
                      {EVENT_LABELS[notice.event] ?? notice.event}
                    </span>
                    <span className={styles.time}>{formatTime(notice.createdAt)}</span>
                  </div>
                  <Link className={styles.postTitle} to={`/post/${notice.postId}`}>
                    {notice.title}
                  </Link>
                  {notice.remark ? <p className={styles.remark}>{notice.remark}</p> : null}
                </div>
                <Link className={styles.action} to={`/post/${notice.postId}`}>
                  查看知文
                </Link>
              </li>
            ))}
          </ul>
        )}

        {totalPages > 1 ? (
          <div className={styles.pager}>
            <button type="button" disabled={page <= 1 || loading} onClick={() => void load(page - 1)}>
              上一页
            </button>
            <span>
              {page} / {totalPages}
            </span>
            <button type="button" disabled={page >= totalPages || loading} onClick={() => void load(page + 1)}>
              下一页
            </button>
          </div>
        ) : null}
      </div>
    </AppLayout>
  );
};

export default MyMessagesPage;
