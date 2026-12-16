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
import { botpostService } from "@/services/botpostService";
import { searchService } from "@/services/searchService";
import type { FeedItem, FeedPriceType } from "@/types/knowpost";
import type { BotPostChannelItem, BotPostItem } from "@/types/botpost";
import NewsEditorialFeed from "@/components/cards/NewsEditorialFeed";
import AuthStatus from "@/features/auth/AuthStatus";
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
const COMPACT_CHANNEL_LIMIT = 6;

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

// 资讯卡无封面/标签/互动，高度估算单独一套
export const estimateNewsItemHeight = (item: BotPostItem): number => {
  let h = 24; // meta row
  const titleLen = item.title ? item.title.length : 0;
  h += titleLen > 22 ? 66 : 44;
  const descLen = item.description ? item.description.trim().length : 0;
  if (descLen > 0) {
    h += descLen > 60 ? 84 : descLen > 30 ? 64 : 44;
  }
  h += 30; // footer
  h += 46; // padding and gaps
  return h;
};

const HomePage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = (searchParams.get("q") ?? "").trim();
  const searching = query.length > 0;
  const tab: "posts" | "news" = searchParams.get("tab") === "news" ? "news" : "posts";
  const rawPrice = searchParams.get("price");
  const priceType: FeedPriceType = rawPrice === "free" || rawPrice === "paid" ? rawPrice : "all";
  const activeChannel = tab === "news" ? (searchParams.get("channel") ?? "").trim() : "";
  const { user } = useAuth();
  const isLoggedIn = Boolean(user);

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
  const feedReqSeqRef = useRef(0);

  // ---------- 来源 tab：精选知文 / 科技资讯 ----------
  const [newsItems, setNewsItems] = useState<BotPostItem[]>([]);
  const [newsHasMore, setNewsHasMore] = useState(false);
  const [newsLoading, setNewsLoading] = useState<boolean>(false);
  const [newsLoadingMore, setNewsLoadingMore] = useState<boolean>(false);
  const [newsError, setNewsError] = useState<string | null>(null);
  const [newsChannels, setNewsChannels] = useState<BotPostChannelItem[]>([]);


  const newsLoadingMoreRef = useRef(false);
  const newsPageRef = useRef(1);
  const newsHasMoreRef = useRef(false);
  const loadedNewsChannelRef = useRef<string | null>(null);
  const newsReqSeqRef = useRef(0);
  const channelsLoadedRef = useRef(false);

  // ---------- 搜索结果 ----------
  const [searchItems, setSearchItems] = useState<FeedItem[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchLoadingMore, setSearchLoadingMore] = useState(false);
  const [searchHasMore, setSearchHasMore] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const searchAfterRef = useRef<string | null>(null);
  const searchHasMoreRef = useRef(false);
  const searchLoadingMoreRef = useRef(false);
  const lastSearchKeyRef = useRef("");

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

  const loadPage = useCallback(async (nextPage: number, append = false, targetPriceType: FeedPriceType = priceType) => {
    if (append) {
      if (loadingMoreRef.current) return;
      loadingMoreRef.current = true;
      setLoadingMore(true);
    } else {
      loadingMoreRef.current = false;
      setLoadingMore(false);
      setLoading(true);
    }
    setError(null);
    const reqSeq = ++feedReqSeqRef.current;

    try {
      const resp = await knowpostService.feed(nextPage, PAGE_SIZE, targetPriceType);
      if (reqSeq !== feedReqSeqRef.current) return;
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
      if (reqSeq !== feedReqSeqRef.current) return;
      const msg = err instanceof Error ? err.message : "加载失败";
      setError(msg);
    } finally {
      if (reqSeq === feedReqSeqRef.current) {
        if (append) {
          loadingMoreRef.current = false;
          setLoadingMore(false);
        } else {
          setLoading(false);
        }
      }
    }
  }, [priceType]);

  useEffect(() => {
    void loadPage(1, false, priceType);
  }, [loadPage, priceType]);

  const loadNewsPage = useCallback(async (nextPage: number, append = false, channel = "") => {
    if (append) {
      if (newsLoadingMoreRef.current) return;
      newsLoadingMoreRef.current = true;
      setNewsLoadingMore(true);
    } else {
      newsLoadingMoreRef.current = false;
      setNewsLoadingMore(false);
      setNewsLoading(true);
    }
    setNewsError(null);
    const reqSeq = ++newsReqSeqRef.current;

    try {
      const resp = await botpostService.feed(nextPage, PAGE_SIZE, channel || undefined);
      if (reqSeq !== newsReqSeqRef.current) return;
      const incoming = resp.items ?? [];
      const resolvedPage = resp.page ?? nextPage;
      const resolvedHasMore = append && incoming.length === 0 ? false : Boolean(resp.hasMore);

      setNewsItems(prev => {
        if (!append) return incoming;
        const seen = new Set(prev.map(x => x.id));
        return [...prev, ...incoming.filter(x => !seen.has(x.id))];
      });
      newsPageRef.current = resolvedPage;
      newsHasMoreRef.current = resolvedHasMore;
      setNewsHasMore(resolvedHasMore);
      loadedNewsChannelRef.current = channel;
    } catch (err) {
      if (reqSeq !== newsReqSeqRef.current) return;
      setNewsError(err instanceof Error ? err.message : "加载失败");
    } finally {
      if (reqSeq === newsReqSeqRef.current) {
        if (append) {
          newsLoadingMoreRef.current = false;
          setNewsLoadingMore(false);
        } else {
          setNewsLoading(false);
        }
      }
    }
  }, []);

  const loadNewsChannels = useCallback(async () => {
    if (channelsLoadedRef.current) return;
    channelsLoadedRef.current = true;
    try {
      const resp = await botpostService.channels();
      setNewsChannels(resp.channels ?? []);
    } catch {
      channelsLoadedRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (searching || tab !== "news") return;
    void loadNewsChannels();
    if (loadedNewsChannelRef.current !== activeChannel) {
      void loadNewsPage(1, false, activeChannel);
    }
  }, [searching, tab, activeChannel, loadNewsChannels, loadNewsPage]);

  const switchTab = useCallback((nextTab: "posts" | "news") => {
    if (nextTab === tab) return;
    const next = new URLSearchParams(searchParams);
    next.delete("q");
    if (nextTab === "news") {
      next.set("tab", "news");
      next.delete("price");
    } else {
      next.delete("tab");
      next.delete("channel");
    }
    setSearchParams(next);
  }, [tab, searchParams, setSearchParams]);

  const selectPriceType = useCallback((nextPriceType: FeedPriceType) => {
    if (nextPriceType === priceType) return;
    const next = new URLSearchParams(searchParams);
    if (nextPriceType === "all") {
      next.delete("price");
    } else {
      next.set("price", nextPriceType);
    }
    setSearchParams(next);
  }, [priceType, searchParams, setSearchParams]);

  const selectNewsChannel = useCallback((nextChannel: string) => {
    const normalized = nextChannel.trim();
    if (tab === "news" && normalized === activeChannel) return;
    const next = new URLSearchParams(searchParams);
    next.set("tab", "news");
    next.delete("q");
    if (normalized) {
      next.set("channel", normalized);
    } else {
      next.delete("channel");
    }
    setSearchParams(next);
  }, [tab, activeChannel, searchParams, setSearchParams]);

  const handleCardChannelClick = useCallback((clickedChannel: string) => {
    const next = activeChannel === clickedChannel ? "" : clickedChannel;
    selectNewsChannel(next);
  }, [activeChannel, selectNewsChannel]);

  const effectiveChannels = useMemo<BotPostChannelItem[]>(() => {
    const base: BotPostChannelItem[] = newsChannels.length > 0
      ? [...newsChannels]
      : Array.from(new Set(newsItems.map(item => item.channel).filter(Boolean)))
          .map(ch => ({ channel: ch, count: 0 }));
    if (activeChannel && !base.some(c => c.channel === activeChannel)) {
      base.unshift({ channel: activeChannel, count: 0 });
    }
    return base;
  }, [newsChannels, newsItems, activeChannel]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setItems(prev => (prev.length > 1 ? shuffleItems(prev) : prev));
    }, SHUFFLE_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, []);

  const executeSearch = useCallback(async (keyword: string, targetPriceType: FeedPriceType = priceType) => {
    const text = keyword.trim();
    if (!text) return;
    if (!isLoggedIn) setShowLoginHint(true);
    setSearchLoading(true);
    setSearchError(null);
    try {
      const resp = await searchService.query({ q: text, size: PAGE_SIZE, priceType: targetPriceType });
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
  }, [isLoggedIn, priceType]);

  useEffect(() => {
    if (!query) {
      lastSearchKeyRef.current = "";
      searchAfterRef.current = null;
      searchHasMoreRef.current = false;
      setSearchItems([]);
      setSearchHasMore(false);
      setSearchError(null);
      return;
    }
    const searchKey = `${query}::${priceType}`;
    if (lastSearchKeyRef.current === searchKey) return;
    lastSearchKeyRef.current = searchKey;
    void executeSearch(query, priceType);
  }, [query, priceType, executeSearch]);

  const loadSearchMore = useCallback(async () => {
    if (searchLoadingMoreRef.current || !searchHasMoreRef.current || !query || !searchAfterRef.current) return;
    searchLoadingMoreRef.current = true;
    setSearchLoadingMore(true);
    setSearchError(null);
    try {
      const resp = await searchService.query({
        q: query,
        size: PAGE_SIZE,
        after: searchAfterRef.current,
        priceType
      });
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
  }, [query, priceType]);

  const submitSearch = useCallback((raw?: string) => {
    const text = (raw ?? input).trim();
    const next = new URLSearchParams(searchParams);
    if (!text) {
      next.delete("q");
      setSearchParams(next);
      return;
    }
    if (text === query) {
      void executeSearch(text);
      return;
    }
    next.set("q", text);
    setSearchParams(next);
  }, [input, query, executeSearch, searchParams, setSearchParams]);

  const clearSearch = useCallback(() => {
    setInput("");
    setSuggestions([]);
    const next = new URLSearchParams(searchParams);
    next.delete("q");
    setSearchParams(next);
  }, [searchParams, setSearchParams]);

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
    if (tab === "news") {
      if (newsLoadingMoreRef.current || !newsHasMoreRef.current) return;
      void loadNewsPage(newsPageRef.current + 1, true, activeChannel);
      return;
    }
    if (loadingMoreRef.current || !hasMoreRef.current) return;
    void loadPage(pageRef.current + 1, true, priceType);
  }, [searching, loadSearchMore, loadPage, priceType, tab, activeChannel, loadNewsPage]);

  const sentinelRef = useInfiniteScroll({
    hasMore: searching ? searchHasMore : tab === "news" ? newsHasMore : hasMore,
    loading: searching
      ? searchLoading || searchLoadingMore
      : tab === "news"
        ? newsLoading || newsLoadingMore
        : loading || loadingMore,
    error: searching ? searchError : tab === "news" ? newsError : error,
    itemCount: searching ? searchItems.length : tab === "news" ? newsItems.length : items.length,
    onLoadMore: handleLoadMore
  });

  const renderCard = (item: FeedItem) => (
    <CourseCard
      id={item.id}
      title={item.title}
      summary={item.description ?? ""}
      tags={item.tags ?? []}
      isPaid={Boolean(item.isPaid)}
      priceFen={item.priceFen ?? null}
      hasEntitlement={item.hasEntitlement ?? null}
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

  const visibleChipChannels =
    effectiveChannels.length <= COMPACT_CHANNEL_LIMIT
      ? effectiveChannels
      : effectiveChannels.slice(0, COMPACT_CHANNEL_LIMIT - 1);
  const useChannelDropdown = effectiveChannels.length > COMPACT_CHANNEL_LIMIT;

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
      {searching || tab === "news" ? null : <HomeSplash />}

      <section className={styles.feedSection} aria-labelledby="latest-knowposts-title">
        {!searching ? (
          <div className={styles.switcherArea}>
            <div className={styles.tabBar} role="tablist" aria-label="知识广场内容来源">
              <div className={styles.tabList}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "posts"}
                  className={`${styles.tabButton} ${tab === "posts" ? styles.tabButtonActive : ""}`}
                  onClick={() => switchTab("posts")}
                >
                  原创文章
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "news"}
                  className={`${styles.tabButton} ${tab === "news" ? styles.tabButtonActive : ""}`}
                  onClick={() => switchTab("news")}
                >
                  <span>科技资讯</span>
                  <span className={styles.tabBadge}>实时</span>
                </button>
              </div>
              <span className={styles.tabHint}>
                {tab === "posts" ? "站内原创专栏与深度教程" : "技术频道实时聚合 · 点击卡片直达原文"}
              </span>
            </div>

            {tab === "news" ? (
              <div className={styles.newsFilterBar} aria-label="资讯频道筛选">
                <div className={styles.channelChips}>
                  <button
                    type="button"
                    className={`${styles.channelChip} ${!activeChannel ? styles.channelChipActive : ""}`}
                    onClick={() => selectNewsChannel("")}
                  >
                    全部频道
                  </button>
                  {visibleChipChannels.map(({ channel, count }) => (
                    <button
                      key={channel}
                      type="button"
                      className={`${styles.channelChip} ${activeChannel === channel ? styles.channelChipActive : ""}`}
                      onClick={() => selectNewsChannel(channel)}
                    >
                      <span>{channel}</span>
                      {count > 0 ? <span className={styles.channelCount}>{count}</span> : null}
                    </button>
                  ))}
                  {useChannelDropdown ? (
                    <label className={styles.channelSelectWrap}>
                      <span className={styles.channelSelectLabel}>更多频道</span>
                      <select
                        className={styles.channelSelect}
                        aria-label="选择资讯来源频道"
                        value={activeChannel}
                        onChange={(e) => selectNewsChannel(e.target.value)}
                      >
                        <option value="">全部频道</option>
                        {effectiveChannels.map(({ channel, count }) => (
                          <option key={channel} value={channel}>
                            {count > 0 ? `${channel} (${count})` : channel}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                </div>
                {activeChannel ? (
                  <button
                    type="button"
                    className={styles.resetFilterButton}
                    onClick={() => selectNewsChannel("")}
                  >
                    恢复全部
                  </button>
                ) : null}
              </div>
            ) : (
              <div className={styles.newsFilterBar} aria-label="原创文章类型筛选">
                <div className={styles.channelChips}>
                  {(
                    [
                      { value: "all", label: "全部文章" },
                      { value: "free", label: "公开文章" },
                      { value: "paid", label: "付费文章" }
                    ] as const
                  ).map(option => (
                    <button
                      key={option.value}
                      type="button"
                      className={`${styles.channelChip} ${priceType === option.value ? styles.channelChipActive : ""}`}
                      onClick={() => selectPriceType(option.value)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <div className={styles.filterMeta}>
                  <span className={styles.filterTip}>
                    {priceType === "paid" ? "点开付费文章可直接查看并扫码解锁" : "支持按公开与付费专栏筛选"}
                  </span>
                  {priceType !== "all" ? (
                    <button
                      type="button"
                      className={styles.resetFilterButton}
                      onClick={() => selectPriceType("all")}
                    >
                      恢复全部
                    </button>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        ) : null}
        {searching ? (
          <>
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
                {tab === "news" ? "返回科技资讯" : "返回知识广场"}
              </button>
            </header>
            <div className={styles.newsFilterBar} aria-label="搜索结果文章类型筛选">
              <div className={styles.channelChips}>
                {(
                  [
                    { value: "all", label: "全部文章" },
                    { value: "free", label: "公开文章" },
                    { value: "paid", label: "付费文章" }
                  ] as const
                ).map(option => (
                  <button
                    key={option.value}
                    type="button"
                    className={`${styles.channelChip} ${priceType === option.value ? styles.channelChipActive : ""}`}
                    onClick={() => selectPriceType(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              {priceType !== "all" ? (
                <button
                  type="button"
                  className={styles.resetFilterButton}
                  onClick={() => selectPriceType("all")}
                >
                  恢复全部
                </button>
              ) : null}
            </div>
          </>
        ) : null}

        {searching && showLoginHint && !user ? (
          <div className={styles.loginHint}>
            当前为未登录状态，登录后可获得更完整的推荐与学习记录。
          </div>
        ) : null}

        {searching && searchError && searchItems.length === 0 ? (
          <div className={styles.feedError}>{searchError}</div>
        ) : null}
        {!searching && tab === "news" && newsError && newsItems.length === 0 ? (
          <div className={styles.feedError}>{newsError}</div>
        ) : null}
        {!searching && tab === "posts" && error && items.length === 0 ? <div className={styles.feedError}>{error}</div> : null}

        {searching ? (
          <WaterfallLayout
            items={searchItems}
            getItemKey={(item) => item.id}
            estimateHeight={estimateFeedItemHeight}
            gap={18}
            renderItem={renderCard}
          />
        ) : tab === "news" ? (
          <NewsEditorialFeed
            items={newsItems}
            activeChannel={activeChannel}
            onChannelClick={handleCardChannelClick}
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
        ) : tab === "news" ? (
          newsLoading ? (
            <div className={styles.feedState}>加载中...</div>
          ) : newsItems.length === 0 ? (
            <div className={styles.feedState}>
              {activeChannel ? (
                <div className={styles.emptyWithAction}>
                  <span>频道「{activeChannel}」暂无资讯</span>
                  <button
                    type="button"
                    className={styles.retryButton}
                    onClick={() => selectNewsChannel("")}
                  >
                    查看全部频道
                  </button>
                </div>
              ) : (
                "资讯暂未收录，稍后再来看看"
              )}
            </div>
          ) : null
        ) : loading ? (
          <div className={styles.feedState}>加载中...</div>
        ) : items.length === 0 ? (
          <div className={styles.feedState}>
            {priceType !== "all" ? (
              <div className={styles.emptyWithAction}>
                <span>{priceType === "paid" ? "暂无付费文章" : "暂无公开文章"}</span>
                <button
                  type="button"
                  className={styles.retryButton}
                  onClick={() => selectPriceType("all")}
                >
                  查看全部文章
                </button>
              </div>
            ) : (
              "暂无内容"
            )}
          </div>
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
            : tab === "news"
              ? newsItems.length > 0
                ? newsLoadingMore
                  ? (
                    <div className={styles.feedLoadingMore}>
                      <span className={styles.loadingSpinner} aria-hidden="true" />
                      <span>正在加载更多...</span>
                    </div>
                  )
                  : newsError
                    ? (
                      <button type="button" className={styles.retryButton} onClick={handleLoadMore}>
                        加载失败，下滑或点击重试
                      </button>
                    )
                    : !newsHasMore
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
