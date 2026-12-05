import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import clsx from "clsx";
import { marketService } from "@/services/marketService";
import type { MyApplication } from "@/types/market";
import {
  APPROVAL_LABELS,
  LISTING_LABELS,
  approvalTone,
  formatFen,
  formatTime,
  listingAction,
  listingTone
} from "@/features/market/applicationStatus";
import styles from "./MyApplicationsPage.module.css";

const PAGE_SIZE = 20;

const MyApplicationsPage = () => {
  const [items, setItems] = useState<MyApplication[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [approvalStatus, setApprovalStatus] = useState("");
  const [listingStatus, setListingStatus] = useState("");
  const [keyword, setKeyword] = useState("");
  const [searching, setSearching] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const load = useCallback(
    (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      marketService
        .myApplications(
          { approvalStatus, listingStatus, keyword: searching, page, size: PAGE_SIZE },
          signal
        )
        .then(resp => {
          if (signal?.aborted) return;
          setItems(resp.items ?? []);
          setTotal(resp.total ?? 0);
        })
        .catch(() => {
          if (!signal?.aborted) setError("加载申请列表失败，请稍后重试");
        })
        .finally(() => {
          if (!signal?.aborted) setLoading(false);
        });
    },
    [approvalStatus, listingStatus, searching, page]
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const changeListing = async (item: MyApplication) => {
    const action = listingAction(item.approvalStatus, item.listingStatus);
    if (!action) return;
    setPendingId(item.id);
    setError(null);
    try {
      const updated = await marketService.changeStatus(item.listingId, action);
      setItems(prev =>
        prev.map(row =>
          row.id === item.id
            ? {
                ...row,
                listingStatus: updated.status,
                listingStatusLabel: LISTING_LABELS[updated.status] ?? updated.status,
                finalPriceFen: row.finalPriceFen ?? row.requestedPriceFen
              }
            : row
        )
      );
    } catch {
      setError(action === "ON_SALE" ? "上架失败，请稍后重试" : "停售失败，请稍后重试");
    } finally {
      setPendingId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <AppLayout variant="cardless">
      <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>商品申请</h1>
          <p className={styles.subtitle}>
            共 {total} 条 · 审批状态与上架状态分列展示
          </p>
        </div>
        <Link className={styles.createLink} to="/apply">
          申请上架
        </Link>
      </header>

      <div className={styles.filters}>
        <label className={styles.field}>
          <span>审批状态</span>
          <select
            value={approvalStatus}
            onChange={event => {
              setApprovalStatus(event.target.value);
              setPage(1);
            }}
          >
            <option value="">全部</option>
            {Object.entries(APPROVAL_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label className={styles.field}>
          <span>上架状态</span>
          <select
            value={listingStatus}
            onChange={event => {
              setListingStatus(event.target.value);
              setPage(1);
            }}
          >
            <option value="">全部</option>
            {Object.entries(LISTING_LABELS).map(([value, label]) => (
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
            placeholder="按知文标题搜索"
            aria-label="按知文标题搜索"
          />
          <button type="submit">搜索</button>
        </form>
      </div>

      {error ? (
        <div className={styles.error}>
          {error}
          <Link className={styles.relogin} to="/login">重新登录</Link>
        </div>
      ) : null}

      {loading ? (
        <div className={styles.placeholder}>加载中…</div>
      ) : items.length === 0 ? (
        <div className={styles.placeholder}>
          还没有申请记录
          <span>在知文详情页申请收费上架后，会出现在这里</span>
        </div>
      ) : (
        <div className={styles.table} role="table" aria-label="我的申请列表">
          <div className={styles.rowHead} role="row">
            <span role="columnheader">知文</span>
            <span role="columnheader">申请信息</span>
            <span role="columnheader">审批状态</span>
            <span role="columnheader">上架状态</span>
            <span role="columnheader">操作</span>
          </div>
          {items.map(item => (
            <div key={item.id} className={styles.row} role="row">
              <div className={styles.titleCell} role="cell">
                <Link to={`/post/${item.postId}`}>{item.title}</Link>
                <span className={styles.time}>{formatTime(item.createdAt)}</span>
              </div>

              <div className={styles.priceCell} role="cell">
                <span>{formatFen(item.requestedPriceFen)}</span>
                <span className={styles.muted}>
                  {item.requestedTotalStock == null ? "不限量" : `限 ${item.requestedTotalStock} 份`}
                </span>
              </div>

              <div role="cell">
                <span className={clsx(styles.badge, styles[approvalTone(item.approvalStatus)])}>
                  {item.approvalStatusLabel || APPROVAL_LABELS[item.approvalStatus]}
                </span>
                {item.rejectReason ? (
                  <span className={styles.reason}>{item.rejectReason}</span>
                ) : null}
              </div>

              <div role="cell">
                <span className={clsx(styles.badge, styles[listingTone(item.listingStatus)])}>
                  {item.listingStatusLabel || LISTING_LABELS[item.listingStatus]}
                </span>
                {item.finalPriceFen != null ? (
                  <span className={styles.muted}>售价 {formatFen(item.finalPriceFen)}</span>
                ) : null}
              </div>

              <div role="cell" className={styles.actionCell}>
                {(() => {
                  const action = listingAction(item.approvalStatus, item.listingStatus);
                  if (!action) return <span className={styles.muted}>—</span>;
                  const busy = pendingId === item.id;
                  return (
                    <button
                      type="button"
                      className={styles.actionButton}
                      disabled={busy}
                      onClick={() => void changeListing(item)}
                    >
                      {busy ? "处理中…" : action === "ON_SALE" ? "上架" : "停售"}
                    </button>
                  );
                })()}
              </div>
            </div>
          ))}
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

export default MyApplicationsPage;
