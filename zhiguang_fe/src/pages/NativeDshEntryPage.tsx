import { useLayoutEffect, useState } from "react";
import AppLayout from "@/components/layout/AppLayout";
import { exchangeNativeDsh } from "@/features/agentWorkspace/nativeDshEntry";
import { useAgentWorkspaceSession } from "@/features/agentWorkspace/workspaceState";
import styles from "@/features/agentWorkspace/workspace.module.css";
import AgentProjectsPage from "./AgentProjectsPage";

function NativeDshEntry({ accessToken }: { accessToken: string }) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [notProvisioned, setNotProvisioned] = useState(false);

  useLayoutEffect(() => {
    const controller = new AbortController();
    const deadline = window.setTimeout(() => {
      controller.abort();
      setFailed(true);
    }, 15_000);
    void exchangeNativeDsh(accessToken, controller.signal).then(destination => {
      if (controller.signal.aborted) return;
      if (destination === null) setNotProvisioned(true);
      else window.location.assign(destination);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    }).finally(() => window.clearTimeout(deadline));
    return () => {
      window.clearTimeout(deadline);
      controller.abort();
    };
  }, [accessToken, attempt]);

  // AgentProjectsPage is a standalone page with its own AppLayout. Admission
  // is checked again on re-entry or account change, not retried while on the legacy page.
  if (notProvisioned) return <AgentProjectsPage />;
  return <AppLayout variant="cardless"><main className={styles.page}>
    <h1>我的 Agent</h1>
    {failed ? <>
      <p role="alert">暂时无法打开 DSH</p>
      <button type="button" className={styles.primary} onClick={() => {
        setFailed(false);
        setAttempt(value => value + 1);
      }}>重试</button>
    </> : <p role="status">正在打开 DSH…</p>}
  </main></AppLayout>;
}

export default function NativeDshEntryPage() {
  const session = useAgentWorkspaceSession();
  if (session) return <NativeDshEntry key={session.key} accessToken={session.accessToken} />;
  return <AppLayout variant="cardless"><main className={styles.page}>
    <h1>我的 Agent</h1>
    <p role="status">正在加载…</p>
  </main></AppLayout>;
}
