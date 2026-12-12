import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import { apiFetch } from "@/services/apiClient";
import { useAuth } from "@/context/AuthContext";
import styles from "./FeedbackPage.module.css";

type Kind = "bug" | "feature" | "other";

type CreateResponse = { number: number; url: string };

const FeedbackPage = () => {
  const { tokens } = useAuth();
  const location = useLocation();
  const [kind, setKind] = useState<Kind>("bug");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreateResponse | null>(null);

  // 成功弹窗 10 秒后自动消失；手动关闭会清掉计时器
  useEffect(() => {
    if (!created) return;
    const timer = setTimeout(() => setCreated(null), 10000);
    return () => clearTimeout(timer);
  }, [created]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setCreated(null);
    if (title.trim().length < 4) {
      setError("标题至少 4 个字");
      return;
    }
    if (body.trim().length < 10) {
      setError("描述至少 10 个字，麻烦说清楚一点");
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
          pageUrl: window.location.origin + location.pathname
        },
        accessToken: tokens?.accessToken
      });
      setCreated(resp);
      setTitle("");
      setBody("");
    } catch (err) {
      const message = err instanceof Error ? err.message : "提交失败";
      setError(message.includes("TOO_MANY") || message.includes("频繁") ? "提交太频繁了，过一会儿再试" : message);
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

        {created ? (
          <div className={styles.toast} role="status">
            <span className={styles.toastText}>
              已创建 Issue #{created.number}，
              <a href={created.url} target="_blank" rel="noreferrer">
                去 GitHub 查看 ↗
              </a>
            </span>
            <button
              type="button"
              className={styles.toastClose}
              onClick={() => setCreated(null)}
              aria-label="关闭提示"
            >
              ×
            </button>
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
              <span>标题</span>
              <input
                value={title}
                onChange={e => setTitle(e.target.value)}
                placeholder="一句话说清问题，例如：详情页图片加载不出来"
                maxLength={120}
              />
            </label>
          </div>

          <label className={styles.field}>
            <span>详细描述</span>
            <textarea
              value={body}
              onChange={e => setBody(e.target.value)}
              placeholder="复现步骤、预期结果、实际结果；附上截图链接更好"
              rows={7}
              maxLength={4000}
            />
          </label>

          {error ? <div className={styles.error}>{error}</div> : null}

          <button type="submit" className={styles.submit} disabled={submitting}>
            {submitting ? "提交中…" : "提交到 GitHub"}
          </button>
        </form>
      </div>
    </AppLayout>
  );
};

export default FeedbackPage;
