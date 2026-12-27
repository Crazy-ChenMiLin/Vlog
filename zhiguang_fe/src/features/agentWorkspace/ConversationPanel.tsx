import type { AgentConversationDetail } from "@/types/agentWorkspace";
import styles from "./workspace.module.css";

const dateTimeFormat = new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short" });

export function WorkspaceTime({ iso }: { iso: string }) {
  const value = new Date(iso);
  return Number.isNaN(value.getTime()) ? <>-</> : <time className={styles.time} dateTime={iso}>{dateTimeFormat.format(value)}</time>;
}

export function WorkspaceReadError({ message, retry }: { message: string; retry: () => void }) {
  return <div className={styles.state} role="alert">{message} <button type="button" onClick={retry}>重试</button></div>;
}

export function ConversationPanel({ detail }: { detail: AgentConversationDetail }) {
  return (
    <>
      <h2>{detail.title}</h2>
      {detail.running && <p role="status">Agent 正在运行</p>}
      {detail.messages.length === 0 ? <p className={styles.state}>暂无消息</p> : (
        <ol className={styles.messages} aria-label="会话消息">
          {detail.messages.map(message => (
            <li key={message.id} className={styles.message}>
              <div className={styles.messageHeader}>
                <strong>{message.role === "assistant" ? "Agent" : "用户"}</strong>
                <WorkspaceTime iso={message.createdAt} />
              </div>
              <p>{message.content}</p>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
