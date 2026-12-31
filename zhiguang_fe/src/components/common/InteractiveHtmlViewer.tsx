import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import {
  buildSandboxedHtml,
  clampSandboxHeight,
  SANDBOX_MESSAGE_SOURCE
} from "@/utils/htmlSandbox";
import styles from "./InteractiveHtmlViewer.module.css";

const DEFAULT_FRAME_HEIGHT = 520;

export type InteractiveHtmlViewerProps = {
  html: string;
  title?: string;
  className?: string;
};

const InteractiveHtmlViewer = ({ html, title, className }: InteractiveHtmlViewerProps) => {
  const channelId = useId();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const fullscreenBtnRef = useRef<HTMLButtonElement | null>(null);
  const exitBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasFullscreenRef = useRef(false);
  const [frameHeight, setFrameHeight] = useState(DEFAULT_FRAME_HEIGHT);
  const [showSource, setShowSource] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  const srcDoc = useMemo(() => buildSandboxedHtml(html, channelId), [html, channelId]);
  const frameTitle = title?.trim() || "交互网页";

  useEffect(() => {
    setFrameHeight(DEFAULT_FRAME_HEIGHT);
  }, [html]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) {
        return;
      }
      const data = event.data as
        | { source?: string; channelId?: string; type?: string; height?: number }
        | null;
      if (!data || data.source !== SANDBOX_MESSAGE_SOURCE || data.channelId !== channelId) {
        return;
      }
      if (data.type === "escape" && fullscreen) {
        setFullscreen(false);
        return;
      }
      if (data.type === "resize" && !fullscreen) {
        const nextHeight = clampSandboxHeight(data.height);
        if (nextHeight !== null) {
          setFrameHeight(nextHeight);
        }
      }
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [channelId, fullscreen]);

  useEffect(() => {
    if (!fullscreen) {
      if (wasFullscreenRef.current) {
        wasFullscreenRef.current = false;
        fullscreenBtnRef.current?.focus();
      }
      return;
    }
    wasFullscreenRef.current = true;
    exitBtnRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setFullscreen(false);
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [fullscreen]);

  return (
    <section className={clsx(styles.viewer, className)} aria-label={frameTitle}>
      <div className={styles.actionsRow}>
        <button
          type="button"
          className={clsx(styles.actionBtn, showSource && styles.actionBtnActive)}
          aria-pressed={showSource}
          onClick={() => setShowSource(prev => !prev)}
        >
          源码
        </button>
        <button
          ref={fullscreenBtnRef}
          type="button"
          className={styles.actionBtn}
          onClick={() => setFullscreen(true)}
        >
          全屏
        </button>
      </div>

      <div className={styles.canvasBox}>
        {showSource ? (
          <pre className={styles.sourceCode}>
            <code>{html}</code>
          </pre>
        ) : !fullscreen ? (
          <iframe
            ref={iframeRef}
            className={styles.frame}
            title={frameTitle}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            srcDoc={srcDoc}
            style={{ height: `${frameHeight}px` }}
          />
        ) : null}
      </div>

      {fullscreen && typeof document !== "undefined"
        ? createPortal(
            <div
              className={styles.fullscreenRoot}
              role="dialog"
              aria-modal="true"
              aria-label={`${frameTitle} 全屏预览`}
            >
              <button
                ref={exitBtnRef}
                type="button"
                className={styles.fullscreenExitBtn}
                onClick={() => setFullscreen(false)}
              >
                退出全屏
              </button>
              <iframe
                ref={iframeRef}
                className={styles.fullscreenFrame}
                title={`${frameTitle} 全屏视图`}
                sandbox="allow-scripts"
                referrerPolicy="no-referrer"
                srcDoc={srcDoc}
              />
            </div>,
            document.body
          )
        : null}
    </section>
  );
};

export default InteractiveHtmlViewer;
