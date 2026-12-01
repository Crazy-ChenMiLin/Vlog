import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { marketService } from "@/services/marketService";
import type { MarketNotice } from "@/types/market";
import styles from "./MarketNotices.module.css";

const messages = {
  APPROVAL_APPROVED: "收费申请已通过，知文已开售",
  APPROVAL_REJECTED: "收费申请未通过",
  ORDER_PAID: "付款成功，知文已解锁"
};

export default function MarketNotices() {
  const { user, tokens } = useAuth();
  const storageKey = user?.id ? `zhiguang-market-notice-${user.id}` : null;
  const [notice, setNotice] = useState<{ ownerKey: string; data: MarketNotice }>();
  const [cursor, setCursor] = useState<{ ownerKey: string; id: string }>();

  useEffect(() => {
    if (!storageKey || !tokens?.accessToken || notice?.ownerKey === storageKey) return;
    const controller = new AbortController();
    let lastSeen = cursor?.ownerKey === storageKey ? cursor.id : "0";
    if (lastSeen === "0") {
      try { lastSeen = localStorage.getItem(storageKey) ?? "0"; } catch { /* storage is optional */ }
    }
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
  }, [storageKey, tokens?.accessToken, notice?.ownerKey, cursor]);

  if (!storageKey || !tokens?.accessToken || !notice || notice.ownerKey !== storageKey) return null;
  const { data } = notice;
  function dismiss() {
    if (!storageKey) return;
    try { localStorage.setItem(storageKey, data.id); } catch { /* storage is optional */ }
    setCursor({ ownerKey: storageKey, id: data.id });
    setNotice(undefined);
  }
  return (
    <aside className={styles.notice} aria-label="收费通知" aria-live="polite">
      <strong>{messages[data.event]}</strong>
      <span>{data.title}{data.remark ? ` · ${data.remark}` : ""}</span>
      <div>
        <Link to={`/post/${data.postId}`} onClick={dismiss}>查看知文</Link>
        <button type="button" onClick={dismiss}>关闭</button>
      </div>
    </aside>
  );
}
