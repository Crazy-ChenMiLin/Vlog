import { useEffect, useRef, useState } from "react";
import type { ApplicationRules, MyWork } from "@/types/market";
import SaleApplicationFields, {
  getSaleFieldErrors
} from "./SaleApplicationFields";
import type { SaleFieldErrors, SaleFields } from "./SaleApplicationFields";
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
  const [fieldErrors, setFieldErrors] = useState<SaleFieldErrors>({});
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const submittingRef = useRef(submitting);
  submittingRef.current = submitting;

  useEffect(() => {
    if (open) setFieldErrors({});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submittingRef.current) onCloseRef.current();
    };
    document.addEventListener("keydown", handleKeyDown);
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus && document.contains(previousFocus)) previousFocus.focus();
    };
  }, [open]);

  if (!open) return null;

  const handleFieldChange = (next: SaleFields) => {
    setFieldErrors(prev => {
      if (Object.keys(prev).length === 0) return prev;
      const cleared = { ...prev };
      if (next.price !== values.price) delete cleared.price;
      if (next.stock !== values.stock) delete cleared.stock;
      if (next.reason !== values.reason) delete cleared.reason;
      if (next.attachment !== values.attachment) delete cleared.attachment;
      return cleared;
    });
    onChange(next);
  };

  const handleSubmit = () => {
    if (!rules?.available || submitting || works.length === 0) return;
    const nextErrors = getSaleFieldErrors(values, rules);
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }
    setFieldErrors({});
    onSubmit();
  };

  const selectedSummary = works.length > 2
    ? `${works[0].title} 等 ${works.length} 篇`
    : works.map(work => work.title).join("、");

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
          <h2 id="sale-application-title" className={styles.title}>发起商品申请</h2>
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

        {rules && !rules.available ? (
          <p className={styles.unavailable}>当前暂未开放上架申请。</p>
        ) : (
          <>
            <div className={styles.selected}>
              <span className={styles.selectedLabel}>作品</span>
              <span
                className={styles.selectedValue}
                title={works.map(work => work.title).join("\n")}
              >
                {selectedSummary || "—"}
              </span>
            </div>

            <fieldset className={styles.fields} disabled={submitting}>
              <SaleApplicationFields
                values={values}
                onChange={handleFieldChange}
                rules={rules ?? undefined}
                errors={fieldErrors}
              />
            </fieldset>

            {submitting ? (
              <p className={styles.progress} role="status">
                正在提交 {Math.min(progress.done + 1, progress.total)}/{progress.total}
                {progress.title ? `：《${progress.title}》` : ""}
              </p>
            ) : null}

            {error ? <p className={styles.formError} role="alert">{error}</p> : null}

            <footer className={styles.footer}>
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
                disabled={submitting || works.length === 0 || !rules?.available}
                onClick={handleSubmit}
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
