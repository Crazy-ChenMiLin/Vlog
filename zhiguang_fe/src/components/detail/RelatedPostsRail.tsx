import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import useInfiniteScroll from "@/hooks/useInfiniteScroll";
import useRelatedFeed from "@/hooks/useRelatedFeed";
import type { FeedItem } from "@/types/knowpost";
import styles from "./RelatedPostsRail.module.css";

const DESKTOP_INDEPENDENT_QUERY = "(min-width: 1180px)";

export type RelatedPostsRailProps = {
  postId: string | undefined;
  currentTags?: string[];
  enabled?: boolean;
};

const useIsDesktopIndependent = () => {
  const [matches, setMatches] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(DESKTOP_INDEPENDENT_QUERY).matches
      : true
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(DESKTOP_INDEPENDENT_QUERY);
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
    setMatches(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return matches;
};

const formatLikes = (count?: number) => {
  if (typeof count !== "number" || !Number.isFinite(count) || count < 0) return "0";
  if (count >= 10000) return `${(count / 10000).toFixed(1)}w`;
  return String(count);
};

const RelatedCard = ({
  item,
  normalizedCurrentTags
}: {
  item: FeedItem;
  normalizedCurrentTags: Set<string>;
}) => {
  const [coverBroken, setCoverBroken] = useState(false);
  const showCover = Boolean(item.coverImage) && !coverBroken;
  const visibleTags = (item.tags ?? []).slice(0, 2);

  return (
    <Link to={`/post/${item.id}`} className={styles.card}>
      <div className={`${styles.thumb} ${showCover ? "" : styles.thumbFallback}`}>
        {item.isPaid ? <span className={styles.paidBadge}>付费</span> : null}
        {showCover ? (
          <img
            src={item.coverImage}
            alt={item.title}
            className={styles.thumbImage}
            loading="lazy"
            onError={() => setCoverBroken(true)}
          />
        ) : (
          <span className={styles.thumbText} aria-hidden="true">
            {item.title}
          </span>
        )}
      </div>

      <div className={styles.info}>
        <div className={styles.cardTitle} title={item.title}>
          {item.title}
        </div>

        {visibleTags.length > 0 ? (
          <div className={styles.tags}>
            {visibleTags.map(tag => {
              const hit = normalizedCurrentTags.has(tag.trim().toLowerCase());
              return (
                <span key={tag} className={`${styles.tag} ${hit ? styles.tagHit : ""}`}>
                  #{tag}
                </span>
              );
            })}
          </div>
        ) : null}

        <div className={styles.meta}>
          <span className={styles.author}>{item.authorNickname || "知光作者"}</span>
          <span className={styles.likes} aria-label={`点赞 ${item.likeCount ?? 0}`}>
            ♥ {formatLikes(item.likeCount)}
          </span>
        </div>
      </div>
    </Link>
  );
};

const RelatedPostsRail = ({ postId, currentTags, enabled = true }: RelatedPostsRailProps) => {
  const isDesktopIndependent = useIsDesktopIndependent();
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const { items, loading, loadingMore, hasMore, error, loadMore, reload } = useRelatedFeed(
    postId,
    enabled
  );

  // 切换文章时重置右侧推荐区滚动位置到顶部
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [postId]);

  const sentinelRef = useInfiniteScroll({
    hasMore,
    loading: loading || loadingMore,
    error,
    itemCount: items.length,
    onLoadMore: loadMore,
    rootMargin: isDesktopIndependent ? "0px 0px 180px 0px" : "0px 0px 320px 0px",
    rootRef: isDesktopIndependent ? scrollRef : undefined
  });

  const normalizedCurrentTags = useMemo(
    () => new Set((currentTags ?? []).map(tag => tag.trim().toLowerCase()).filter(Boolean)),
    [currentTags]
  );

  return (
    <aside className={styles.railCard} aria-label="相关推荐">
      <div className={styles.railHeader}>
        <h2 className={styles.railTitle}>相关推荐</h2>
      </div>

      <div ref={scrollRef} className={styles.railScroll}>
        {loading && items.length === 0 ? (
          <div className={styles.list} aria-busy="true" aria-label="正在加载相关推荐">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className={styles.skeletonCard}>
                <div className={styles.skeletonThumb} />
                <div className={styles.skeletonBody}>
                  <div className={styles.skeletonLine} />
                  <div className={styles.skeletonLineShort} />
                  <div className={styles.skeletonMeta} />
                </div>
              </div>
            ))}
          </div>
        ) : error && items.length === 0 ? (
          <div className={styles.stateBox} role="alert">
            <span>{error || "相关推荐加载失败"}</span>
            <button type="button" className={styles.retryButton} onClick={reload}>
              加载失败，点击重试
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className={styles.stateBox}>暂无相关推荐</div>
        ) : (
          <div className={styles.list}>
            {items.map(item => (
              <RelatedCard
                key={item.id}
                item={item}
                normalizedCurrentTags={normalizedCurrentTags}
              />
            ))}
          </div>
        )}

        <div ref={sentinelRef} className={styles.sentinel}>
          {items.length > 0 ? (
            loadingMore ? (
              <div className={styles.loadingMore}>
                <span className={styles.spinner} aria-hidden="true" />
                <span>正在加载更多...</span>
              </div>
            ) : error && hasMore ? (
              <button type="button" className={styles.retryButton} onClick={reload}>
                加载失败，点击重试
              </button>
            ) : !hasMore ? (
              <span className={styles.endText}>已经到底了</span>
            ) : null
          ) : null}
        </div>
      </div>
    </aside>
  );
};

export default RelatedPostsRail;
