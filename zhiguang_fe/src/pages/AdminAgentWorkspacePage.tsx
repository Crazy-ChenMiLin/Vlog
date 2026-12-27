import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import { ConversationPanel, WorkspaceReadError, WorkspaceTime } from "@/features/agentWorkspace/ConversationPanel";
import { useAgentRead, useAgentWorkspaceSession } from "@/features/agentWorkspace/workspaceState";
import { agentWorkspaceService } from "@/services/agentWorkspaceService";
import styles from "@/features/agentWorkspace/workspace.module.css";

function AdminConversation({ id, accessToken, close }: { id: string; accessToken: string; close: () => void }) {
  const load = useCallback((signal: AbortSignal) => agentWorkspaceService.adminGet(id, { accessToken, signal }), [id, accessToken]);
  const detail = useAgentRead(load, "会话加载失败");
  return (
    <section className={styles.panel} aria-label="会话详情">
      <div className={styles.actions}><button type="button" onClick={close}>关闭详情</button></div>
      {detail.state.status === "loading" ? <p role="status">会话加载中…</p> :
        detail.state.status === "error" ? <WorkspaceReadError message={detail.state.message} retry={detail.retry} /> :
          <ConversationPanel detail={detail.state.data} />}
    </section>
  );
}

function AdminWorkspace({ accessToken }: { accessToken: string }) {
  const [ownerInput, setOwnerInput] = useState("");
  const [query, setQuery] = useState({ ownerId: "", page: 1, size: 20 });
  const [selectedId, setSelectedId] = useState<string>();
  const load = useCallback((signal: AbortSignal) => agentWorkspaceService.adminList(query, { accessToken, signal }), [query, accessToken]);
  const list = useAgentRead(load, "会话列表加载失败");
  const result = list.state.status === "ready" ? list.state.data : undefined;
  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.size)) : undefined;

  // Navigation always uses the loaded server page, including when the request was clamped.
  const currentPage = result?.page ?? query.page;
  const goToAdjacentPage = (delta: -1 | 1) => {
    if (!result || totalPages === undefined) return;
    const page = result.page + delta;
    if (page >= 1 && page <= totalPages) changeQuery({ ...query, page });
  };

  const toggleDetail = (id: string) => setSelectedId(current => current === id ? undefined : id);

  const changeQuery = (next: typeof query) => {
    setSelectedId(undefined);
    setQuery(next);
  };

  return (
    <>
      <form className={styles.filters} onSubmit={event => {
        event.preventDefault();
        changeQuery({ ...query, ownerId: ownerInput.trim(), page: 1 });
      }}>
        <label htmlFor="agent-owner">用户 ID（选填）</label>
        <input id="agent-owner" inputMode="numeric" value={ownerInput} onChange={event => setOwnerInput(event.target.value)} />
        <button type="submit" className={styles.primary}>查询</button>
        {query.ownerId && <button type="button" onClick={() => {
          setOwnerInput("");
          changeQuery({ ...query, ownerId: "", page: 1 });
        }}>清空</button>}
      </form>
      <section className={styles.tableCard} aria-label="会话查询结果">
        {list.state.status === "loading" ? <p className={styles.state} role="status">会话列表加载中…</p> :
          list.state.status === "error" ? <WorkspaceReadError message={list.state.message} retry={list.retry} /> :
            list.state.data.items.length === 0 ? <p className={styles.state}>{query.ownerId ? "没有符合条件的会话" : "暂无 Agent 会话"}</p> : (
              <div className={styles.tableWrap}>
                <table className={styles.table} aria-label="Agent 会话列表">
                  <thead><tr><th scope="col">标题</th><th scope="col">用户 ID</th><th scope="col">更新时间</th><th scope="col" style={{ textAlign: "right" }}>操作</th></tr></thead>
                  <tbody>
                    {list.state.data.items.map(item => (
                      <tr key={item.id}>
                        <td><button className={styles.titleButton} type="button" title={item.title}
                          aria-expanded={selectedId === item.id}
                          onClick={() => toggleDetail(item.id)}>{item.title}</button></td>
                        <td>{item.ownerId}</td>
                        <td><WorkspaceTime iso={item.updatedAt} /></td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          <button className={styles.titleButton} type="button" aria-expanded={selectedId === item.id}
                            aria-label={`${selectedId === item.id ? "收起" : "查看详情"} ${item.title}`}
                            onClick={() => toggleDetail(item.id)}>
                            {selectedId === item.id ? "收起" : "查看详情"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
        <div className={styles.pagination}>
          <span>{result ? `共 ${result.total} 条` : "共 — 条"}</span>
          <div className={styles.actions}>
            <label>
              每页 <select aria-label="每页条数" value={query.size} onChange={event => changeQuery({ ...query, size: Number(event.target.value), page: 1 })}>
                {[10, 20, 50].map(size => <option key={size} value={size}>{size}</option>)}
              </select> 条
            </label>
            <button type="button" disabled={!result || currentPage <= 1} onClick={() => goToAdjacentPage(-1)}>上一页</button>
            <span>{currentPage} / {totalPages ?? "—"}</span>
            <button type="button" disabled={!totalPages || currentPage >= totalPages} onClick={() => goToAdjacentPage(1)}>下一页</button>
          </div>
        </div>
      </section>
      {selectedId && <AdminConversation key={selectedId} id={selectedId} accessToken={accessToken} close={() => setSelectedId(undefined)} />}
    </>
  );
}

export default function AdminAgentWorkspacePage() {
  const session = useAgentWorkspaceSession();
  return (
    <AppLayout variant="cardless">
      <main className={styles.page}>
        <div className={styles.actions}><Link to="/admin/agent-workspace">返回 Agent 项目</Link><h1>Agent 会话</h1></div>
        {session ? <AdminWorkspace key={session.key} accessToken={session.accessToken} /> : <p role="alert">登录状态不可用，请重新登录</p>}
      </main>
    </AppLayout>
  );
}
