import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import AppLayout from "@/components/layout/AppLayout";
import SaleApplicationFields, {
  emptySaleFields,
  prepareSaleApplication,
  validateSaleFields
} from "@/features/market/SaleApplicationFields";
import { approvalTone, formatFen, formatTime } from "@/features/market/applicationStatus";
import { marketService } from "@/services/marketService";
import type { ApplicationRules, MyWork } from "@/types/market";
import styles from "./ApplyPage.module.css";

const ApplyPage = () => {
  const [works, setWorks] = useState<MyWork[]>([]);
  const [rules, setRules] = useState<ApplicationRules | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [activePost, setActivePost] = useState<MyWork | null>(null);
  const [fields, setFields] = useState(emptySaleFields);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback((signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    Promise.all([
      marketService.myWorks(signal),
      marketService.applicationRules(signal)
    ])
      .then(([list, rule]) => {
        if (signal?.aborted) return;
        setWorks(list ?? []);
        setRules(rule ?? null);
      })
      .catch(() => {
        if (!signal?.aborted) setError("加载作品失败，请稍后重试");
      })
      .finally(() => {
        if (!signal?.aborted) setLoading(false);
      });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const openApply = (work: MyWork) => {
    setActivePost(work);
    setFields(emptySaleFields);
    setError(null);
    setMessage(null);
  };

  const submit = async () => {
    if (!activePost || !rules) return;
    setSubmitting(true);
    setError(null);
    try {
      const validated = validateSaleFields(fields, rules);
      const payload = await prepareSaleApplication(activePost.postId, validated, fields.attachment);
      await marketService.apply(activePost.postId, payload);
      setMessage(`已提交「${activePost.title}」的上架申请，等待审批`);
      setActivePost(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "提交失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppLayout variant="cardless">
      <div className={styles.page}>
        <header className={styles.header}>
          <div>
            <h1 className={styles.title}>商品申请</h1>
            <p className={styles.subtitle}>
              发布与申请是两件事：先发布知文，再在这里挑选作品申请上架、设置售价。
            </p>
          </div>
          <Link className={styles.linkButton} to="/applications">
            申请记录
          </Link>
        </header>

        {message ? <div className={styles.success}>{message}</div> : null}
        {error ? <div className={styles.error}>{error}</div> : null}

        {activePost ? (
          <section className={styles.formCard} aria-label="上架申请表单">
            <div className={styles.formHead}>
              <h2>{activePost.title}</h2>
              <button type="button" className={styles.cancel} onClick={() => setActivePost(null)}>
                取消
              </button>
            </div>
            {rules && !rules.available ? (
              <p className={styles.error}>当前暂未开放上架申请。</p>
            ) : (
              <>
                <SaleApplicationFields values={fields} onChange={setFields} rules={rules ?? undefined} />
                {activePost.rejectReason ? (
                  <p className={styles.reason}>上次被拒原因：{activePost.rejectReason}</p>
                ) : null}
                <button type="button" className={styles.submit} disabled={submitting} onClick={() => void submit()}>
                  {submitting ? "提交中…" : "提交上架申请"}
                </button>
              </>
            )}
          </section>
        ) : null}

        {loading ? (
          <div className={styles.placeholder}>加载中…</div>
        ) : works.length === 0 ? (
          <div className={styles.placeholder}>
            还没有已发布的知文
            <span>先去创作页发布一篇，再回来申请上架</span>
          </div>
        ) : (
          <div className={styles.list}>
            {works.map(work => (
              <article key={work.postId} className={styles.card}>
                <div className={styles.cardMain}>
                  <Link className={styles.cardTitle} to={`/post/${work.postId}`}>
                    {work.title}
                  </Link>
                  <span className={styles.meta}>
                    {formatTime(work.publishTime)} · {work.visible === "public" ? "公开" : "仅自己可见"}
                  </span>
                </div>

                <div className={styles.cardStatus}>
                  {work.approvalStatus ? (
                    <span className={clsx(styles.badge, styles[approvalTone(work.approvalStatus)])}>
                      {work.approvalStatusLabel}
                    </span>
                  ) : (
                    <span className={clsx(styles.badge, styles.idle)}>未申请</span>
                  )}
                  {work.listingStatus ? (
                    <span className={styles.listing}>{work.listingStatusLabel}</span>
                  ) : null}
                  {work.priceFen != null ? (
                    <span className={styles.price}>售价 {formatFen(work.priceFen)}</span>
                  ) : null}
                </div>

                <div className={styles.cardAction}>
                  {rules?.available && work.canApply ? (
                    <button type="button" className={styles.applyButton} onClick={() => openApply(work)}>
                      {work.approvalStatus === "REJECTED" ? "重新申请" : "申请上架"}
                    </button>
                  ) : (
                    <span className={styles.hint}>
                      {work.approvalStatus === "PENDING_NOTIFY" || work.approvalStatus === "PENDING_APPROVAL"
                        ? "审批中"
                        : work.approvalStatus === "APPROVED"
                          ? "已通过"
                          : "暂不可申请"}
                    </span>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
};

export default ApplyPage;
