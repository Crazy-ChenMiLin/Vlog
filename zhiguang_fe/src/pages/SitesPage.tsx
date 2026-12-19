import { useEffect, useState } from "react";
import AppLayout from "@/components/layout/AppLayout";
import MainHeader from "@/components/layout/MainHeader";
import AuthStatus from "@/features/auth/AuthStatus";
import { CloseIcon, ExternalLinkIcon, SearchIcon } from "@/components/icons/Icon";
import { siteService, type SiteCategory, type SiteItem } from "@/services/siteService";
import styles from "./SitesPage.module.css";

const SEARCH_DEBOUNCE_MS = 250;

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

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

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
                        {site.status === "current" ? (
                          <span className={styles.badgeCurrent}>
                            <span className={styles.statusDot} />
                            {site.statusText}
                          </span>
                        ) : (
                          <span className={styles.badgeOnline}>
                            <span className={styles.statusDot} />
                            {site.statusText}
                          </span>
                        )}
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
