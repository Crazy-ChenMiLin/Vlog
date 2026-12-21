import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import MainHeader from "@/components/layout/MainHeader";
import AuthStatus from "@/features/auth/AuthStatus";
import { ExternalLinkIcon } from "@/components/icons/Icon";
import { usePageMeta } from "@/hooks/usePageMeta";
import { MCP_SERVICES, type McpServiceItem } from "@/data/mcpServices";
import { fetchServicesStatus, type McpServiceStatus } from "@/services/statusService";
import styles from "./McpServicesPage.module.css";

const STATUS_TIMEOUT_MS = 20000;

const STATUS_LABELS: Record<string, string> = {
  online: "在线",
  offline: "无法访问",
  timeout: "检测超时",
  invalid: "响应异常",
  unconfigured: "未监测"
};

type StatusState = {
  state: "checking" | "ready" | "unavailable";
  items: Record<string, McpServiceStatus>;
};

const McpServicesPage = () => {
  usePageMeta({
    title: "MCP 服务 - 知光",
    description:
      "陈米林（chenmilin.xyz）的远程 MCP 服务目录：知光 MCP、PMM MCP 与 Magpie Memory，含接入地址、鉴权方式与接入文档。",
    canonicalPath: "/mcp"
  });
  const [status, setStatus] = useState<StatusState>({ state: "checking", items: {} });
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), STATUS_TIMEOUT_MS);

    fetchServicesStatus(controller.signal)
      .then((data) => {
        if (!active) return;
        const items: Record<string, McpServiceStatus> = {};
        for (const item of data.mcp ?? []) {
          if (item?.id) items[item.id] = item;
        }
        setStatus({ state: "ready", items });
      })
      .catch(() => {
        if (active) setStatus({ state: "unavailable", items: {} });
      })
      .finally(() => window.clearTimeout(timer));

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, []);

  const copyEndpoint = async (id: string, endpoint: string) => {
    try {
      await navigator.clipboard.writeText(endpoint);
      setCopiedId(id);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      setCopiedId(null);
    }
  };

  const renderStatus = (service: McpServiceItem) => {
    if (status.state === "checking") {
      return (
        <span className={`${styles.badge} ${styles.badgeChecking}`}>
          <span className={styles.statusDot} aria-hidden="true" />
          检测中
        </span>
      );
    }
    const entry = status.state === "ready" ? status.items[service.id] : undefined;
    const label = entry ? STATUS_LABELS[entry.status] ?? "状态未知" : "状态未知";
    return (
      <span className={`${styles.badge} ${entry?.status === "online" ? styles.badgeOnline : styles.badgeOffline}`}>
        <span className={styles.statusDot} aria-hidden="true" />
        {label}
      </span>
    );
  };

  const renderToolCount = (service: McpServiceItem) => {
    const tools = status.state === "ready" ? status.items[service.id]?.tools : undefined;
    if (typeof tools === "number") return `${tools} 个`;
    return service.toolText ?? "-";
  };

  return (
    <AppLayout
      header={
        <MainHeader
          headline="MCP 服务"
          subtitle="陈米林（chenmilin.xyz）的远程 MCP 服务"
          rightSlot={<AuthStatus />}
        />
      }
      variant="cardless"
    >
      <div className={styles.page}>
        <div className={styles.grid}>
          {MCP_SERVICES.map((service) => (
            <article key={service.id} className={styles.card}>
              <div className={styles.cardHead}>
                <div className={styles.titleWrap}>
                  <span className={styles.icon} aria-hidden="true">{service.icon}</span>
                  <div className={styles.nameBlock}>
                    <h2 className={styles.title}>{service.name}</h2>
                    <span className={styles.category}>{service.categoryLabel}</span>
                  </div>
                </div>
                {renderStatus(service)}
              </div>

              <p className={styles.description}>{service.description}</p>

              <div className={styles.endpointRow}>
                <code className={styles.endpoint}>{service.endpoint}</code>
                <button
                  type="button"
                  className={styles.copyBtn}
                  onClick={() => void copyEndpoint(service.id, service.endpoint)}
                  aria-label={`复制 ${service.name} 接入地址`}
                >
                  {copiedId === service.id ? "已复制" : "复制"}
                </button>
              </div>

              <dl className={styles.metaList}>
                <div className={styles.metaRow}>
                  <dt>工具</dt>
                  <dd>{renderToolCount(service)}</dd>
                </div>
                <div className={styles.metaRow}>
                  <dt>鉴权</dt>
                  <dd>{service.auth}</dd>
                </div>
              </dl>

              {service.docsPath || service.docsUrl || service.repoUrl ? (
                <div className={styles.actions}>
                  {service.docsPath ? (
                    <Link className={styles.actionLink} to={service.docsPath}>
                      接入文档
                    </Link>
                  ) : null}
                  {service.docsUrl ? (
                    <a className={styles.actionLink} href={service.docsUrl} target="_blank" rel="noopener noreferrer">
                      文档
                      <ExternalLinkIcon width={12} height={12} aria-hidden="true" />
                    </a>
                  ) : null}
                  {service.repoUrl ? (
                    <a className={styles.actionLink} href={service.repoUrl} target="_blank" rel="noopener noreferrer">
                      源码
                      <ExternalLinkIcon width={12} height={12} aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              ) : null}
            </article>
          ))}
        </div>
      </div>
    </AppLayout>
  );
};

export default McpServicesPage;
