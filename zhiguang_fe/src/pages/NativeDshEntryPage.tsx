import { useLayoutEffect, useState } from "react";
import AppLayout from "@/components/layout/AppLayout";
import { exchangeNativeDsh } from "@/features/agentWorkspace/nativeDshEntry";
import { useAgentWorkspaceSession } from "@/features/agentWorkspace/workspaceState";
import styles from "@/features/agentWorkspace/workspace.module.css";
import AgentProjectsPage from "./AgentProjectsPage";

type Phase = "opening" | "pending" | "capacity" | "failed";
const POLL_MS = 3_000;
const REQUEST_TIMEOUT_MS = 15_000;
const ATTEMPT_TIMEOUT_MS = 60_000;

function NativeDshEntry({ accessToken }: { accessToken: string }) {
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<Phase>("opening");
  const [useLegacy, setUseLegacy] = useState(false);

  useLayoutEffect(() => {
    if (useLegacy) return;
    const controller = new AbortController();
    let nextPoll: number | undefined;
    let requestDeadline: number | undefined;
    function stop() {
      window.clearTimeout(nextPoll);
      window.clearTimeout(requestDeadline);
      window.clearTimeout(attemptDeadline);
      controller.abort();
    }
    function fail() {
      stop();
      setPhase("failed");
    }
    const attemptDeadline = window.setTimeout(fail, ATTEMPT_TIMEOUT_MS);
    async function poll() {
      if (controller.signal.aborted) return;
      requestDeadline = window.setTimeout(fail, REQUEST_TIMEOUT_MS);
      try {
        const reply = await exchangeNativeDsh(accessToken, controller.signal);
        if (controller.signal.aborted) return;
        window.clearTimeout(requestDeadline);
        if (reply.state === "pending") {
          setPhase("pending");
          nextPoll = window.setTimeout(() => void poll(), POLL_MS);
          return;
        }
        if (reply.state === "ready") window.location.assign(reply.destination);
        else if (reply.state === "legacy") setUseLegacy(true);
        else setPhase(reply.state === "unavailable" ? "failed" : reply.state);
        stop();
      } catch {
        if (!controller.signal.aborted) fail();
      }
    }
    setPhase("opening");
    void poll();
    return stop;
  }, [accessToken, attempt, useLegacy]);

  // AgentProjectsPage is a standalone page with its own AppLayout. Admission
  // is checked again on re-entry or auth-scope change, not polled on the legacy page.
  if (useLegacy) return <AgentProjectsPage />;
  const failed = phase === "failed" || phase === "capacity";
  return <AppLayout variant="cardless"><main className={styles.page}>
    <h1>我的 Agent</h1>
    {failed ? <>
      <p role="alert">{phase === "capacity" ? "DSH 开通名额暂满" : "暂时无法打开 DSH"}</p>
      <button type="button" className={styles.primary} onClick={() => {
        setAttempt(value => value + 1);
      }}>重试</button>
    </> : <p role="status">{phase === "pending" ? "正在开通 DSH…" : "正在打开 DSH…"}</p>}
    {(phase === "pending" || failed) && <button type="button" onClick={() => setUseLegacy(true)}>使用原工作台</button>}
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
