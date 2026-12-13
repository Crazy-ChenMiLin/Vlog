import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { marketService } from "@/services/marketService";
import type { MarketNotice } from "@/types/market";
import styles from "./MarketNotices.module.css";

const messages = {
  APPROVAL_APPROVED: "收费申请已通过，知文已开售",
  APPROVAL_REJECTED: "收费申请未通过",
  ORDER_PAID: "付款成功，知文已解锁"
};

const AUTO_DISMISS_MS = 8000;

/**
 * 新消息轻提示：只做「有新消息」的即时提醒，自动消失、不挡内容；
 * 完整消息列表在「我的消息」页（/messages）。
 */
export default function MarketNotices() {
  const { user, tokens } = useAuth();
  const navigate = useNavigate();
  const storageKey = user?.id ? `zhiguang-market-notice-${user.id}` : null;
  const [notice, setNotice] = useState<{ ownerKey: string; data: MarketNotice }>();

  useEffect(() => {
    if (!storageKey || !tokens?.accessToken || notice?.ownerKey === storageKey) return;
    const controller = new AbortController();
    let lastSeen = "0";
    try { lastSeen = localStorage.getItem(storageKey) ?? "0"; } catch { /* storage is optional */ }
    if (!/^\d+$/.test(lastSeen)) lastSeen = "0";
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const updates = await marketService.nextNotice(lastSeen, controller.signal);
        if (controller.signal.aborted) return;
        if (updates?.[0]) {
          setNotice({ ownerKey: storageKey, data: updates[0] });
          return;
        }
      } catch {
        if (controller.signal.aborted) return;
      }
      timer = setTimeout(poll, 30000);
    };
    void poll();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [storageKey, tokens?.accessToken, notice?.ownerKey]);

  // 轻提示：8 秒后自动消失，避免长期遮挡页面内容
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => {
      if (storageKey) {
        try { localStorage.setItem(storageKey, notice.data.id); } catch { /* storage is optional */ }
      }
      setNotice(undefined);
    }, AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [notice, storageKey]);

  if (!storageKey || !tokens?.accessToken || !notice || notice.ownerKey !== storageKey) return null;
  const { data } = notice;

  const dismiss = () => {
    if (storageKey) {
      try { localStorage.setItem(storageKey, data.id); } catch { /* storage is optional */ }
    }
    setNotice(undefined);
  };

  return (
    <aside className={styles.notice} aria-label="新消息提示" aria-live="polite">
      <strong>{messages[data.event]}</strong>
      <span>{data.title}{data.remark ? ` · ${data.remark}` : ""}</span>
      <div>
        <button
          type="button"
          className={styles.primary}
          onClick={() => { dismiss(); navigate("/messages"); }}
        >
          查看消息
        </button>
        <Link to={`/post/${data.postId}`} onClick={dismiss}>查看知文</Link>
        <button type="button" onClick={dismiss}>忽略</button>
      </div>
    </aside>
  );
}
