import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/services/apiClient";
import { knowpostService } from "@/services/knowpostService";
import type { FeedItem } from "@/types/knowpost";

const RELATED_PAGE_SIZE = 10;

export type UseRelatedFeedResult = {
  items: FeedItem[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  error: string | null;
  loadMore: () => void;
  reload: () => void;
};

/**
 * 详情页相关推荐游标分页 Hook：
 * - 切换 postId 时立即重置并取消前一篇在途请求；
 * - 支持无感滚动续拉，410 快照过期自动重置游标重载首屏。
 */
export function useRelatedFeed(postId: string | undefined, enabled = true): UseRelatedFeedResult {
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cursorRef = useRef<string | undefined>(undefined);
  const hasMoreRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const requestRef = useRef<AbortController | null>(null);
  const expiredRetriedRef = useRef(false);

  const fetchBatch = useCallback(
    async (append: boolean) => {
      if (!postId || !enabled) return;

      if (append) {
        if (loadingMoreRef.current || !hasMoreRef.current) return;
        loadingMoreRef.current = true;
        setLoadingMore(true);
      } else {
        setItems([]);
        cursorRef.current = undefined;
        hasMoreRef.current = false;
        setHasMore(false);
        loadingMoreRef.current = false;
        setLoadingMore(false);
        setLoading(true);
      }

      setError(null);
      requestRef.current?.abort();
      const controller = new AbortController();
      requestRef.current = controller;

      try {
        const resp = await knowpostService.relatedFeed(
          postId,
          RELATED_PAGE_SIZE,
          append ? cursorRef.current : undefined,
          controller.signal
        );
        if (controller.signal.aborted) return;

        expiredRetriedRef.current = false;
        const incoming = (resp.items ?? []).filter(item => String(item.id) !== String(postId));
        cursorRef.current = resp.nextCursor ?? undefined;
        const nextHasMore = Boolean(cursorRef.current);

        setItems(prev => {
          if (!append) return incoming;
          const seen = new Set(prev.map(entry => String(entry.id)));
          const uniqueIncoming = incoming.filter(entry => {
            const key = String(entry.id);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
          return [...prev, ...uniqueIncoming];
        });

        hasMoreRef.current = nextHasMore;
        setHasMore(nextHasMore);
      } catch (err) {
        if (controller.signal.aborted) return;

        // 410：15 分钟快照游标失效，自动清空游标静默重载首屏一次
        if (append && err instanceof ApiError && err.status === 410 && !expiredRetriedRef.current) {
          expiredRetriedRef.current = true;
          cursorRef.current = undefined;
          loadingMoreRef.current = false;
          setLoadingMore(false);
          void fetchBatch(false);
          return;
        }

        const message = err instanceof Error ? err.message : "相关推荐加载失败";
        setError(message);
      } finally {
        if (!controller.signal.aborted) {
          if (append) {
            loadingMoreRef.current = false;
            setLoadingMore(false);
          } else {
            setLoading(false);
          }
        }
      }
    },
    [postId, enabled]
  );

  useEffect(() => {
    expiredRetriedRef.current = false;
    if (!postId || !enabled) {
      requestRef.current?.abort();
      setItems([]);
      setLoading(false);
      setLoadingMore(false);
      setHasMore(false);
      setError(null);
      cursorRef.current = undefined;
      hasMoreRef.current = false;
      loadingMoreRef.current = false;
      return;
    }

    void fetchBatch(false);
    return () => {
      requestRef.current?.abort();
    };
  }, [postId, enabled, fetchBatch]);

  const loadMore = useCallback(() => {
    void fetchBatch(true);
  }, [fetchBatch]);

  const reload = useCallback(() => {
    expiredRetriedRef.current = false;
    if (items.length > 0 && hasMoreRef.current) {
      void fetchBatch(true);
    } else {
      void fetchBatch(false);
    }
  }, [fetchBatch, items.length]);

  return {
    items,
    loading,
    loadingMore,
    hasMore,
    error,
    loadMore,
    reload
  };
}

export default useRelatedFeed;
