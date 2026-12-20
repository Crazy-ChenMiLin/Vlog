import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import MainHeader from "@/components/layout/MainHeader";
import AuthStatus from "@/features/auth/AuthStatus";
import { ExternalLinkIcon, McpIcon } from "@/components/icons/Icon";
import { useAuth } from "@/context/AuthContext";
import { usePageMeta } from "@/hooks/usePageMeta";
import styles from "./ApiDocsPage.module.css";

const FRAME_MIN_HEIGHT = 520;
const FRAME_SRC = "/swagger-ui/index.html?embed=1";

/**
 * API 接口文档页：左侧导航仍由 AppLayout 提供，右侧 iframe 内嵌 Swagger UI。
 * iframe 高度贴合可见区域、内部独立滚动，左栏保持不动；Swagger 的 Authorize 弹层也落在可见区域内。
 */
const ApiDocsPage = () => {
  const { tokens } = useAuth();
  const frameCardRef = useRef<HTMLDivElement>(null);
  const [frameHeight, setFrameHeight] = useState(720);
  usePageMeta({
    title: "API 接口文档 - 知光",
    description:
      "知光知识社区后端 HTTP 接口文档：OpenAPI 3.0 契约、模块分组与在线调试，支持站点登录态自动注入 Bearer 令牌。",
    canonicalPath: "/developers/api"
  });

  const loggedIn = Boolean(tokens?.accessToken);

  useEffect(() => {
    const updateHeight = () => {
      const card = frameCardRef.current;
      if (!card) return;
      const top = card.getBoundingClientRect().top + window.scrollY;
      const gap = window.innerWidth <= 768 ? 84 : 20;
      const next = Math.max(FRAME_MIN_HEIGHT, Math.floor(window.innerHeight - top - gap));
      setFrameHeight(prev => (Math.abs(prev - next) > 1 ? next : prev));
    };

    updateHeight();
    window.addEventListener("resize", updateHeight);
    window.addEventListener("orientationchange", updateHeight);
    return () => {
      window.removeEventListener("resize", updateHeight);
      window.removeEventListener("orientationchange", updateHeight);
    };
  }, []);

  return (
    <AppLayout
      header={
        <MainHeader
          headline="API 接口文档"
          subtitle="OpenAPI 契约与在线调试"
          rightSlot={<AuthStatus />}
        />
      }
      variant="cardless"
    >
      <div className={styles.page}>
        <div className={styles.toolbar}>
          <span className={styles.statusLine}>
            <span
              className={`${styles.statusDot} ${loggedIn ? styles.statusOnline : styles.statusAnonymous}`}
              aria-hidden="true"
            />
            {loggedIn
              ? "已识别站点登录态，Try it out 会自动附带 Bearer 令牌"
              : "未检测到登录态，可匿名调试公开接口"}
          </span>
          <div className={styles.toolbarActions}>
            <a
              className={styles.toolbarLink}
              href="/openapi.json"
              target="_blank"
              rel="noopener noreferrer"
            >
              原始 JSON
              <ExternalLinkIcon width={13} height={13} aria-hidden="true" />
            </a>
            <Link className={styles.toolbarLink} to="/developers">
              <McpIcon width={14} height={14} aria-hidden="true" />
              CLI / MCP 开发者文档
            </Link>
          </div>
        </div>
        <div className={styles.frameCard} ref={frameCardRef}>
          <iframe
            className={styles.frame}
            src={FRAME_SRC}
            title="知光 API 接口文档（Swagger UI）"
            style={{ height: frameHeight }}
          />
        </div>
      </div>
    </AppLayout>
  );
};

export default ApiDocsPage;
