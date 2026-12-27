import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import { WorkspaceReadError, WorkspaceTime } from "@/features/agentWorkspace/ConversationPanel";
import { FolderMark, ProjectContents, ProjectPreview } from "@/features/agentWorkspace/ProjectPanels";
import { useAgentRead, useAgentWorkspaceSession, useWorkspaceToasts, WorkspaceToasts } from "@/features/agentWorkspace/workspaceState";
import { agentProjectError, agentProjectService } from "@/services/agentProjectService";
import { ApiError } from "@/services/apiClient";
import type { AgentProjectDetail, AgentProjectSummary } from "@/types/agentProject";
import base from "@/features/agentWorkspace/workspace.module.css";
import styles from "@/features/agentWorkspace/projects.module.css";

const TITLE_LIMIT = 120;
const INSTRUCTION_LIMIT = 8000;

function TaskForm({ detail, accessToken, instruction, setInstruction, onResult, refresh }: {
  detail: AgentProjectDetail;
  accessToken: string;
  instruction: string;
  setInstruction: (instruction: string) => void;
  onResult: (result: AgentProjectDetail, fileId?: string) => void;
  refresh: () => void;
}) {
  const { id, tasks, files } = detail;
  const [invalid, setInvalid] = useState(false);
  const [running, setRunning] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<AbortController>();
  const toasts = useWorkspaceToasts();
  const serverRunning = tasks.some(task => task.status === "running");
  useLayoutEffect(() => () => pending.current?.abort(), []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current || serverRunning || needsRefresh) return;
    if (!instruction.trim() || instruction.length > INSTRUCTION_LIMIT) {
      setInvalid(true);
      input.current?.focus();
      toasts.push(instruction.trim() ? `任务指令不能超过 ${INSTRUCTION_LIMIT} 个字符` : "请输入任务指令");
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setRunning(true);
    try {
      const result = await agentProjectService.run(id, { instruction }, { accessToken, signal: controller.signal });
      if (controller.signal.aborted) return;
      const knownTasks = new Set(tasks.map(task => task.id));
      const task = result.tasks.find(item => !knownTasks.has(item.id));
      const file = result.files.find(item => item.id === task?.fileId && !files.some(old => old.id === item.id));
      onResult(result, file?.id);
      setInstruction("");
    } catch (cause) {
      if (controller.signal.aborted) return;
      const status = cause instanceof ApiError ? cause.status : undefined;
      if (status === undefined || (status >= 500 && status !== 503)) {
        setNeedsRefresh(true);
        toasts.push("任务结果未确认，请先刷新工作区");
      } else {
        if (status === 409) setNeedsRefresh(true);
        toasts.push(agentProjectError(cause, "任务提交失败"));
      }
    } finally {
      if (!controller.signal.aborted) {
        pending.current = undefined;
        setRunning(false);
      }
    }
  }

  return <form className={base.composer} onSubmit={submit} noValidate>
    <WorkspaceToasts {...toasts} />
    <label htmlFor="agent-task-instruction">任务指令 <span className={base.required} aria-hidden="true">*</span></label>
    <textarea id="agent-task-instruction" ref={input} rows={4} value={instruction} maxLength={INSTRUCTION_LIMIT}
      aria-required="true" aria-invalid={invalid || undefined} readOnly={running}
      onChange={event => { setInstruction(event.target.value); setInvalid(false); }} />
    <div className={base.actions}>
      <button type="submit" className={styles.primary} disabled={running || serverRunning || needsRefresh}>{running || serverRunning ? "运行中…" : "运行任务"}</button>
      <button type="button" disabled={running} onClick={refresh}>刷新工作区</button>
      {(running || serverRunning) && <span className={styles.srOnly} role="status">正在运行任务</span>}
    </div>
  </form>;
}

function OwnerProjects({ accessToken }: { accessToken: string }) {
  const load = useCallback((signal: AbortSignal) => agentProjectService.list({ accessToken, signal }), [accessToken]);
  const list = useAgentRead(load, "项目列表加载失败", agentProjectError);
  const [selectedId, setSelectedId] = useState<string>();
  const [fileId, setFileId] = useState<string>();
  const [instruction, setInstruction] = useState("");
  const [focusPreview, setFocusPreview] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [creating, setCreating] = useState(false);
  const titleInput = useRef<HTMLInputElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const restoreCreateFocus = useRef(false);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const pending = useRef<AbortController>();
  const selectionVersion = useRef(0);
  const toasts = useWorkspaceToasts();
  const loadDetail = useCallback((signal: AbortSignal) => agentProjectService.get(selectedId!, { accessToken, signal }), [selectedId, accessToken]);
  const detail = useAgentRead(selectedId ? loadDetail : null, "项目加载失败", agentProjectError);
  const project = detail.state.status === "ready" ? detail.state.data : undefined;
  const selectedFile = fileId && project?.files.some(file => file.id === fileId) ? fileId : undefined;

  useLayoutEffect(() => () => pending.current?.abort(), []);
  useLayoutEffect(() => {
    if (createOpen) titleInput.current?.focus();
    else if (restoreCreateFocus.current) {
      createButton.current?.focus();
      restoreCreateFocus.current = false;
    }
  }, [createOpen]);
  useLayoutEffect(() => { if (focusPreview) previewHeading.current?.focus(); }, [focusPreview]);

  function updateList({ id, title, updatedAt }: AgentProjectSummary) {
    list.replace(items => [{ id, title, updatedAt }, ...items.filter(item => item.id !== id)]);
  }
  function selectProject(id: string) {
    if (id === selectedId) return;
    selectionVersion.current++;
    setFileId(undefined);
    setInstruction("");
    setSelectedId(id);
  }
  function selectFile(id: string) {
    setFileId(id);
    setFocusPreview(n => n + 1);
  }
  function closeCreate(restoreFocus = true) {
    restoreCreateFocus.current = restoreFocus;
    setCreateOpen(false);
    setTitle("");
    setInvalid(false);
  }

  async function createProject(event: FormEvent) {
    event.preventDefault();
    if (pending.current || list.state.status !== "ready") return;
    const trimmed = title.trim();
    if (!trimmed || trimmed.length > TITLE_LIMIT) {
      setInvalid(true);
      titleInput.current?.focus();
      toasts.push(trimmed ? `文件夹名称不能超过 ${TITLE_LIMIT} 个字符` : "请输入文件夹名称");
      return;
    }
    const selection = selectionVersion.current;
    const controller = new AbortController();
    pending.current = controller;
    setCreating(true);
    try {
      const result = await agentProjectService.create({ title: trimmed }, { accessToken, signal: controller.signal });
      if (controller.signal.aborted) return;
      updateList(result);
      const selectionUnchanged = selection === selectionVersion.current;
      if (selectionUnchanged) selectProject(result.id);
      closeCreate(selectionUnchanged);
      toasts.push("文件夹已创建", "success");
    } catch (cause) {
      if (!controller.signal.aborted) {
        const status = cause instanceof ApiError ? cause.status : undefined;
        if (status === undefined || (status >= 500 && status !== 503)) list.retry();
        toasts.push(status === 409 ? "已达项目数量上限" : agentProjectError(cause, "创建结果未确认，请先检查项目列表"));
      }
    } finally {
      if (!controller.signal.aborted) {
        pending.current = undefined;
        setCreating(false);
      }
    }
  }

  return <div className={styles.workbench}>
    <aside className={styles.explorer} aria-label="项目资源管理器">
      <WorkspaceToasts {...toasts} />
      <div className={styles.createBox}>
        <button type="button" ref={createButton} className={styles.primary} aria-expanded={createOpen} aria-controls={createOpen ? "agent-folder-create" : undefined}
          onClick={() => { if (createOpen) closeCreate(); else setCreateOpen(true); }} disabled={creating || list.state.status !== "ready"}>
          <FolderMark /> 新建文件夹
        </button>
        {createOpen && <form id="agent-folder-create" className={base.create} onSubmit={createProject} noValidate
          onKeyDown={event => { if (event.key === "Escape" && !creating) closeCreate(); }}>
          <label htmlFor="agent-folder-title">文件夹名称 <span className={base.required} aria-hidden="true">*</span></label>
          <input id="agent-folder-title" ref={titleInput} value={title} maxLength={TITLE_LIMIT} readOnly={creating}
            aria-required="true" aria-invalid={invalid || undefined} onChange={event => { setTitle(event.target.value); setInvalid(false); }} />
          <div className={base.actions}>
            <button className={styles.primary} type="submit" disabled={creating || list.state.status !== "ready"}>{creating ? "创建中…" : "创建"}</button>
            <button type="button" onClick={() => closeCreate()} disabled={creating}>取消</button>
          </div>
        </form>}
      </div>
      <section className={styles.sideSection} aria-label="我的项目">
        <h2>我的项目</h2>
        {list.state.status === "loading" ? <p className={styles.muted} role="status">项目列表加载中…</p> :
          list.state.status === "error" ? <WorkspaceReadError message={list.state.message} retry={list.retry} /> :
            list.state.data.length > 0 ? <ul className={styles.entries}>
              {list.state.data.map(item => <li key={item.id}>
                <button type="button" className={styles.entry} aria-current={selectedId === item.id ? "true" : undefined} onClick={() => selectProject(item.id)}>
                  <FolderMark open={selectedId === item.id} />
                  <span className={styles.entryName} title={item.title}>{item.title}</span>
                </button>
              </li>)}
            </ul> : <p className={styles.muted}>暂无项目</p>}
      </section>
      {project && <ProjectContents key={project.id} detail={project} fileId={selectedFile} selectFile={selectFile} />}
    </aside>
    <section className={styles.workspace} aria-label="项目工作区">
      {!selectedId ? <div className={styles.workspaceEmpty}>
        <FolderMark open /><p>请选择项目</p>
      </div> : detail.state.status === "loading" ? <p className={styles.workspaceState} role="status">项目加载中…</p> :
        detail.state.status === "error" ? <div className={styles.workspaceState}><WorkspaceReadError message={detail.state.message} retry={detail.retry} /></div> : <>
          <header className={styles.workspaceHeader}>
            <h2><FolderMark open /> {detail.state.data.title}</h2>
            <WorkspaceTime iso={detail.state.data.updatedAt} />
          </header>
          <div className={styles.taskPanel}>
            <TaskForm key={selectedId} detail={detail.state.data} accessToken={accessToken} instruction={instruction} setInstruction={setInstruction}
              refresh={detail.retry} onResult={(result, artifactId) => {
              detail.replace(() => result);
              updateList(result);
              if (artifactId) setFileId(current => current ?? artifactId);
            }} />
          </div>
          <ProjectPreview key={selectedId} projectId={selectedId} fileId={selectedFile} accessToken={accessToken} headingRef={previewHeading} />
        </>}
    </section>
  </div>;
}

export default function AgentProjectsPage() {
  const session = useAgentWorkspaceSession();
  return <AppLayout variant="cardless">
    <main className={`${base.page} ${styles.page}`}>
      <header className={styles.pageHeader}><h1>我的 Agent</h1><Link to="/my-agent/conversations">历史会话</Link></header>
      {session ? <OwnerProjects key={session.key} accessToken={session.accessToken} /> : <p role="alert">登录状态不可用，请重新登录</p>}
    </main>
  </AppLayout>;
}
