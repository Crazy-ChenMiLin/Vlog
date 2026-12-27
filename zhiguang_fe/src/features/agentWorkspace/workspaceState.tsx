import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { agentWorkspaceError } from "@/services/agentWorkspaceService";
import styles from "./workspace.module.css";

// Unmount all request, selection, and draft state on credential or account changes.
// Identity is only a remount boundary; requests are authorized by the server, never by uid.
export function useAgentWorkspaceSession() {
  const { user, tokens } = useAuth();
  const accessToken = tokens?.accessToken;
  const [scope, setScope] = useState({ id: user?.id, role: user?.role, accessToken, key: 0 });
  if (scope.id !== user?.id || scope.role !== user?.role || scope.accessToken !== accessToken) {
    setScope({ id: user?.id, role: user?.role, accessToken, key: scope.key + 1 });
    return null;
  }
  return user && accessToken ? { key: scope.key, accessToken } : null;
}

type ReadState<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: T };

export function useAgentRead<T>(load: ((signal: AbortSignal) => Promise<T>) | null, fallback: string, formatError = agentWorkspaceError) {
  const formatter = useRef(formatError);
  useLayoutEffect(() => { formatter.current = formatError; }, [formatError]);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ load: typeof load; revision: number; state: ReadState<T> }>();
  // Hide the old result on the first render after selection/filter changes, not after the effect.
  const state: ReadState<T> = result?.load === load && result.revision === revision
    ? result.state : { status: "loading" };

  useLayoutEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    void load(controller.signal).then(
      data => {
        if (!controller.signal.aborted) setResult({ load, revision, state: { status: "ready", data } });
      },
      cause => {
        if (!controller.signal.aborted) {
          setResult({ load, revision, state: { status: "error", message: formatter.current(cause, fallback) } });
        }
      }
    );
    return () => controller.abort();
  }, [load, revision, fallback]);

  return {
    state,
    retry: () => setRevision(value => value + 1),
    replace: (update: (data: T) => T) => setResult(current => {
      if (current?.load !== load || current.revision !== revision || current.state.status !== "ready") return current;
      return { ...current, state: { status: "ready", data: update(current.state.data) } };
    })
  };
}

type Toast = { id: number; message: string; kind: "error" | "success" };

export function useWorkspaceToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const sequence = useRef(0);
  const push = (message: string, kind: Toast["kind"] = "error") => {
    const id = ++sequence.current;
    setToasts(current => [...current, { id, kind, message }]);
  };
  const dismiss = useCallback((id: number) => setToasts(current => current.filter(toast => toast.id !== id)), []);
  return { push, dismiss, toasts };
}

function ToastItem({ toast, dismiss }: { toast: Toast; dismiss: (id: number) => void }) {
  useEffect(() => {
    const timer = setTimeout(() => dismiss(toast.id), toast.kind === "error" ? 5000 : 10000);
    return () => clearTimeout(timer);
  }, [toast, dismiss]);
  return (
    <div className={styles.toast} role={toast.kind === "error" ? "alert" : "status"}>
      {toast.message}
      <button type="button" aria-label="关闭提示" onClick={() => dismiss(toast.id)}>×</button>
    </div>
  );
}

export function WorkspaceToasts({ toasts, dismiss }: Pick<ReturnType<typeof useWorkspaceToasts>, "toasts" | "dismiss">) {
  return toasts.length > 0 ? (
    <div className={styles.toastStack}>
      {toasts.map(toast => <ToastItem key={toast.id} toast={toast} dismiss={dismiss} />)}
    </div>
  ) : null;
}
