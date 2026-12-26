import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import { WorkspaceReadError, WorkspaceTime } from "@/features/agentWorkspace/ConversationPanel";
import { FolderMark, ProjectContents, ProjectPreview } from "@/features/agentWorkspace/ProjectPanels";
import { useAgentRead, useAgentWorkspaceSession } from "@/features/agentWorkspace/workspaceState";
import { agentProjectError, agentProjectService } from "@/services/agentProjectService";
import type { AdminProjectQuery } from "@/services/agentProjectService";
import base from "@/features/agentWorkspace/workspace.module.css";
import styles from "@/features/agentWorkspace/projects.module.css";

function ReadOnlyProject({ id, accessToken, close }: { id: string; accessToken: string; close: () => void }) {
  const load = useCallback((signal: AbortSignal) => agentProjectService.adminGet(id, { accessToken, signal }), [id, accessToken]);
  const detail = useAgentRead(load, "项目加载失败", agentProjectError);
  const [fileId, setFileId] = useState<string>();
  const [focusPreview, setFocusPreview] = useState(0);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { detailHeading.current?.focus(); }, []);
  useLayoutEffect(() => { if (focusPreview) previewHeading.current?.focus(); }, [focusPreview]);

  return <section id="agent-admin-project-detail" className={styles.auditDetail} aria-label="项目详情">
    <header className={styles.workspaceHeader}>
      <h2 ref={detailHeading} tabIndex={-1}><FolderMark open />{detail.state.status === "ready" ? detail.state.data.title : "项目详情"}</h2>
      <button type="button" onClick={close}>关闭详情</button>
    </header>
    {detail.state.status === "loading" ? <p className={styles.workspaceState} role="status">项目加载中…</p> :
      detail.state.status === "error" ? <div className={styles.workspaceState}><WorkspaceReadError message={detail.state.message} retry={detail.retry} /></div> :
        <div className={styles.auditSplit}>
          <div className={styles.explorer}>
            <ProjectContents detail={detail.state.data} fileId={fileId} selectFile={next => { setFileId(next); setFocusPreview(n => n + 1); }} />
          </div>
          <ProjectPreview projectId={id} fileId={fileId} accessToken={accessToken} admin headingRef={previewHeading} />
        </div>}
  </section>;
}

function AdminProjects({ accessToken }: { accessToken: string }) {
  const [ownerInput, setOwnerInput] = useState("");
  const [query, setQuery] = useState<AdminProjectQuery>({ ownerId: "", page: 1, size: 20 });
  const [selectedId, setSelectedId] = useState<string>();
  const detailTrigger = useRef<HTMLButtonElement>();
  const load = useCallback((signal: AbortSignal) => agentProjectService.adminList(query, { accessToken, signal }), [query, accessToken]);
  const list = useAgentRead(load, "项目列表加载失败", agentProjectError);
  const result = list.state.status === "ready" ? list.state.data : undefined;
  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.size)) : undefined;
  const currentPage = result?.page ?? query.page;

  function changeQuery(next: AdminProjectQuery) {
    setSelectedId(undefined);
    detailTrigger.current = undefined;
    setQuery(next);
  }
  function toggleDetail(id: string, trigger: HTMLButtonElement) {
    detailTrigger.current = trigger;
    setSelectedId(current => current === id ? undefined : id);
  }

  return <>
    <form className={base.filters} onSubmit={event => {
      event.preventDefault();
      changeQuery({ ...query, ownerId: ownerInput.trim(), page: 1 });
    }}>
      <label htmlFor="agent-project-owner">用户 ID（选填）</label>
      <input id="agent-project-owner" inputMode="numeric" value={ownerInput} onChange={event => setOwnerInput(event.target.value)} />
      <button type="submit" className={styles.primary}>查询</button>
      {query.ownerId && <button type="button" onClick={() => { setOwnerInput(""); changeQuery({ ...query, ownerId: "", page: 1 }); }}>清空</button>}
    </form>
    <section className={base.tableCard} aria-label="项目查询结果">
      {list.state.status === "loading" ? <p className={base.state} role="status">项目列表加载中…</p> :
        list.state.status === "error" ? <div className={styles.workspaceState}><WorkspaceReadError message={list.state.message} retry={list.retry} /></div> :
          !list.state.data.items.length ? <p className={base.state}>{query.ownerId ? "没有符合条件的项目" : "暂无项目"}</p> :
            <div className={base.tableWrap} tabIndex={0}>
              <table className={base.table} aria-label="Agent 项目列表">
                <thead><tr><th scope="col">项目名称</th><th scope="col">用户 ID</th><th scope="col">更新时间</th><th scope="col" className={styles.rowAction}>操作</th></tr></thead>
                <tbody>{list.state.data.items.map(item => {
                  const open = selectedId === item.id;
                  return <tr key={item.id}>
                    <td><button className={`${base.titleButton} ${styles.auditTitle}`} type="button" title={item.title} aria-expanded={open}
                      aria-controls={open ? "agent-admin-project-detail" : undefined} onClick={event => toggleDetail(item.id, event.currentTarget)}>{item.title}</button></td>
                    <td>{item.ownerId}</td>
                    <td><WorkspaceTime iso={item.updatedAt} /></td>
                    <td className={styles.rowAction}>
                      <button className={base.titleButton} type="button" aria-expanded={open} aria-controls={open ? "agent-admin-project-detail" : undefined}
                        aria-label={`${open ? "收起" : "查看详情"} ${item.title}`} onClick={event => toggleDetail(item.id, event.currentTarget)}>{open ? "收起" : "查看详情"}</button>
                    </td>
                  </tr>;
                })}</tbody>
              </table>
            </div>}
      <div className={base.pagination}>
        <span>{result ? `共 ${result.total} 条` : "共 — 条"}</span>
        <div className={base.actions}>
          <label>每页 <select aria-label="每页条数" value={query.size} onChange={event => changeQuery({ ...query, size: Number(event.target.value), page: 1 })}>
            {[10, 20, 50].map(size => <option key={size} value={size}>{size}</option>)}
          </select> 条</label>
          <button type="button" disabled={!result || currentPage <= 1} onClick={() => changeQuery({ ...query, page: currentPage - 1 })}>上一页</button>
          <span>{currentPage} / {totalPages ?? "—"}</span>
          <button type="button" disabled={!totalPages || currentPage >= totalPages} onClick={() => changeQuery({ ...query, page: currentPage + 1 })}>下一页</button>
        </div>
      </div>
    </section>
    {selectedId && <ReadOnlyProject key={selectedId} id={selectedId} accessToken={accessToken} close={() => {
      setSelectedId(undefined);
      detailTrigger.current?.focus();
    }} />}
  </>;
}

export default function AdminAgentProjectsPage() {
  const session = useAgentWorkspaceSession();
  return <AppLayout variant="cardless">
    <main className={`${base.page} ${styles.page}`}>
      <header className={styles.pageHeader}><h1>Agent 项目</h1><Link to="/admin/agent-workspace/conversations">历史会话</Link></header>
      {session ? <AdminProjects key={session.key} accessToken={session.accessToken} /> : <p role="alert">登录状态不可用，请重新登录</p>}
    </main>
  </AppLayout>;
}
