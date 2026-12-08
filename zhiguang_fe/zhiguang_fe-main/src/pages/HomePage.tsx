import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import MainHeader from "@/components/layout/MainHeader";
import CourseCard from "@/components/cards/CourseCard";
import LikeFavBar from "@/components/common/LikeFavBar";
import WaterfallLayout from "@/components/common/WaterfallLayout";
import SearchBar from "@/components/common/SearchBar";
import { useInfiniteScroll } from "@/hooks/useInfiniteScroll";
import { knowpostService } from "@/services/knowpostService";
import { searchService } from "@/services/searchService";
import type { FeedItem } from "@/types/knowpost";
import AuthStatus from "@/features/auth/AuthStatus";
import GlobalRagChat from "@/features/rag/components/GlobalRagChat";
import HomeSplash from "@/components/common/HomeSplash";
import { useAuth } from "@/context/AuthContext";
import {
  DEFAULT_DESCRIPTION,
  DEFAULT_TITLE,
  SITE_NAME,
  SITE_ORIGIN,
  usePageMeta
} from "@/hooks/usePageMeta";
import styles from "./HomePage.module.css";

const PAGE_SIZE = 20;
const SHUFFLE_INTERVAL_MS = 30_000;

const shuffleItems = (items: FeedItem[]) => {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
};

export const estimateFeedItemHeight = (item: FeedItem): number => {
  let h = item.coverImage ? 210 : 160;
  const titleLen = item.title ? item.title.length : 0;
  h += titleLen > 15 ? 48 : 24;
  const descLen = item.description ? item.description.trim().length : 0;
  if (descLen > 0) {
    h += descLen > 22 ? 40 : 20;
  }
  const tagCount = item.tags ? item.tags.length : 0;
  if (tagCount > 0) {
    h += tagCount > 3 ? 50 : 26;
  }
  h += 38; // footer
  h += 48; // padding and gaps
  return h;
};

const parseAuthorTags = (item: FeedItem): string[] => {
  try {
    return item.tagJson
      ? ((JSON.parse(item.tagJson) as unknown[]).filter((t) => typeof t === "string") as string[])
      : [];
  } catch {
    return [];
  }
};

const HomePage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = (searchParams.get("q") ?? "").trim();
  const searching = query.length > 0;
  const { user } = useAuth();

  // ---------- 搜索框与联想 ----------
  const [input, setInput] = useState(query);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [showLoginHint, setShowLoginHint] = useState(false);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    setInput(query);
  }, [query]);

  useEffect(() => () => {
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
  }, []);

  // ---------- 知识广场 feed ----------
  const [items, setItems] = useState<FeedItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const loadingMoreRef = useRef(false);
  const pageRef = useRef(1);
  const hasMoreRef = useRef(false);

  // ---------- 搜索结果 ----------
  const [searchItems, setSearchItems] = useState<FeedItem[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchLoadingMore, setSearchLoadingMore] = useState(false);
  const [searchHasMore, setSearchHasMore] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const searchAfterRef = useRef<string | null>(null);
  const searchHasMoreRef = useRef(false);
  const searchLoadingMoreRef = useRef(false);
  const lastQueryRef = useRef("");

  const homeJsonLd = useMemo(() => {
    const topItems = items.slice(0, 12);
    return {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      "@id": `${SITE_ORIGIN}/#collection`,
      name: DEFAULT_TITLE,
      description: DEFAULT_DESCRIPTION,
      url: `${SITE_ORIGIN}/`,
      inLanguage: "zh-CN",
      isPartOf: {
        "@type": "WebSite",
        "@id": `${SITE_ORIGIN}/#website`,
        name: SITE_NAME
      },
      ...(topItems.length > 0
        ? {
            mainEntity: {
              "@type": "ItemList",
              itemListElement: topItems.map((item, idx) => ({
                "@type": "ListItem",
                position: idx + 1,
                name: item.title,
                url: `${SITE_ORIGIN}/post/${item.id}`
              }))
            }
          }
        : {})
    };
  }, [items]);

  usePageMeta({
    title: searching ? `搜索「${query}」 - ${SITE_NAME}` : DEFAULT_TITLE,
    description: searching
      ? "在知光检索原创技术专栏、操作系统、系统架构与 AI 工程实践知文。"
      : DEFAULT_DESCRIPTION,
    canonicalPath: "/",
    ogType: "website",
    robots: searching ? "noindex, follow" : undefined,
    jsonLd: searching ? null : homeJsonLd
  });

  const loadPage = useCallback(async (nextPage: number, append = false) => {
    if (append) {
      if (loadingMoreRef.current) return;
      loadingMoreRef.current = true;
      setLoadingMore(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const resp = await knowpostService.feed(nextPage, PAGE_SIZE);
      const incoming = resp.items ?? [];
      const resolvedPage = resp.page ?? nextPage;
      const resolvedHasMore = append && incoming.length === 0 ? false : Boolean(resp.hasMore);

      setItems(prev => {
        if (!append) return incoming;
        const seen = new Set(prev.map(x => x.id));
        const uniqueIncoming = incoming.filter(x => !seen.has(x.id));
        return [...prev, ...uniqueIncoming];
      });
      pageRef.current = resolvedPage;
      hasMoreRef.current = resolvedHasMore;
      setHasMore(resolvedHasMore);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "加载失败";
      setError(msg);
    } finally {
      if (append) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      } else {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadPage(1);
  }, [loadPage]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setItems(prev => (prev.length > 1 ? shuffleItems(prev) : prev));
    }, SHUFFLE_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, []);

  const executeSearch = useCallback(async (keyword: string) => {
    const text = keyword.trim();
    if (!text) return;
    if (!user) setShowLoginHint(true);
    setSearchLoading(true);
    setSearchError(null);
    try {
      const resp = await searchService.query({ q: text, size: PAGE_SIZE });
      setSearchItems(resp.items ?? []);
      searchAfterRef.current = resp.nextAfter ?? null;
      searchHasMoreRef.current = Boolean(resp.hasMore);
      setSearchHasMore(Boolean(resp.hasMore));
    } catch (err) {
      searchAfterRef.current = null;
      searchHasMoreRef.current = false;
      setSearchItems([]);
      setSearchHasMore(false);
      setSearchError(err instanceof Error ? err.message : "搜索失败");
    } finally {
      setSearchLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!query) {
      lastQueryRef.current = "";
      searchAfterRef.current = null;
      searchHasMoreRef.current = false;
      setSearchItems([]);
      setSearchHasMore(false);
      setSearchError(null);
      return;
    }
    if (lastQueryRef.current === query) return;
    lastQueryRef.current = query;
    void executeSearch(query);
  }, [query, executeSearch]);

  const loadSearchMore = useCallback(async () => {
    if (searchLoadingMoreRef.current || !searchHasMoreRef.current || !query || !searchAfterRef.current) return;
    searchLoadingMoreRef.current = true;
    setSearchLoadingMore(true);
    setSearchError(null);
    try {
      const resp = await searchService.query({ q: query, size: PAGE_SIZE, after: searchAfterRef.current });
      const incoming = resp.items ?? [];
      setSearchItems(prev => {
        const seen = new Set(prev.map(x => x.id));
        const uniqueIncoming = incoming.filter(x => !seen.has(x.id));
        return [...prev, ...uniqueIncoming];
      });
      const nextHasMore = incoming.length === 0 ? false : Boolean(resp.hasMore);
      searchAfterRef.current = resp.nextAfter ?? null;
      searchHasMoreRef.current = nextHasMore;
      setSearchHasMore(nextHasMore);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "加载失败");
    } finally {
      searchLoadingMoreRef.current = false;
      setSearchLoadingMore(false);
    }
  }, [query]);

  const submitSearch = useCallback((raw?: string) => {
    const text = (raw ?? input).trim();
    if (!text) {
      setSearchParams({});
      return;
    }
    if (text === query) {
      void executeSearch(text);
      return;
    }
    setSearchParams({ q: text });
  }, [input, query, executeSearch, setSearchParams]);

  const clearSearch = useCallback(() => {
    setInput("");
    setSuggestions([]);
    setSearchParams({});
  }, [setSearchParams]);

  const handleInputChange = useCallback((val: string) => {
    setInput(val);
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(async () => {
      if (!val.trim()) {
        setSuggestions([]);
        setSuggestLoading(false);
        return;
      }
      try {
        setSuggestLoading(true);
        const resp = await searchService.suggest(val.trim(), 10);
        setSuggestions(resp.items ?? []);
      } catch {
        setSuggestions([]);
      } finally {
        setSuggestLoading(false);
      }
    }, 300);
  }, []);

  const handleLoadMore = useCallback(() => {
    if (searching) {
      void loadSearchMore();
      return;
    }
    if (loadingMoreRef.current || !hasMoreRef.current) return;
    void loadPage(pageRef.current + 1, true);
  }, [searching, loadSearchMore, loadPage]);

  const sentinelRef = useInfiniteScroll({
    hasMore: searching ? searchHasMore : hasMore,
    loading: searching ? searchLoading || searchLoadingMore : loading || loadingMore,
    error: searching ? searchError : error,
    itemCount: searching ? searchItems.length : items.length,
    onLoadMore: handleLoadMore
  });

  const renderCard = (item: FeedItem) => (
    <CourseCard
      id={item.id}
      title={item.title}
      summary={item.description ?? ""}
      tags={item.tags ?? []}
      isTop={item.isTop}
      authorTags={parseAuthorTags(item)}
      teacher={{ name: item.authorNickname, avatarUrl: item.authorAvatar ?? item.authorAvator }}
      coverImage={item.coverImage}
      to={`/post/${item.id}`}
      footerExtra={
        <LikeFavBar
          entityId={item.id}
          compact
          initialCounts={{ like: item.likeCount ?? 0, fav: item.favoriteCount ?? 0 }}
          initialState={{ liked: item.liked, faved: item.faved }}
        />
      }
    />
  );

  return (
    <AppLayout
      header={
        <MainHeader headline="知光" rightSlot={<AuthStatus />}>
          <SearchBar
            placeholder="搜索你想学习的知识..."
            value={input}
            suggestions={suggestions}
            suggestLoading={suggestLoading}
            onChange={handleInputChange}
            onSuggestionClick={(s) => {
              setInput(s);
              submitSearch(s);
            }}
            onSubmit={() => submitSearch()}
          />
        </MainHeader>
      }
      variant="cardless"
    >
      {searching ? null : <HomeSplash />}
      <GlobalRagChat />

      <section className={styles.feedSection} aria-labelledby="latest-knowposts-title">
        {searching ? (
          <header className={`${styles.feedHeader} ${styles.searchHeader}`}>
            <div className={styles.searchTitle}>
              <h2>搜索「{query}」</h2>
              <span className={styles.searchMeta}>
                {searchLoading
                  ? "搜索中…"
                  : searchItems.length
                    ? `已加载 ${searchItems.length} 条${searchHasMore ? "，继续下滑加载更多" : ""}`
                    : "没有找到相关内容"}
              </span>
            </div>
            <button type="button" className={styles.clearButton} onClick={clearSearch}>
              返回知识广场
            </button>
          </header>
        ) : (
          <header className={styles.feedHeader}>
            {!loading && items.length ? <span>{items.length} 篇</span> : null}
          </header>
        )}

        {searching && showLoginHint && !user ? (
          <div className={styles.loginHint}>
            当前为未登录状态，登录后可获得更完整的推荐与学习记录。
          </div>
        ) : null}

        {searching && searchError && searchItems.length === 0 ? (
          <div className={styles.feedError}>{searchError}</div>
        ) : null}
        {!searching && error && items.length === 0 ? <div className={styles.feedError}>{error}</div> : null}

        {searching ? (
          <WaterfallLayout
            items={searchItems}
            getItemKey={(item) => item.id}
            estimateHeight={estimateFeedItemHeight}
            gap={18}
            renderItem={renderCard}
          />
        ) : (
          <WaterfallLayout
            items={items}
            getItemKey={(item) => item.id}
            estimateHeight={estimateFeedItemHeight}
            gap={18}
            renderItem={renderCard}
          />
        )}

        {searching ? (
          searchLoading ? (
            <div className={styles.feedState}>搜索中...</div>
          ) : searchItems.length === 0 ? (
            <div className={styles.feedState}>换一个关键词试试，或返回知识广场浏览全部知文。</div>
          ) : null
        ) : loading ? (
          <div className={styles.feedState}>加载中...</div>
        ) : items.length === 0 ? (
          <div className={styles.feedState}>暂无内容</div>
        ) : null}

        <div ref={sentinelRef} className={styles.feedActions}>
          {searching
            ? searchItems.length > 0
              ? searchLoadingMore
                ? (
                  <div className={styles.feedLoadingMore}>
                    <span className={styles.loadingSpinner} aria-hidden="true" />
                    <span>正在加载更多...</span>
                  </div>
                )
                : searchError
                  ? (
                    <button type="button" className={styles.retryButton} onClick={handleLoadMore}>
                      加载失败，下滑或点击重试
                    </button>
                  )
                  : !searchHasMore
                    ? <span className={styles.feedEnd}>已经到底了</span>
                    : null
              : null
            : !loading && items.length > 0
              ? loadingMore
                ? (
                  <div className={styles.feedLoadingMore}>
                    <span className={styles.loadingSpinner} aria-hidden="true" />
                    <span>正在加载更多...</span>
                  </div>
                )
                : error && hasMore
                  ? (
                    <button type="button" className={styles.retryButton} onClick={handleLoadMore}>
                      加载失败，下滑或点击重试
                    </button>
                  )
                  : !hasMore
                    ? <span className={styles.feedEnd}>已经到底了</span>
                    : null
              : null}
        </div>
      </section>
    </AppLayout>
  );
};

export default HomePage;
