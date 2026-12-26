import { useCallback } from "react";
import type { Ref } from "react";
import { WorkspaceReadError, WorkspaceTime } from "./ConversationPanel";
import { useAgentRead } from "./workspaceState";
import { agentProjectError, agentProjectService } from "@/services/agentProjectService";
import type { AgentProjectDetail, AgentProjectFile } from "@/types/agentProject";
import base from "./workspace.module.css";
import styles from "./projects.module.css";

export function FolderMark({ open = false }: { open?: boolean }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M3 18V6a1 1 0 0 1 1-1h5l2 2h8a1 1 0 0 1 1 1v3" />
    {open ? <path d="M3 18l3-7h15l-3 7H3Z" /> : <path d="M20 11v7H3" />}
  </svg>;
}

function FileMark() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M4 2h5l3 3v9H4zM9 2v4h3M6 9h4m-4 2h4" />
  </svg>;
}

const statusLabels = { running: "运行中", succeeded: "已完成", failed: "失败" };
const displayFileName = (name: string) => name.replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "");

export function ProjectContents({ detail, fileId, selectFile }: {
  detail: AgentProjectDetail;
  fileId?: string;
  selectFile: (id: string) => void;
}) {
  const files = new Map(detail.files.map(file => [file.id, file]));
  return <>
    <section className={styles.sideSection} aria-label="项目文件">
      <h2>文件</h2>
      {detail.files.length ? <ul className={`${styles.entries} ${styles.fileTree}`}>
        {detail.files.map(file => {
          const name = displayFileName(file.name);
          return <li key={file.id}>
            <button type="button" className={styles.entry} aria-current={fileId === file.id ? "true" : undefined} onClick={() => selectFile(file.id)}>
              <FileMark /><span className={styles.entryName} title={name}>{name}</span>
            </button>
          </li>;
        })}
      </ul> : <p className={styles.muted}>暂无文件</p>}
    </section>
    <section className={styles.sideSection} aria-label="任务历史">
      <h2>任务历史</h2>
      {detail.tasks.length ? <ul className={`${styles.entries} ${styles.history}`}>
        {detail.tasks.map(task => {
          const file = task.fileId ? files.get(task.fileId) : undefined;
          return <li key={task.id}>
            <details>
              <summary>
                <span className={styles.taskName} title={task.instruction}>{task.instruction}</span>
                <span className={styles.taskStatus} data-task-status={task.status}>{statusLabels[task.status] ?? task.status}</span>
              </summary>
              <div className={styles.historyDetails}>
                <WorkspaceTime iso={task.createdAt} />
                <p>{task.instruction}</p>
                {file && <button type="button" className={base.titleButton} onClick={() => selectFile(file.id)}>预览 {displayFileName(file.name)}</button>}
              </div>
            </details>
          </li>;
        })}
      </ul> : <p className={styles.muted}>暂无任务</p>}
    </section>
  </>;
}

// Keep names short in UTF-8, strip platform-invalid / directional characters, and avoid executable suffixes.
export function artifactDownloadName(name: string) {
  const cleaned = name.replace(/[<>:"/\\|?*\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "_")
    .replace(/^[.\s]+|[.\s]+$/gu, "");
  const safeExtension = cleaned.match(/\.(?:md|txt|json)$/i)?.[0];
  const stem = (safeExtension ? cleaned.slice(0, -safeExtension.length) : cleaned).replace(/[.\s]+$/gu, "") || "artifact";
  const reserved = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(stem);
  return [...(reserved ? `_${stem}` : stem)].slice(0, 58).join("").replace(/[.\s]+$/gu, "") + (safeExtension ?? ".txt");
}

function downloadArtifact(file: AgentProjectFile) {
  const url = URL.createObjectURL(new Blob([file.content], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = artifactDownloadName(file.name);
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function FilePreviewContent({ projectId, fileId, accessToken, admin }: {
  projectId: string; fileId: string; accessToken: string; admin: boolean;
}) {
  const load = useCallback((signal: AbortSignal) => (admin ? agentProjectService.adminGetFile : agentProjectService.getFile)(
    projectId, fileId, { accessToken, signal }
  ), [admin, projectId, fileId, accessToken]);
  const file = useAgentRead(load, "文件加载失败", agentProjectError);
  if (file.state.status === "loading") return <p className={styles.previewState} role="status">文件加载中…</p>;
  if (file.state.status === "error") return <div className={styles.previewState}><WorkspaceReadError message={file.state.message} retry={file.retry} /></div>;
  const artifact = file.state.data;
  return <>
    <div className={styles.previewToolbar}>
      <strong>{displayFileName(artifact.name)}</strong>
      <button type="button" onClick={() => downloadArtifact(artifact)}>下载文件</button>
    </div>
    {artifact.content.length > 0 ? <pre className={styles.previewText}>{artifact.content}</pre> : <p className={styles.previewState}>空文件</p>}
  </>;
}

export function ProjectPreview({ projectId, fileId, accessToken, admin = false, headingRef }: {
  projectId: string; fileId?: string; accessToken: string; admin?: boolean; headingRef: Ref<HTMLHeadingElement>;
}) {
  return <section className={styles.preview} aria-label="产物预览">
    <h2 ref={headingRef} tabIndex={-1}>产物预览</h2>
    {fileId ? <FilePreviewContent key={fileId} projectId={projectId} fileId={fileId} accessToken={accessToken} admin={admin} /> :
      <p className={styles.previewState}>请选择文件</p>}
  </section>;
}
