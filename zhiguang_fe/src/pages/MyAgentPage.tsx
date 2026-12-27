import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import { ConversationPanel, WorkspaceReadError, WorkspaceTime } from "@/features/agentWorkspace/ConversationPanel";
import { useAgentRead, useAgentWorkspaceSession, useWorkspaceToasts, WorkspaceToasts } from "@/features/agentWorkspace/workspaceState";
import { ApiError } from "@/services/apiClient";
import { agentWorkspaceError, agentWorkspaceService } from "@/services/agentWorkspaceService";
import type { AgentConversation } from "@/types/agentWorkspace";
import styles from "@/features/agentWorkspace/workspace.module.css";

const TITLE_LIMIT = 120;
const MESSAGE_LIMIT = 8000;

function OwnerConversation({ id, accessToken, onUpdated }: {
  id: string;
  accessToken: string;
  onUpdated: (conversation: AgentConversation) => void;
}) {
  const load = useCallback((signal: AbortSignal) => agentWorkspaceService.get(id, { accessToken, signal }), [id, accessToken]);
  const detail = useAgentRead(load, "会话加载失败");
  const [draft, setDraft] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [sending, setSending] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const request = useRef<AbortController>();
  const input = useRef<HTMLTextAreaElement>(null);
  const toasts = useWorkspaceToasts();

  useLayoutEffect(() => () => request.current?.abort(), []);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (request.current || needsRefresh || detail.state.status !== "ready" || detail.state.data.running || detail.state.data.id !== id) return;
    if (!draft.trim() || draft.length > MESSAGE_LIMIT) {
      setInvalid(true);
      input.current?.focus();
      toasts.push(draft.trim() ? `消息不能超过 ${MESSAGE_LIMIT} 个字符` : "请输入消息");
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    setSending(true);
    try {
      const response = await agentWorkspaceService.send(id, { content: draft }, { accessToken, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (response.id !== id) throw new Error("Unexpected conversation ID");
      detail.replace(() => response);
      onUpdated(response);
      setDraft("");
    } catch (cause) {
      if (controller.signal.aborted) return;
      const status = cause instanceof ApiError ? cause.status : undefined;
      const uncertain = status === undefined || (status >= 500 && status !== 503);
      if (uncertain || status === 409) setNeedsRefresh(true);
      toasts.push(agentWorkspaceError(cause, uncertain ? "发送结果未确认，请刷新会话后再试" : "发送失败"));
    } finally {
      if (!controller.signal.aborted) {
        request.current = undefined;
        setSending(false);
      }
    }
  };

  return (
    <section className={styles.panel} aria-label="会话详情">
      <WorkspaceToasts {...toasts} />
      {detail.state.status === "loading" ? <p role="status">会话加载中…</p> :
        detail.state.status === "error" ? <WorkspaceReadError message={detail.state.message} retry={detail.retry} /> : (
          <>
            <ConversationPanel detail={detail.state.data} />
            <form className={styles.composer} onSubmit={send} noValidate>
              <label htmlFor="agent-message">消息 <span className={styles.required} aria-hidden="true">*</span></label>
              <textarea id="agent-message" ref={input} rows={4} value={draft} maxLength={MESSAGE_LIMIT}
                disabled={sending} aria-required="true" aria-invalid={invalid || undefined}
                onChange={event => { setDraft(event.target.value); setInvalid(false); }} />
              <div className={styles.actions}>
                <button className={styles.primary} type="submit" disabled={sending || needsRefresh || detail.state.data.running}>
                  {sending ? "发送中…" : "发送"}
                </button>
                {(needsRefresh || detail.state.data.running) && <button type="button" onClick={() => {
                  setNeedsRefresh(false);
                  detail.retry();
                }}>刷新会话</button>}
              </div>
            </form>
          </>
        )}
    </section>
  );
}

function OwnerWorkspace({ accessToken }: { accessToken: string }) {
  const load = useCallback((signal: AbortSignal) => agentWorkspaceService.list({ accessToken, signal }), [accessToken]);
  const list = useAgentRead(load, "会话列表加载失败");
  const [selectedId, setSelectedId] = useState<string>();
  const [title, setTitle] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [creating, setCreating] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const createRequest = useRef<AbortController>();
  const selectionVersion = useRef(0);
  const toasts = useWorkspaceToasts();

  useLayoutEffect(() => () => createRequest.current?.abort(), []);

  const updateList = ({ id, title, updatedAt }: AgentConversation) => {
    list.replace(items => [{ id, title, updatedAt }, ...items.filter(item => item.id !== id)]);
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (createRequest.current || list.state.status !== "ready") return;
    const trimmed = title.trim();
    if (!trimmed || trimmed.length > TITLE_LIMIT) {
      setInvalid(true);
      input.current?.focus();
      toasts.push(trimmed ? `标题不能超过 ${TITLE_LIMIT} 个字符` : "请输入会话标题");
      return;
    }

    const selection = selectionVersion.current;
    const controller = new AbortController();
    createRequest.current = controller;
    setCreating(true);
    try {
      const conversation = await agentWorkspaceService.create({ title: trimmed }, { accessToken, signal: controller.signal });
      if (controller.signal.aborted) return;
      updateList(conversation);
      if (selection === selectionVersion.current) setSelectedId(conversation.id);
      setTitle("");
      toasts.push("会话已创建", "success");
    } catch (cause) {
      if (!controller.signal.aborted) {
        list.retry();
        toasts.push(agentWorkspaceError(cause, "创建结果未确认，请先查看会话列表"));
      }
    } finally {
      if (!controller.signal.aborted) {
        createRequest.current = undefined;
        setCreating(false);
      }
    }
  };

  return (
    <div className={styles.split}>
      <section className={styles.panel} aria-label="会话列表">
        <WorkspaceToasts {...toasts} />
        <form className={styles.create} onSubmit={create} noValidate>
          <label htmlFor="agent-title">会话标题 <span className={styles.required} aria-hidden="true">*</span></label>
          <input id="agent-title" ref={input} value={title} maxLength={TITLE_LIMIT}
            aria-required="true" aria-invalid={invalid || undefined} disabled={creating}
            onChange={event => { setTitle(event.target.value); setInvalid(false); }} />
          <button className={styles.primary} type="submit" disabled={creating || list.state.status !== "ready"}>
            {creating ? "创建中…" : "新建会话"}
          </button>
        </form>
        {list.state.status === "loading" ? <p role="status">会话列表加载中…</p> :
          list.state.status === "error" ? <WorkspaceReadError message={list.state.message} retry={list.retry} /> :
            list.state.data.length === 0 ? <p className={styles.state}>暂无会话</p> : (
              <ul className={styles.conversations}>
                {list.state.data.map(conversation => (
                  <li key={conversation.id}>
                    <button type="button" aria-current={selectedId === conversation.id ? "true" : undefined}
                      onClick={() => { selectionVersion.current++; setSelectedId(conversation.id); }}>
                      <strong>{conversation.title}</strong><WorkspaceTime iso={conversation.updatedAt} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
      </section>
      {selectedId ? <OwnerConversation key={selectedId} id={selectedId} accessToken={accessToken} onUpdated={updateList} /> :
        <section className={styles.panel} aria-label="会话详情"><p className={styles.state}>请选择会话</p></section>}
    </div>
  );
}

export default function MyAgentPage() {
  const session = useAgentWorkspaceSession();
  return (
    <AppLayout variant="cardless">
      <main className={styles.page}>
        <div className={styles.actions}><Link to="/my-agent">返回工作台</Link><h1>历史会话</h1></div>
        {session ? <OwnerWorkspace key={session.key} accessToken={session.accessToken} /> : <p role="alert">登录状态不可用，请重新登录</p>}
      </main>
    </AppLayout>
  );
}
