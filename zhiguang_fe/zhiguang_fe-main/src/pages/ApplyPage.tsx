import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import AppLayout from "@/components/layout/AppLayout";
import SaleApplicationFields, {
  emptySaleFields,
  prepareSaleApplication,
  validateSaleFields
} from "@/features/market/SaleApplicationFields";
import { ensurePrivateContent } from "@/features/market/privateContent";
import { approvalTone, formatFen, formatTime } from "@/features/market/applicationStatus";
import { marketService } from "@/services/marketService";
import { knowpostService } from "@/services/knowpostService";
import { useAuth } from "@/context/AuthContext";
import type { ApplicationRules, MyWork } from "@/types/market";
import styles from "./ApplyPage.module.css";

const DEFAULT_PAGE_SIZE = 10;
const PAGE_SIZE_OPTIONS = [10, 20, 50];

type BatchFailure = {
  title: string;
  message: string;
};

const ApplyPage = () => {
  const { tokens } = useAuth();
  const [works, setWorks] = useState<MyWork[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [jumpPage, setJumpPage] = useState("1");
  const [rules, setRules] = useState<ApplicationRules | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [failures, setFailures] = useState<BatchFailure[]>([]);

  const [selected, setSelected] = useState<Map<string, MyWork>>(new Map());
  const [formOpen, setFormOpen] = useState(false);
  const [fields, setFields] = useState(emptySaleFields);
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0, title: "" });

  const formRef = useRef<HTMLElement | null>(null);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback((signal?: AbortSignal) => {
    setLoading(true);
    setLoadError(null);
    Promise.all([
      marketService.myWorks(page, pageSize, signal),
      marketService.applicationRules(signal)
    ])
      .then(([worksPage, rule]) => {
        if (signal?.aborted) return;
        const items = worksPage.items ?? [];
        setWorks(items);
        setTotal(worksPage.total ?? 0);
        setRules(rule ?? null);
        // 刷新当前页时同步选中项：状态变了就更新，变为不可申请就从选择里移除。
        setSelected(prev => {
          if (prev.size === 0) return prev;
          let changed = false;
          const next = new Map(prev);
          items.forEach(work => {
            const existing = next.get(work.postId);
            if (!existing) return;
            if (!work.canApply) {
              next.delete(work.postId);
              changed = true;
            } else if (existing !== work) {
              next.set(work.postId, work);
              changed = true;
            }
          });
          return changed ? next : prev;
        });
      })
      .catch((err: unknown) => {
        if (!signal?.aborted) {
          setLoadError(err instanceof Error ? err.message : "加载作品失败，请稍后重试");
        }
      })
      .finally(() => {
        if (!signal?.aborted) setLoading(false);
      });
  }, [page, pageSize]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  useEffect(() => {
    setJumpPage(String(page));
  }, [page]);

  useEffect(() => {
    if (!loading && total > 0 && works.length === 0 && page > 1) {
      setPage(current => Math.max(1, current - 1));
    }
  }, [loading, total, works.length, page]);

  const pageTokens = useMemo<Array<number | "left" | "right">>(() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, index) => index + 1);
    }
    if (page <= 4) {
      return [1, 2, 3, 4, 5, 6, "right", totalPages];
    }
    if (page >= totalPages - 3) {
      return [1, "left", ...Array.from({ length: 6 }, (_, index) => totalPages - 5 + index)];
    }
    return [1, "left", page - 1, page, page + 1, "right", totalPages];
  }, [page, totalPages]);

  const canSelect = (work: MyWork) => Boolean(rules?.available && work.canApply);
  const eligibleOnPage = works.filter(canSelect);
  const selectedWorks = useMemo(
    () => Array.from(selected.values()).filter(work => work.canApply),
    [selected]
  );
  const selectedOnPage = works.filter(work => selected.has(work.postId));
  const allOnPageSelected =
    eligibleOnPage.length > 0 && eligibleOnPage.every(work => selected.has(work.postId));
  const someOnPageSelected = selectedOnPage.length > 0 && !allOnPageSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someOnPageSelected;
    }
  }, [someOnPageSelected]);

  useEffect(() => {
    if (formOpen && selectedWorks.length === 0) setFormOpen(false);
  }, [formOpen, selectedWorks.length]);

  const clearSelection = () => {
    if (submitting) return;
    setSelected(new Map());
    setFailures([]);
  };

  const toggleWork = (work: MyWork) => {
    if (!canSelect(work) || submitting) return;
    setSelected(prev => {
      const next = new Map(prev);
      if (next.has(work.postId)) next.delete(work.postId);
      else next.set(work.postId, work);
      return next;
    });
    setFailures([]);
  };

  const togglePage = () => {
    if (!rules?.available || submitting || eligibleOnPage.length === 0) return;
    setSelected(prev => {
      const next = new Map(prev);
      if (allOnPageSelected) {
        eligibleOnPage.forEach(work => next.delete(work.postId));
      } else {
        eligibleOnPage.forEach(work => next.set(work.postId, work));
      }
      return next;
    });
    setFailures([]);
  };

  const changePageSize = (value: number) => {
    setPageSize(value);
    setPage(1);
  };

  const submitJump = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const target = Number(jumpPage);
    if (!Number.isFinite(target) || target < 1) {
      setJumpPage(String(page));
      return;
    }
    setPage(Math.min(totalPages, Math.floor(target)));
  };

  const openForm = () => {
    if (!selectedWorks.length) return;
    setFields(emptySaleFields);
    setError(null);
    setMessage(null);
    setFailures([]);
    setFormOpen(true);
    window.requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  const submitBatch = async () => {
    if (!rules || !selectedWorks.length || submitting) return;

    let validated: ReturnType<typeof validateSaleFields>;
    try {
      validated = validateSaleFields(fields, rules);
    } catch (err) {
      setError(err instanceof Error ? err.message : "请检查申请信息");
      return;
    }
    if (!tokens?.accessToken) {
      setError("登录状态已失效，请重新登录");
      return;
    }

    setSubmitting(true);
    setError(null);
    setMessage(null);
    setFailures([]);

    const batch = selectedWorks;
    const failed: BatchFailure[] = [];
    let success = 0;
    let migrated = 0;

    try {
      for (let index = 0; index < batch.length; index += 1) {
        const work = batch[index];
        setProgress({ done: index, total: batch.length, title: work.title });
        try {
          const detail = await knowpostService.detail(work.postId, tokens.accessToken);
          if (detail.needsPrivateContent) {
            if (!detail.contentUrl) throw new Error("正文暂不可读，请刷新后重试");
            const content = await fetch(detail.contentUrl, { credentials: "omit" }).then(response => {
              if (!response.ok) throw new Error("正文读取失败，请稍后重试");
              return response.text();
            });
            await ensurePrivateContent(detail, content);
            migrated += 1;
          }
          const payload = await prepareSaleApplication(work.postId, validated, fields.attachment);
          await marketService.apply(work.postId, payload);
          success += 1;
        } catch (err) {
          failed.push({
            title: work.title,
            message: err instanceof Error ? err.message : "提交失败，请稍后重试"
          });
        }
      }
    } finally {
      setProgress({ done: batch.length, total: batch.length, title: "" });
      setSubmitting(false);
    }

    const parts: string[] = [];
    if (success > 0) parts.push(`已提交 ${success} 篇上架申请`);
    else parts.push("本次没有成功提交");
    if (failed.length > 0) parts.push(`${failed.length} 篇失败`);
    if (migrated > 0) {
      parts.push(`其中 ${migrated} 篇完成了正文迁移，审批前请删除旧公开正文并清理 CDN/代理缓存`);
    }
    setMessage(`${parts.join("；")}。`);
    setFailures(failed);
    setSelected(new Map());
    setFormOpen(false);
    setFields(emptySaleFields);
    window.scrollTo({ top: 0, behavior: "smooth" });
    void load();
  };

  return (
    <AppLayout variant="cardless">
      <div className={styles.page}>
        <header className={styles.header}>
          <div>
            <h1 className={styles.title}>商品申请</h1>
            <p className={styles.subtitle}>
              勾选作品后统一发起；一个表单会为每篇作品分别创建上架申请。提交申请后需要等待审批，请留意申请记录。
            </p>
          </div>
          <Link className={styles.linkButton} to="/applications">
            申请记录
          </Link>
        </header>

        <div className={styles.stats}>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>已售出</span>
            <strong className={styles.statValue}>{works.reduce((sum, w) => sum + (w.soldCount ?? 0), 0)} 份</strong>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>累计成交</span>
            <strong className={styles.statValue}>
              {formatFen(works.reduce((sum, w) => sum + (w.revenueFen ?? 0), 0))}
            </strong>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>作品总数</span>
            <strong className={styles.statValue}>{works.length} 篇</strong>
          </div>
        </div>

        {message ? <div className={styles.success}>{message}</div> : null}
        {!formOpen && error ? <div className={styles.error}>{error}</div> : null}

        {failures.length > 0 ? (
          <div className={styles.failureBox} role="alert">
            <strong>{failures.length} 篇未能提交</strong>
            <ul>
              {failures.slice(0, 6).map((failure, index) => (
                <li key={`${failure.title}-${index}`}>
                  <span>{failure.title}</span>
                  <em>{failure.message}</em>
                </li>
              ))}
            </ul>
            {failures.length > 6 ? <p>还有 {failures.length - 6} 篇未展示…</p> : null}
          </div>
        ) : null}

        {formOpen ? (
          <section ref={formRef} className={styles.formCard} aria-label="汇总上架申请">
            <div className={styles.formHead}>
              <div>
                <h2>汇总申请 · {selectedWorks.length} 篇</h2>
                <p className={styles.formSubtitle}>
                  {selectedWorks.slice(0, 4).map(work => `《${work.title}》`).join("、")}
                  {selectedWorks.length > 4 ? ` 等 ${selectedWorks.length} 篇` : ""}
                </p>
              </div>
              <button
                type="button"
                className={styles.cancel}
                onClick={() => setFormOpen(false)}
                disabled={submitting}
              >
                取消
              </button>
            </div>

            {error ? <div className={styles.error}>{error}</div> : null}

            {rules && !rules.available ? (
              <p className={styles.error}>当前暂未开放上架申请。</p>
            ) : (
              <>
                <fieldset className={styles.fieldset} disabled={submitting}>
                  <SaleApplicationFields values={fields} onChange={setFields} rules={rules ?? undefined} />
                </fieldset>

                {submitting ? (
                  <p className={styles.progress} role="status">
                    正在提交 {Math.min(progress.done + 1, progress.total)}/{progress.total}
                    {progress.title ? `：《${progress.title}》` : ""}
                  </p>
                ) : null}

                <div className={styles.formActions}>
                  <button
                    type="button"
                    className={styles.submit}
                    disabled={submitting || selectedWorks.length === 0}
                    onClick={() => void submitBatch()}
                  >
                    {submitting
                      ? `提交中 ${Math.min(progress.done + 1, progress.total)}/${progress.total}…`
                      : `提交 ${selectedWorks.length} 篇申请`}
                  </button>
                  <span className={styles.formHint}>
                    售价、限售份数、申请理由和附件会应用到全部选中作品
                  </span>
                </div>
              </>
            )}
          </section>
        ) : null}

        <section className={styles.worksCard} aria-label="我的作品">
          <div className={styles.toolbar}>
            <div className={styles.toolbarLeft}>
              <label className={styles.selectAll}>
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  checked={allOnPageSelected}
                  onChange={togglePage}
                  disabled={!rules?.available || eligibleOnPage.length === 0 || submitting}
                  aria-label="全选本页可申请作品"
                />
                <span>全选本页</span>
              </label>
              <span className={styles.selectedCount}>已选 {selectedWorks.length} 篇</span>
              {selectedWorks.length > 0 ? (
                <button
                  type="button"
                  className={styles.clearSelection}
                  onClick={clearSelection}
                  disabled={submitting}
                >
                  清空
                </button>
              ) : null}
            </div>
            <div className={styles.toolbarRight}>
              {rules && !rules.available ? (
                <span className={styles.closedHint}>当前暂未开放上架申请</span>
              ) : null}
              <button
                type="button"
                className={styles.batchButton}
                disabled={selectedWorks.length === 0 || !rules?.available || submitting || formOpen}
                onClick={openForm}
              >
                {formOpen
                  ? "填写申请中"
                  : `发起申请${selectedWorks.length > 0 ? `（${selectedWorks.length}）` : ""}`}
              </button>
            </div>
          </div>

          {loadError ? (
            <div className={styles.loadError}>
              {loadError}
              <button type="button" onClick={() => void load()} disabled={loading}>
                重试
              </button>
            </div>
          ) : loading ? (
            <div className={styles.placeholder}>加载中…</div>
          ) : works.length === 0 ? (
            <div className={styles.placeholder}>
              还没有已发布的知文
              <span>先去创作页发布一篇，再回来申请上架</span>
            </div>
          ) : (
            <div className={styles.table} role="table" aria-label="我的作品列表">
              <div className={clsx(styles.row, styles.rowHead)} role="row">
                <span className={styles.checkCell} role="columnheader" aria-label="选择" />
                <span role="columnheader">作品</span>
                <span role="columnheader">状态</span>
              </div>
              {works.map(work => {
                const selectable = canSelect(work);
                return (
                  <div
                    key={work.postId}
                    className={clsx(styles.row, !selectable && styles.rowMuted)}
                    role="row"
                  >
                    <span className={styles.checkCell} role="cell">
                      <input
                        type="checkbox"
                        checked={selected.has(work.postId)}
                        disabled={!selectable || submitting}
                        onChange={() => toggleWork(work)}
                        aria-label={`选择《${work.title}》`}
                      />
                    </span>
                    <div className={styles.workCell} role="cell">
                      <Link className={styles.workTitle} to={`/post/${work.postId}`}>
                        {work.title}
                      </Link>
                      <span className={styles.workMeta}>
                        {formatTime(work.publishTime)} · {work.visible === "public" ? "公开" : "仅自己可见"}
                      </span>
                    </div>
                    <div className={styles.statusCell} role="cell">
                      {work.approvalStatus ? (
                        <span className={clsx(styles.badge, styles[approvalTone(work.approvalStatus)])}>
                          {work.approvalStatusLabel ?? work.approvalStatus}
                        </span>
                      ) : (
                        <span className={clsx(styles.badge, styles.idle)}>未申请</span>
                      )}
                      {work.listingStatusLabel ? (
                        <span className={styles.listing}>{work.listingStatusLabel}</span>
                      ) : null}
                      {work.priceFen != null ? (
                        <span className={styles.price}>{formatFen(work.priceFen)}</span>
                      ) : null}
                      {work.soldCount > 0 ? (
                        <span className={styles.sold}>已售 {work.soldCount} 份</span>
                      ) : null}
                      {work.rejectReason ? (
                        <span className={styles.reject} title={work.rejectReason}>
                          被拒：{work.rejectReason}
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {!loadError && !loading && total > 0 ? (
            <div className={styles.pager}>
              <span className={styles.total}>共 {total} 篇</span>

              <label className={styles.pageSize}>
                <select
                  value={pageSize}
                  onChange={event => changePageSize(Number(event.target.value))}
                  aria-label="每页条数"
                >
                  {PAGE_SIZE_OPTIONS.map(size => (
                    <option key={size} value={size}>
                      {size}条/页
                    </option>
                  ))}
                </select>
              </label>

              <div className={styles.pagerButtons}>
                <button
                  type="button"
                  className={styles.pageArrow}
                  disabled={page <= 1}
                  onClick={() => setPage(current => Math.max(1, current - 1))}
                  aria-label="上一页"
                >
                  ‹
                </button>
                {pageTokens.map(token =>
                  typeof token === "number" ? (
                    <button
                      key={token}
                      type="button"
                      className={clsx(styles.pageButton, token === page && styles.pageActive)}
                      aria-current={token === page ? "page" : undefined}
                      onClick={() => setPage(token)}
                    >
                      {token}
                    </button>
                  ) : (
                    <span key={token} className={styles.ellipsis} aria-hidden="true">
                      …
                    </span>
                  )
                )}
                <button
                  type="button"
                  className={styles.pageArrow}
                  disabled={page >= totalPages}
                  onClick={() => setPage(current => Math.min(totalPages, current + 1))}
                  aria-label="下一页"
                >
                  ›
                </button>
              </div>

              <form className={styles.jump} onSubmit={submitJump}>
                <span>前往</span>
                <input
                  value={jumpPage}
                  onChange={event => setJumpPage(event.target.value.replace(/[^\d]/g, ""))}
                  inputMode="numeric"
                  maxLength={4}
                  aria-label="跳转页码"
                />
                <span>页</span>
              </form>
            </div>
          ) : null}
        </section>
      </div>
    </AppLayout>
  );
};

export default ApplyPage;
