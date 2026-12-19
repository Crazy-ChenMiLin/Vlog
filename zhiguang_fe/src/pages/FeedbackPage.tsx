import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import { apiFetch } from "@/services/apiClient";
import { useAuth } from "@/context/AuthContext";
import styles from "./FeedbackPage.module.css";

type Kind = "bug" | "feature" | "other";

type CreateResponse = { number: number; url: string };

type ToastInput =
  | { kind: "success"; created: CreateResponse }
  | { kind: "error"; message: string };

type FeedbackToast = ToastInput & { id: number };

type ToastItemProps = {
  toast: FeedbackToast;
  onDismiss: (id: number) => void;
};

const ToastItem = ({ toast, onDismiss }: ToastItemProps) => {
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(toast.id), toast.kind === "success" ? 10000 : 5000);
    return () => clearTimeout(timer);
  }, [onDismiss, toast.id, toast.kind]);

  return (
    <div className={`${styles.toast} ${toast.kind === "error" ? styles.toastError : ""}`} role={toast.kind === "error" ? "alert" : "status"}>
      <span className={styles.toastText}>
        {toast.kind === "success" ? (
          <>
            已创建 Issue #{toast.created.number}，
            <a href={toast.created.url} target="_blank" rel="noreferrer">
              去 GitHub 查看 ↗
            </a>
          </>
        ) : (
          toast.message
        )}
      </span>
      <button
        type="button"
        className={styles.toastClose}
        onClick={() => onDismiss(toast.id)}
        aria-label="关闭提示"
      >
        ×
      </button>
    </div>
  );
};

const FeedbackPage = () => {
  const { tokens } = useAuth();
  const location = useLocation();
  const [kind, setKind] = useState<Kind>("bug");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [expectation, setExpectation] = useState("");
  const [steps, setSteps] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [toasts, setToasts] = useState<FeedbackToast[]>([]);
  const [titleInvalid, setTitleInvalid] = useState(false);
  const [bodyInvalid, setBodyInvalid] = useState(false);
  const toastSeqRef = useRef(0);
  const titleRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  // 新弹窗追加在末尾，向下排列；每条各自计时消失，互不影响
  const pushToast = useCallback((input: ToastInput) => {
    const id = ++toastSeqRef.current;
    setToasts(prev => [...prev, { ...input, id }]);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts(prev => prev.filter(toast => toast.id !== id));
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const titleTooShort = title.trim().length < 4;
    const bodyTooShort = body.trim().length < 10;
    setTitleInvalid(titleTooShort);
    setBodyInvalid(bodyTooShort);
    if (titleTooShort) {
      pushToast({ kind: "error", message: "标题至少 4 个字" });
    }
    if (bodyTooShort) {
      pushToast({ kind: "error", message: "描述至少 10 个字，麻烦说清楚一点" });
    }
    if (titleTooShort || bodyTooShort) {
      if (titleTooShort) titleRef.current?.focus();
      else bodyRef.current?.focus();
      return;
    }
    setSubmitting(true);
    try {
      const resp = await apiFetch<CreateResponse>("/api/v1/feedback/issues", {
        method: "POST",
        body: {
          title: title.trim(),
          body: body.trim(),
          kind,
          pageUrl: window.location.origin + location.pathname,
          expectation: expectation.trim(),
          steps: steps.trim()
        },
        accessToken: tokens?.accessToken
      });
      pushToast({ kind: "success", created: resp });
      setTitle("");
      setBody("");
      setExpectation("");
      setSteps("");
    } catch (err) {
      const message = err instanceof Error ? err.message : "提交失败";
      pushToast({
        kind: "error",
        message: message.includes("TOO_MANY") || message.includes("频繁") ? "提交太频繁了，过一会儿再试" : message
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppLayout variant="cardless">
      <div className={styles.page}>
        <header className={styles.header}>
          <div>
            <h1 className={styles.title}>反馈与建议</h1>
            <p className={styles.subtitle}>
              提交后会直接创建到 GitHub 仓库，能公开跟进处理进度。
            </p>
          </div>
        </header>

        {toasts.length > 0 ? (
          <div className={styles.toastStack}>
            {toasts.map(toast => (
              <ToastItem key={toast.id} toast={toast} onDismiss={dismissToast} />
            ))}
          </div>
        ) : null}

        <form className={styles.form} onSubmit={submit}>
          <div className={styles.row}>
            <label className={styles.field}>
              <span>类型</span>
              <select value={kind} onChange={e => setKind(e.target.value as Kind)}>
                <option value="bug">问题反馈</option>
                <option value="feature">功能建议</option>
                <option value="other">其他</option>
              </select>
            </label>

            <label className={styles.field}>
              <span>标题<span className={styles.required} aria-hidden="true">*</span></span>
              <input
                ref={titleRef}
                className={titleInvalid ? styles.invalid : undefined}
                value={title}
                onChange={e => {
                  setTitle(e.target.value);
                  if (titleInvalid) setTitleInvalid(false);
                }}
                placeholder="问题简要"
                maxLength={120}
                aria-required="true"
                aria-invalid={titleInvalid}
              />
            </label>
          </div>

          <label className={styles.field}>
            <span>详细描述<span className={styles.required} aria-hidden="true">*</span></span>
            <textarea
              ref={bodyRef}
              className={bodyInvalid ? styles.invalid : undefined}
              value={body}
              onChange={e => {
                setBody(e.target.value);
                if (bodyInvalid) setBodyInvalid(false);
              }}
              placeholder="复现步骤、预期结果、实际结果；附上截图链接更好"
              rows={7}
              maxLength={4000}
              aria-required="true"
              aria-invalid={bodyInvalid}
            />
          </label>

          <label className={styles.field}>
            <span>期望行为（选填）</span>
            <textarea
              value={expectation}
              onChange={e => setExpectation(e.target.value)}
              placeholder="期望的正确表现，例如：点击返回后回到原帖子详情页，不丢失滚动位置"
              rows={3}
              maxLength={1000}
            />
          </label>

          <label className={styles.field}>
            <span>复现步骤（选填）</span>
            <textarea
              value={steps}
              onChange={e => setSteps(e.target.value)}
              placeholder="1. 打开某篇帖子 2. 滚动到底部 3. 点击返回"
              rows={3}
              maxLength={1000}
            />
          </label>

          <button type="submit" className={styles.submit} disabled={submitting}>
            {submitting ? "提交中…" : "提交"}
          </button>
        </form>
      </div>
    </AppLayout>
  );
};

export default FeedbackPage;
