import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import {
  buildSandboxedHtml,
  clampSandboxHeight,
  SANDBOX_MESSAGE_SOURCE,
  SANDBOX_MIN_HEIGHT
} from "@/utils/htmlSandbox";
import styles from "./InteractiveHtmlViewer.module.css";

export type InteractiveHtmlViewerProps = {
  html: string;
  title?: string;
  className?: string;
};

const InteractiveHtmlViewer = ({ html, title, className }: InteractiveHtmlViewerProps) => {
  const channelId = useId();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [frameHeight, setFrameHeight] = useState(520);
  const [resetSeed, setResetSeed] = useState(0);
  const [showSource, setShowSource] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  const srcDoc = useMemo(() => buildSandboxedHtml(html, channelId), [html, channelId]);
  const frameTitle = title?.trim() || "交互网页";

  useEffect(() => {
    setFrameHeight(Math.max(SANDBOX_MIN_HEIGHT, 520));
  }, [html, resetSeed]);

  useEffect(() => {
    if (fullscreen) return;
    const onMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) {
        return;
      }
      const data = event.data as
        | { source?: string; channelId?: string; type?: string; height?: number }
        | null;
      if (
        !data ||
        data.source !== SANDBOX_MESSAGE_SOURCE ||
        data.channelId !== channelId ||
        data.type !== "resize"
      ) {
        return;
      }
      const nextHeight = clampSandboxHeight(data.height);
      if (nextHeight !== null) {
        setFrameHeight(nextHeight);
      }
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [channelId, fullscreen]);

  useEffect(() => {
    if (!fullscreen) return;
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
      <div className={styles.toolbar}>
        <span className={styles.status}>
          <span className={styles.statusDot} aria-hidden="true" />
          沙箱隔离
        </span>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.actionBtn}
            onClick={() => setResetSeed(seed => seed + 1)}
          >
            重置
          </button>
          <button
            type="button"
            className={clsx(styles.actionBtn, showSource && styles.actionBtnActive)}
            aria-pressed={showSource}
            onClick={() => setShowSource(prev => !prev)}
          >
            源码
          </button>
          <button
            type="button"
            className={styles.actionBtn}
            onClick={() => setFullscreen(true)}
          >
            全屏
          </button>
        </div>
      </div>

      {showSource ? (
        <pre className={styles.sourceCode}>
          <code>{html}</code>
        </pre>
      ) : !fullscreen ? (
        <iframe
          key={resetSeed}
          ref={iframeRef}
          className={styles.frame}
          title={frameTitle}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          srcDoc={srcDoc}
          style={{ height: `${frameHeight}px` }}
        />
      ) : null}

      {fullscreen && typeof document !== "undefined"
        ? createPortal(
            <div
              className={styles.fullscreenBackdrop}
              role="dialog"
              aria-modal="true"
              aria-label={`${frameTitle} 全屏预览`}
              onClick={() => setFullscreen(false)}
            >
              <div className={styles.fullscreenModal} onClick={event => event.stopPropagation()}>
                <div className={styles.toolbar}>
                  <span className={styles.fullscreenHeading}>{frameTitle}</span>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className={styles.actionBtn}
                      onClick={() => setResetSeed(seed => seed + 1)}
                    >
                      重置
                    </button>
                    <button
                      type="button"
                      className={styles.actionBtn}
                      onClick={() => setFullscreen(false)}
                    >
                      退出全屏
                    </button>
                  </div>
                </div>
                <iframe
                  key={`fs-${resetSeed}`}
                  className={styles.fullscreenFrame}
                  title={`${frameTitle} 全屏视图`}
                  sandbox="allow-scripts"
                  referrerPolicy="no-referrer"
                  srcDoc={srcDoc}
                />
              </div>
            </div>,
            document.body
          )
        : null}
    </section>
  );
};

export default InteractiveHtmlViewer;
