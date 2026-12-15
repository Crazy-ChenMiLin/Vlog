import { useCallback, useEffect, useState } from "react";
import AppLayout from "@/components/layout/AppLayout";
import { useButtonPermission } from "@/hooks/useButtonPermission";
import { adminService } from "@/services/adminService";
import { ADMIN_PERMISSIONS } from "@/utils/permission";
import type { AdminProductItem, AdminProductPage } from "@/types/admin";
import styles from "./AdminProductsPage.module.css";

const PAGE_SIZE_OPTIONS = [10, 20, 50];

const STATUS_LABELS: Record<string, string> = {
  published: "已发布",
  draft: "草稿",
  deleted: "已删除"
};

const VISIBLE_LABELS: Record<string, string> = {
  public: "公开",
  private: "私密",
  paid: "付费"
};

const formatTime = (value?: string | null): string => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
};

const AdminProductsPage = () => {
  const hasPermission = useButtonPermission();
  const canDelete = hasPermission(ADMIN_PERMISSIONS.PRODUCT_DELETE);

  const [data, setData] = useState<AdminProductPage>({ items: [], total: 0, page: 1, size: 10 });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [keyword, setKeyword] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const response = await adminService.listProducts({ page, size, keyword: search }, signal);
        setData(response);
      } catch (cause) {
        if ((cause as { name?: string })?.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "商品列表加载失败");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [page, size, search]
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(data.total / size));

  const submitSearch = () => {
    setPage(1);
    setSearch(keyword.trim());
  };

  const handleDelete = async (item: AdminProductItem) => {
    if (!canDelete || deletingId) return;
    if (!window.confirm(`确认删除《${item.title || "无标题商品"}》吗？删除后不可恢复。`)) return;

    setDeletingId(item.id);
    setError(null);
    setNotice(null);
    try {
      await adminService.deleteProduct(item.id);
      setNotice(`已删除《${item.title || "无标题商品"}》`);
      if (data.items.length === 1 && page > 1) {
        setPage(current => current - 1);
      } else {
        await load();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "删除失败");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <AppLayout variant="cardless">
      <div className={styles.page}>
        <header className={styles.header}>
          <div>
            <div className={styles.titleRow}>
              <h1 className={styles.title}>商品管理</h1>
              <span className={styles.adminBadge}>管理员</span>
            </div>
            <p className={styles.subtitle}>
              管理全站知文商品，可查看作者与发布状态，并删除违规或无效内容。
            </p>
          </div>
        </header>

        <form
          className={styles.search}
          onSubmit={event => {
            event.preventDefault();
            submitSearch();
          }}
        >
          <input
            className={styles.searchInput}
            value={keyword}
            onChange={event => setKeyword(event.target.value)}
            placeholder="搜索商品标题或作者"
            aria-label="搜索商品标题或作者"
          />
          <button type="submit" className={styles.searchButton}>
            搜索
          </button>
          {search ? (
            <button
              type="button"
              className={styles.clearButton}
              onClick={() => {
                setKeyword("");
                setPage(1);
                setSearch("");
              }}
            >
              清空
            </button>
          ) : null}
        </form>

        {notice ? <div className={styles.success}>{notice}</div> : null}
        {error ? <div className={styles.error} role="alert">{error}</div> : null}

        <div className={styles.tableCard}>
          <div className={styles.tableWrap}>
            {loading && data.items.length === 0 ? (
              <div className={styles.empty}>正在加载商品…</div>
            ) : data.items.length === 0 ? (
              <div className={styles.empty}>{search ? "没有匹配的商品" : "暂无商品"}</div>
            ) : (
              <table className={styles.table} aria-label="商品列表">
                <thead>
                  <tr>
                    <th className={styles.colTitle}>商品标题</th>
                    <th className={styles.colId}>ID</th>
                    <th className={styles.colAuthor}>作者</th>
                    <th className={styles.colStatus}>状态</th>
                    <th className={styles.colVisible}>可见性</th>
                    <th className={styles.colTime}>发布时间</th>
                    <th className={styles.colAction}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map(item => (
                    <tr key={item.id}>
                      <td className={styles.colTitle}>
                        <strong className={styles.titleText} title={item.title || "（无标题商品）"}>
                          {item.title || "（无标题商品）"}
                        </strong>
                      </td>
                      <td className={styles.colId}>
                        <span className={styles.meta}>#{item.id}</span>
                      </td>
                      <td className={styles.colAuthor}>
                        <span className={styles.authorText} title={item.authorNickname || "-"}>
                          {item.authorNickname || "-"}
                        </span>
                      </td>
                      <td className={styles.colStatus}>
                        <span className={styles.status} data-status={item.status}>
                          {STATUS_LABELS[item.status] ?? item.status}
                        </span>
                      </td>
                      <td className={styles.colVisible}>
                        {VISIBLE_LABELS[item.visible] ?? item.visible ?? "-"}
                      </td>
                      <td className={styles.colTime}>
                        {formatTime(item.publishTime ?? item.createTime) || "-"}
                      </td>
                      <td className={styles.colAction}>
                        {canDelete ? (
                          <button
                            type="button"
                            className={styles.deleteButton}
                            disabled={deletingId === item.id}
                            onClick={() => void handleDelete(item)}
                          >
                            {deletingId === item.id ? "删除中…" : "删除"}
                          </button>
                        ) : (
                          <span className={styles.noPermission}>无删除权限</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <footer className={styles.tableFooter}>
            <span className={styles.total}>共 {data.total} 条</span>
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

export default AdminProductsPage;
