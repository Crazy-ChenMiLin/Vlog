import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import { formatTime } from "@/features/market/applicationStatus";
import { marketService } from "@/services/marketService";
import type { MarketNotice } from "@/types/market";
import styles from "./MyMessagesPage.module.css";

const PAGE_SIZE_OPTIONS = [10, 20, 50];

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
  const [size, setSize] = useState(20);
  const [eventFilter, setEventFilter] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [marking, setMarking] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const resp = await marketService.noticesPage(
          {
            page,
            size,
            event: eventFilter || undefined,
            unreadOnly: unreadOnly || undefined,
            keyword: search || undefined
          },
          signal
        );
        setItems(resp.items ?? []);
        setTotal(resp.total ?? 0);
        setUnreadCount(resp.unreadCount ?? 0);
        setLastReadId(resp.lastReadId ?? "0");
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : "加载消息失败");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [page, size, eventFilter, unreadOnly, search]
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const markAllRead = async () => {
    setMarking(true);
    try {
      const status = await marketService.markNoticesRead();
      setUnreadCount(status.unreadCount);
      setLastReadId(status.lastReadId);
      if (unreadOnly) {
        if (page !== 1) {
          setPage(1);
        } else {
          await load();
        }
      }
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

  const submitSearch = () => {
    setPage(1);
    setSearch(keyword.trim());
  };

  const clearFilters = () => {
    setEventFilter("");
    setUnreadOnly(false);
    setKeyword("");
    setSearch("");
    setPage(1);
  };

  const hasActiveFilters = Boolean(eventFilter || unreadOnly || search);
  const totalPages = Math.max(1, Math.ceil(total / size));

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

        <form
          className={styles.toolbar}
          onSubmit={event => {
            event.preventDefault();
            submitSearch();
          }}
        >
          <select
            className={styles.filterSelect}
            value={unreadOnly ? "unread" : "all"}
            onChange={event => {
              setUnreadOnly(event.target.value === "unread");
              setPage(1);
            }}
            aria-label="阅读状态筛选"
          >
            <option value="all">全部消息</option>
            <option value="unread">仅看未读</option>
          </select>

          <select
            className={styles.filterSelect}
            value={eventFilter}
            onChange={event => {
              setEventFilter(event.target.value);
              setPage(1);
            }}
            aria-label="消息类型筛选"
          >
            <option value="">全部状态</option>
            {Object.entries(EVENT_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>

          <input
            className={styles.searchInput}
            value={keyword}
            onChange={event => setKeyword(event.target.value)}
            placeholder="搜索知文标题或说明"
            aria-label="搜索知文标题或说明"
          />

          <button type="submit" className={styles.searchButton}>
            搜索
          </button>

          {hasActiveFilters || keyword ? (
            <button type="button" className={styles.clearButton} onClick={clearFilters}>
              清空
            </button>
          ) : null}
        </form>

        {error ? <div className={styles.error} role="alert">{error}</div> : null}

        <div className={styles.tableCard}>
          <div className={styles.tableWrap}>
            {loading && items.length === 0 ? (
              <div className={styles.empty}>正在加载消息…</div>
            ) : items.length === 0 ? (
              <div className={styles.empty}>
                <strong>{hasActiveFilters ? "没有匹配的消息" : "暂无消息"}</strong>
                <span>
                  {hasActiveFilters
                    ? "试试调整筛选条件或清空搜索关键词"
                    : "收费申请通过、被拒或付款成功后，消息会出现在这里"}
                </span>
              </div>
            ) : (
              <table className={styles.table} aria-label="我的消息列表">
                <thead>
                  <tr>
                    <th className={styles.colTitle}>知文标题</th>
                    <th className={styles.colRemark}>说明</th>
                    <th className={styles.colTime}>通知时间</th>
                    <th className={styles.colStatus}>状态</th>
                    <th className={styles.colAction}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map(notice => {
                    const unread = isUnread(notice);
                    return (
                      <tr key={notice.id} className={unread ? styles.rowUnread : undefined}>
                        <td className={styles.colTitle}>
                          <Link className={styles.postTitle} to={`/post/${notice.postId}`} title={notice.title}>
                            {notice.title}
                          </Link>
                        </td>
                        <td className={styles.colRemark}>
                          {notice.remark ? (
                            <span className={styles.remark} title={notice.remark}>
                              {notice.remark}
                            </span>
                          ) : (
                            <span className={styles.emptyCell}>-</span>
                          )}
                        </td>
                        <td className={styles.colTime}>
                          <span className={styles.time}>{formatTime(notice.createdAt) || "-"}</span>
                        </td>
                        <td className={styles.colStatus}>
                          <div className={styles.statusCell}>
                            <span
                              className={unread ? `${styles.dot} ${styles.dotUnread}` : styles.dot}
                              aria-label={unread ? "未读" : "已读"}
                              title={unread ? "未读" : "已读"}
                            />
                            <span className={`${styles.badge} ${EVENT_TONES[notice.event] ?? ""}`}>
                              {EVENT_LABELS[notice.event] ?? notice.event}
                            </span>
                          </div>
                        </td>
                        <td className={styles.colAction}>
                          <Link className={styles.action} to={`/post/${notice.postId}`}>
                            查看知文
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          <footer className={styles.tableFooter}>
            <span className={styles.totalText}>共 {total} 条</span>
            <div className={styles.pager}>
              <label className={styles.pageSize}>
                <select
                  value={size}
                  onChange={event => {
                    setSize(Number(event.target.value));
                    setPage(1);
                  }}
                  aria-label="每页条数"
                >
                  {PAGE_SIZE_OPTIONS.map(option => (
                    <option key={option} value={option}>
                      {option} 条/页
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className={styles.pageButton}
                disabled={page <= 1 || loading}
                onClick={() => setPage(current => Math.max(1, current - 1))}
                aria-label="上一页"
              >
                ‹
              </button>
              <span className={styles.pageIndicator}>
                {page} / {totalPages}
              </span>
              <button
                type="button"
                className={styles.pageButton}
                disabled={page >= totalPages || loading}
                onClick={() => setPage(current => Math.min(totalPages, current + 1))}
                aria-label="下一页"
              >
                ›
              </button>
            </div>
          </footer>
        </div>
      </div>
    </AppLayout>
  );
};

export default MyMessagesPage;
