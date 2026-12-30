import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import MainHeader from "@/components/layout/MainHeader";
import CourseCard from "@/components/cards/CourseCard";
import LikeFavBar from "@/components/common/LikeFavBar";
import WaterfallLayout from "@/components/common/WaterfallLayout";
import SearchBar from "@/components/common/SearchBar";
import { useInfiniteScroll } from "@/hooks/useInfiniteScroll";
import { ApiError } from "@/services/apiClient";
import { knowpostService } from "@/services/knowpostService";
import { botpostService } from "@/services/botpostService";
import { searchService } from "@/services/searchService";
import type { FeedItem, FeedPriceType } from "@/types/knowpost";
import type { BotPostChannelItem, BotPostItem } from "@/types/botpost";
import NewsEditorialFeed from "@/components/cards/NewsEditorialFeed";
import PostsSectionedFeed from "@/components/cards/PostsSectionedFeed";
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
const COMPACT_CHANNEL_LIMIT = 6;
const ARTICLE_SORT_OPTIONS = [
  { value: "recommended", label: "推荐" },
  { value: "latest", label: "最新" }
] as const;
type ArticleSort = (typeof ARTICLE_SORT_OPTIONS)[number]["value"];
const ARTICLE_PRICE_FILTERS = [
  { value: "free", label: "公开文章" },
  { value: "paid", label: "付费文章" }
] as const;

export const estimateFeedItemHeight = (
  item: FeedItem,
  options: { showSummary?: boolean; showTags?: boolean } = {}
): number => {
  const { showSummary = true, showTags = true } = options;
  if (!showSummary && !showTags) {
    let h = 190;
    const titleLen = item.title ? item.title.length : 0;
    h += titleLen > 16 ? 44 : 24;
    h += 36;
    return h;
  }
  let h = item.coverImage ? 210 : 160;
  const titleLen = item.title ? item.title.length : 0;
  h += titleLen > 15 ? 48 : 24;
  if (showSummary) {
    const descLen = item.description ? item.description.trim().length : 0;
    if (descLen > 0) {
      h += descLen > 22 ? 40 : 20;
    }
  }
  if (showTags) {
    const tagCount = item.tags ? item.tags.length : 0;
    if (tagCount > 0) {
      h += tagCount > 3 ? 50 : 26;
    }
  }
  h += 38; // footer
  h += 48; // padding and gaps
  return h;
};

const estimateSearchItemHeight = (item: FeedItem) =>
  estimateFeedItemHeight(item, { showSummary: true, showTags: true });

const estimateBrowseItemHeight = (item: FeedItem) =>
  estimateFeedItemHeight(item, { showSummary: false, showTags: false });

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
  const { user, isLoading: authLoading } = useAuth();
  const isLoggedIn = Boolean(user);
  const articleSort: ArticleSort = isLoggedIn && searchParams.get("sort") !== "latest" ? "recommended" : "latest";
  const feedKey = `${user?.id ?? "visitor"}:${articleSort}:${priceType}`;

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
  const [feedItems, setItems] = useState<FeedItem[]>([]);
  const [loadedFeedKey, setLoadedFeedKey] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [cursorExpired, setCursorExpired] = useState(false);
  const isCurrentFeed = loadedFeedKey === feedKey;
  const items = isCurrentFeed ? feedItems : [];

  const loadingMoreRef = useRef(false);
  const pageRef = useRef(1);
  const cursorRef = useRef<string | undefined>(undefined);
  const hasMoreRef = useRef(false);
  const feedRequestRef = useRef<AbortController | null>(null);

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

  const loadPage = useCallback(async (nextPage: number, append = false) => {
    if (append) {
      if (loadingMoreRef.current) return;
      loadingMoreRef.current = true;
      setLoadingMore(true);
    } else {
      setLoadedFeedKey(feedKey);
      setItems([]);
      pageRef.current = 1;
      cursorRef.current = undefined;
      hasMoreRef.current = false;
      setHasMore(false);
      loadingMoreRef.current = false;
      setLoadingMore(false);
      setLoading(true);
    }
    setError(null);
    setCursorExpired(false);
    feedRequestRef.current?.abort();
    const request = new AbortController();
    feedRequestRef.current = request;

    try {
      const resp = articleSort === "recommended"
        ? await knowpostService.recommendedFeed(PAGE_SIZE, priceType, cursorRef.current, request.signal)
        : await knowpostService.feed(nextPage, PAGE_SIZE, priceType, request.signal);
      if (request.signal.aborted) return;
      const incoming = resp.items ?? [];
      cursorRef.current = "nextCursor" in resp ? resp.nextCursor ?? undefined : undefined;
      const resolvedHasMore = "hasMore" in resp
        ? Boolean(resp.hasMore) && (!append || incoming.length > 0)
        : Boolean(cursorRef.current);

      setItems(prev => {
        if (!append) return incoming;
        const seen = new Set(prev.map(x => x.id));
        const uniqueIncoming = incoming.filter(x => {
          if (seen.has(x.id)) return false;
          seen.add(x.id);
          return true;
        });
        return [...prev, ...uniqueIncoming];
      });
      pageRef.current = "page" in resp ? resp.page : nextPage;
      hasMoreRef.current = resolvedHasMore;
      setHasMore(resolvedHasMore);
    } catch (err) {
      if (request.signal.aborted) return;
      setCursorExpired(err instanceof ApiError && err.status === 410);
      const msg = err instanceof Error ? err.message : "加载失败";
      setError(msg);
    } finally {
      if (!request.signal.aborted) {
        if (append) {
          loadingMoreRef.current = false;
          setLoadingMore(false);
        } else {
          setLoading(false);
        }
      }
    }
  }, [articleSort, feedKey, priceType]);

  useEffect(() => {
    if (searching || tab !== "posts" || authLoading) return;
    void loadPage(1);
    return () => feedRequestRef.current?.abort();
  }, [authLoading, loadPage, searching, tab]);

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
    if (searching) return;
    void loadNewsChannels();
  }, [searching, loadNewsChannels]);

  useEffect(() => {
    if (searching || tab !== "news") return;
    if (loadedNewsChannelRef.current !== activeChannel) {
      void loadNewsPage(1, false, activeChannel);
    }
  }, [searching, tab, activeChannel, loadNewsPage]);

  const togglePriceType = useCallback((nextPriceType: Exclude<FeedPriceType, "all">) => {
    const next = new URLSearchParams(searchParams);
    const wasNews = tab === "news";
    next.delete("tab");
    next.delete("channel");
    if (!wasNews && nextPriceType === priceType) {
      next.delete("price");
    } else {
      next.set("price", nextPriceType);
    }
    setSearchParams(next);
  }, [tab, priceType, searchParams, setSearchParams]);

  const selectArticleSort = (sort: ArticleSort) => {
    if (tab === "posts" && sort === articleSort) return;
    const next = new URLSearchParams(searchParams);
    next.delete("tab");
    next.delete("channel");
    if (sort === "latest") next.set("sort", sort);
    else next.delete("sort");
    setSearchParams(next);
  };

  const selectPostsSource = useCallback(() => {
    if (tab === "posts") return;
    const next = new URLSearchParams(searchParams);
    next.delete("tab");
    next.delete("channel");
    setSearchParams(next);
  }, [tab, searchParams, setSearchParams]);

  // 顶部频道胶囊与「公开/付费」保持一致的再点取消交互：再点已选频道时保留在 tab=news（全部频道），不跳回原创文章
  const selectNewsChannel = useCallback((nextChannel: string) => {
    const normalized = nextChannel.trim();
    const next = new URLSearchParams(searchParams);
    next.delete("q");
    next.delete("price");
    next.set("tab", "news");
    if (!normalized || (tab === "news" && normalized === activeChannel)) {
      next.delete("channel");
    } else {
      next.set("channel", normalized);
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
    if (!isCurrentFeed || cursorExpired || loadingMoreRef.current || !hasMoreRef.current) return;
    void loadPage(pageRef.current + 1, true);
  }, [searching, loadSearchMore, loadPage, isCurrentFeed, cursorExpired, tab, activeChannel, loadNewsPage]);

  const sentinelRef = useInfiniteScroll({
    hasMore: searching ? searchHasMore : tab === "news" ? newsHasMore : isCurrentFeed && hasMore,
    loading: searching
      ? searchLoading || searchLoadingMore
      : tab === "news"
        ? newsLoading || newsLoadingMore
        : authLoading || !isCurrentFeed || loading || loadingMore,
    error: searching ? searchError : tab === "news" ? newsError : error,
    itemCount: searching ? searchItems.length : tab === "news" ? newsItems.length : items.length,
    onLoadMore: handleLoadMore
  });

  const markPurchased = useCallback((postId: string) => {
    const apply = (item: FeedItem): FeedItem =>
      item.id === postId ? { ...item, hasEntitlement: true } : item;
    setItems(prev => prev.map(apply));
    setSearchItems(prev => prev.map(apply));
  }, []);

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
      variant={searching ? "default" : "media"}
      showSummary={searching}
      showTags={searching}
      onPurchased={markPurchased}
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
        <MainHeader
          headline="知光"
          centerSlot={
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
          }
          rightSlot={<AuthStatus />}
        />
      }
      variant="canvas"
    >
      {searching || tab === "news" ? null : <HomeSplash />}

      <section className={styles.feedSection} aria-labelledby="latest-knowposts-title">
        {!searching ? (
          <div className={styles.switcherArea}>
            <div className={styles.postsFilterRow}>
              <div className={styles.channelChips} role="group" aria-label="内容来源">
                <button
                  type="button"
                  className={`${styles.channelChip} ${tab === "posts" ? styles.channelChipActive : ""}`}
                  aria-pressed={tab === "posts"}
                  onClick={selectPostsSource}
                >
                  原创文章
                </button>
                <button
                  type="button"
                  className={`${styles.channelChip} ${tab === "news" ? styles.channelChipActive : ""}`}
                  aria-pressed={tab === "news"}
                  onClick={() => selectNewsChannel("")}
                >
                  科技资讯
                </button>
              </div>
              <span className={styles.filterDivider} aria-hidden="true" />
              {isLoggedIn && (
                <div className={styles.channelChips} role="group" aria-label="原创文章排序">
                  {ARTICLE_SORT_OPTIONS.map(option => {
                    const active = tab === "posts" && articleSort === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        className={`${styles.channelChip} ${active ? styles.channelChipActive : ""}`}
                        aria-pressed={active}
                        onClick={() => selectArticleSort(option.value)}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              )}
              {isLoggedIn ? <span className={styles.filterDivider} aria-hidden="true" /> : null}
              <div className={styles.channelChips} role="group" aria-label="原创文章类型筛选">
                {ARTICLE_PRICE_FILTERS.map(option => {
                  const active = tab === "posts" && priceType === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      className={`${styles.channelChip} ${active ? styles.channelChipActive : ""}`}
                      aria-pressed={active}
                      onClick={() => togglePriceType(option.value)}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              {effectiveChannels.length > 0 ? (
                <>
                  <span className={styles.filterDivider} aria-hidden="true" />
                  <div className={styles.channelChips} role="group" aria-label="站外资讯频道">
                    {visibleChipChannels.map(({ channel }) => {
                      const active = tab === "news" && activeChannel === channel;
                      return (
                        <button
                          key={channel}
                          type="button"
                          className={`${styles.channelChip} ${active ? styles.channelChipActive : ""}`}
                          aria-pressed={active}
                          onClick={() => selectNewsChannel(channel)}
                        >
                          {channel}
                        </button>
                      );
                    })}
                    {useChannelDropdown ? (
                      <select
                        className={styles.channelSelect}
                        aria-label="选择资讯来源频道"
                        value={tab === "news" ? activeChannel : ""}
                        onChange={(e) => selectNewsChannel(e.target.value)}
                      >
                        <option value="">更多频道</option>
                        {effectiveChannels.map(({ channel }) => (
                          <option key={channel} value={channel}>
                            {channel}
                          </option>
                        ))}
                      </select>
                    ) : null}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        ) : null}
        {searching ? (
          <div className={styles.newsFilterBar} aria-label="搜索结果文章类型筛选">
            <div className={styles.channelChips}>
              {ARTICLE_PRICE_FILTERS.map(option => (
                <button
                  key={option.value}
                  type="button"
                  className={`${styles.channelChip} ${priceType === option.value ? styles.channelChipActive : ""}`}
                  aria-pressed={priceType === option.value}
                  onClick={() => togglePriceType(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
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
        {!searching && tab === "posts" && isCurrentFeed && error && items.length === 0 ? (
          <div className={styles.feedError}>
            {error} <button type="button" className={styles.retryButton} onClick={() => void loadPage(1)}>重试</button>
          </div>
        ) : null}

        {searching ? (
          <WaterfallLayout
            items={searchItems}
            getItemKey={(item) => item.id}
            estimateHeight={estimateSearchItemHeight}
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
          <PostsSectionedFeed
            items={items}
            estimateHeight={estimateBrowseItemHeight}
            renderCard={renderCard}
            onPurchased={markPurchased}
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
        ) : loading || authLoading || !isCurrentFeed ? (
          <div className={styles.feedState}>加载中...</div>
        ) : items.length === 0 && !error ? (
          <div className={styles.feedState}>
            {priceType === "paid" ? "暂无付费文章" : priceType === "free" ? "暂无公开文章" : "暂无内容"}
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
                    <button
                      type="button"
                      className={styles.retryButton}
                      onClick={cursorExpired ? () => void loadPage(1) : handleLoadMore}
                    >
                      {cursorExpired ? "重新加载推荐" : "加载失败，点击重试"}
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
