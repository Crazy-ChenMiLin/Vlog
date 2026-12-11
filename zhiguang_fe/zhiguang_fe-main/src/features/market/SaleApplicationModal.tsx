import { useEffect, useRef } from "react";
import type { ApplicationRules, MyWork } from "@/types/market";
import { formatTime } from "@/features/market/applicationStatus";
import SaleApplicationFields from "./SaleApplicationFields";
import type { SaleFields } from "./SaleApplicationFields";
import styles from "./SaleApplicationModal.module.css";

type SaleApplicationModalProps = {
  open: boolean;
  works: MyWork[];
  values: SaleFields;
  onChange: (values: SaleFields) => void;
  rules: ApplicationRules | null;
  error: string | null;
  submitting: boolean;
  progress: { done: number; total: number; title: string };
  onSubmit: () => void;
  onClose: () => void;
};

const SaleApplicationModal = ({
  open,
  works,
  values,
  onChange,
  rules,
  error,
  submitting,
  progress,
  onSubmit,
  onClose
}: SaleApplicationModalProps) => {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus && document.contains(previousFocus)) previousFocus.focus();
    };
  }, [open, submitting, onClose]);

  if (!open) return null;

  return (
    <div
      className={styles.backdrop}
      onClick={event => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sale-application-title"
        tabIndex={-1}
      >
        <header className={styles.header}>
          <div>
            <h2 id="sale-application-title" className={styles.title}>发起商品申请</h2>
            <p className={styles.subtitle}>
              已勾选 {works.length} 篇作品 · 填写的信息会应用到全部选中作品，提交后等待审批
            </p>
          </div>
          <button
            type="button"
            className={styles.close}
            onClick={onClose}
            disabled={submitting}
            aria-label="关闭弹窗"
          >
            ×
          </button>
        </header>

        <div className={styles.selected}>
          <div className={styles.selectedList}>
            {works.slice(0, 3).map(work => (
              <div className={styles.selectedItem} key={work.postId}>
                <span className={styles.selectedTitle}>{work.title}</span>
                <span className={styles.selectedMeta}>
                  {formatTime(work.publishTime)} · {work.visible === "public" ? "公开" : "仅自己可见"}
                </span>
              </div>
            ))}
            {works.length > 3 ? (
              <span className={styles.selectedMore}>等 {works.length} 篇</span>
            ) : null}
          </div>
          <span className={styles.selectedCount}>已选 {works.length} 篇</span>
        </div>

        {error ? <div className={styles.error}>{error}</div> : null}

        {rules && !rules.available ? (
          <p className={styles.error}>当前暂未开放上架申请。</p>
        ) : (
          <>
            <fieldset className={styles.fields} disabled={submitting}>
              <SaleApplicationFields values={values} onChange={onChange} rules={rules ?? undefined} />
            </fieldset>

            {submitting ? (
              <p className={styles.progress} role="status">
                正在提交 {Math.min(progress.done + 1, progress.total)}/{progress.total}
                {progress.title ? `：《${progress.title}》` : ""}
              </p>
            ) : null}

            <footer className={styles.footer}>
              <span className={styles.note}>
                售价、限售份数、申请理由和附件会应用到全部选中作品
              </span>
              <button
                type="button"
                className={styles.cancel}
                onClick={onClose}
                disabled={submitting}
              >
                取消
              </button>
              <button
                type="button"
                className={styles.submit}
                disabled={submitting || works.length === 0}
                onClick={onSubmit}
              >
                {submitting
                  ? `提交中 ${Math.min(progress.done + 1, progress.total)}/${progress.total}…`
                  : `提交 ${works.length} 篇申请`}
              </button>
            </footer>
          </>
        )}
      </div>
    </div>
  );
};

export default SaleApplicationModal;
