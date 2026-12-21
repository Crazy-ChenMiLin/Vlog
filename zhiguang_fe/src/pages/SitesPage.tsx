import { useEffect, useState } from "react";
import AppLayout from "@/components/layout/AppLayout";
import MainHeader from "@/components/layout/MainHeader";
import AuthStatus from "@/features/auth/AuthStatus";
import { CloseIcon, ExternalLinkIcon, SearchIcon } from "@/components/icons/Icon";
import { siteService, type SiteCategory, type SiteItem } from "@/services/siteService";
import { fetchServicesStatus, type SiteServiceStatus } from "@/services/statusService";
import styles from "./SitesPage.module.css";

const SEARCH_DEBOUNCE_MS = 250;
const STATUS_TIMEOUT_MS = 20000;
const OFFLINE_STATUS_LABELS: Record<string, string> = {
  offline: "无法访问",
  timeout: "检测超时",
  invalid: "响应异常"
};

type StatusState = {
  state: "checking" | "ready" | "unavailable";
  items: Record<string, SiteServiceStatus>;
};

const SitesPage = () => {
  const [categories, setCategories] = useState<SiteCategory[]>([]);
  const [sites, setSites] = useState<SiteItem[]>([]);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [status, setStatus] = useState<StatusState>({ state: "checking", items: {} });

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), STATUS_TIMEOUT_MS);
    setStatus({ state: "checking", items: {} });

    fetchServicesStatus(controller.signal)
      .then((data) => {
        if (!active) return;
        const items: Record<string, SiteServiceStatus> = {};
        for (const item of data.sites ?? []) {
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
  }, [reloadKey]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    siteService
      .list({ q: debouncedQuery, category: selectedCategory }, controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        setCategories(response.categories ?? []);
        setSites(response.items ?? []);
        setLoaded(true);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "加载站点失败");
        setLoading(false);
      });
    return () => controller.abort();
  }, [debouncedQuery, selectedCategory, reloadKey]);

  const clearQuery = () => {
    setQuery("");
    setDebouncedQuery("");
  };

  const errorPanel = (message: string) => (
    <div className={styles.stateBox}>
      <p className={styles.stateText}>{message}</p>
      <button type="button" className={styles.retryBtn} onClick={() => setReloadKey((key) => key + 1)}>
        重新加载
      </button>
    </div>
  );

  const renderStatusBadge = (site: SiteItem) => {
    if (site.status === "current") {
      return (
        <span className={styles.badgeCurrent}>
          <span className={styles.statusDot} />
          {site.statusText}
        </span>
      );
    }
    if (status.state === "checking") {
      return (
        <span className={styles.badgeChecking}>
          <span className={styles.statusDot} />
          检测中
        </span>
      );
    }
    const entry = status.state === "ready" && site.id ? status.items[site.id] : undefined;
    if (!entry || entry.status === "current") {
      return (
        <span className={styles.badgeChecking}>
          <span className={styles.statusDot} />
          状态未知
        </span>
      );
    }
    if (entry.status === "online") {
      return (
        <span className={styles.badgeOnline}>
          <span className={styles.statusDot} />
          {site.statusText || "在线运行"}
        </span>
      );
    }
    return (
      <span className={styles.badgeOffline}>
        <span className={styles.statusDot} />
        {OFFLINE_STATUS_LABELS[entry.status] ?? "状态未知"}
      </span>
    );
  };

  return (
    <AppLayout
      header={
        <MainHeader
          headline="站点矩阵"
          subtitle="陈米林 (chenmilin.xyz) 旗下服务与网站导航"
          rightSlot={<AuthStatus />}
        />
      }
      variant="cardless"
    >
      <div className={styles.wrapper}>
        {!loaded ? (
          error ? errorPanel(error) : <div className={styles.stateBox}><p className={styles.stateText}>加载中…</p></div>
        ) : (
          <>
            <div className={styles.categoryGrid} role="group" aria-label="站点分类">
              {categories.map((cat) => {
                const key = cat.key ?? "all";
                const active = selectedCategory === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    className={active ? `${styles.categoryCard} ${styles.categoryCardActive}` : styles.categoryCard}
                    onClick={() => setSelectedCategory(key)}
                  >
                    <span className={styles.categoryTop}>
                      <span className={styles.categoryIcon} aria-hidden="true">{cat.icon}</span>
                      <span className={styles.categoryCount}>{cat.count ?? 0}</span>
                    </span>
                    <span className={styles.categoryLabel}>{cat.label}</span>
                  </button>
                );
              })}
            </div>

            <div className={styles.searchBox}>
              <SearchIcon width={16} height={16} className={styles.searchIcon} />
              <input
                type="search"
                className={styles.searchInput}
                value={query}
                maxLength={50}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索站点名称、域名或描述"
                aria-label="搜索站点"
              />
              {query ? (
                <button type="button" className={styles.searchClear} onClick={clearQuery} aria-label="清空搜索">
                  <CloseIcon width={14} height={14} />
                </button>
              ) : null}
            </div>

            {error ? (
              errorPanel(error)
            ) : sites.length === 0 ? (
              <div className={styles.stateBox}><p className={styles.stateText}>没有找到匹配的站点</p></div>
            ) : (
              <div className={loading ? `${styles.grid} ${styles.gridLoading}` : styles.grid} aria-busy={loading}>
                {sites.map((site) => (
                  <div key={site.id} className={styles.card}>
                    <div>
                      <div className={styles.cardHeader}>
                        <div className={styles.cardTitleWrap}>
                          <div className={styles.cardIcon}>{site.icon}</div>
                          <div className={styles.cardNameBlock}>
                            <h3 className={styles.cardTitle}>{site.name}</h3>
                            <span className={styles.cardDomain}>{site.domain}</span>
                          </div>
                        </div>
                        {renderStatusBadge(site)}
                      </div>

                      <p className={styles.cardText}>{site.description}</p>
                    </div>

                    <div className={styles.cardFooter}>
                      <span className={styles.tagPill}>{site.categoryLabel}</span>
                      {site.status === "current" ? (
                        <span className={styles.visitBtnCurrent}>正在访问</span>
                      ) : (
                        <a
                          href={site.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={styles.visitBtn}
                        >
                          访问站点
                          <ExternalLinkIcon width={14} height={14} />
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </AppLayout>
  );
};

export default SitesPage;
