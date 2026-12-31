import { useEffect, useRef } from "react";
import type { RefObject } from "react";

export type UseInfiniteScrollOptions = {
  hasMore: boolean;
  loading: boolean;
  error?: string | null;
  itemCount: number;
  onLoadMore: () => void | Promise<void>;
  rootMargin?: string;
  /** 可选：绑定到独立滚动容器（如桌面端右侧推荐栏）；不传则监听整页滚动。 */
  rootRef?: RefObject<HTMLElement | null>;
};

/**
 * 无感无限滚动 Hook：
 * 1. 通过 IntersectionObserver 在距离底部一定距离时提前自动加载下一页；
 * 2. 已到达底部时，用户再次向下滚动或上拉手势也会立即触发加载（含异常后下滑重试）。
 */
export const useInfiniteScroll = ({
  hasMore,
  loading,
  error,
  itemCount,
  onLoadMore,
  rootMargin = "0px 0px 320px 0px",
  rootRef
}: UseInfiniteScrollOptions) => {
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const onLoadMoreRef = useRef(onLoadMore);
  onLoadMoreRef.current = onLoadMore;

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || loading || !hasMore || error || typeof IntersectionObserver === "undefined") {
      return;
    }

    const rootEl = rootRef?.current ?? null;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void onLoadMoreRef.current();
        }
      },
      {
        root: rootEl,
        rootMargin,
        threshold: 0
      }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loading, error, itemCount, rootMargin, rootRef]);

  useEffect(() => {
    if (loading || !hasMore) return;

    const rootEl = rootRef?.current ?? null;
    let touchStartY: number | null = null;

    const isNearBottom = () => {
      if (rootEl) {
        return rootEl.scrollHeight - rootEl.scrollTop - rootEl.clientHeight <= 160;
      }
      const el = sentinelRef.current;
      if (!el) return false;
      return el.getBoundingClientRect().top <= window.innerHeight + 120;
    };

    const onWheel = (e: Event) => {
      const wheelEvent = e as WheelEvent;
      if (wheelEvent.deltaY > 0 && isNearBottom()) {
        void onLoadMoreRef.current();
      }
    };

    const onTouchStart = (e: Event) => {
      const touchEvent = e as TouchEvent;
      touchStartY = touchEvent.touches[0]?.clientY ?? null;
    };

    const onTouchEnd = (e: Event) => {
      if (touchStartY === null) return;
      const touchEvent = e as TouchEvent;
      const endY = touchEvent.changedTouches[0]?.clientY ?? touchStartY;
      // 手指向上滑动（下拉加载更多手势）
      if (touchStartY - endY > 24 && isNearBottom()) {
        void onLoadMoreRef.current();
      }
      touchStartY = null;
    };

    const target: EventTarget = rootEl ?? window;
    target.addEventListener("wheel", onWheel, { passive: true });
    target.addEventListener("touchstart", onTouchStart, { passive: true });
    target.addEventListener("touchend", onTouchEnd, { passive: true });

    return () => {
      target.removeEventListener("wheel", onWheel);
      target.removeEventListener("touchstart", onTouchStart);
      target.removeEventListener("touchend", onTouchEnd);
    };
  }, [hasMore, loading, rootRef]);

  return sentinelRef;
};

export default useInfiniteScroll;
