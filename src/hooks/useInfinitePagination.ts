import { useState, useEffect, useRef, useCallback, useMemo } from 'react';

function findScrollParent(el: HTMLElement | null): HTMLElement | null {
  let curr = el?.parentElement || null;
  while (curr) {
    const style = window.getComputedStyle(curr);
    const overflowY = style.overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') {
      return curr;
    }
    curr = curr.parentElement;
  }
  return null;
}

export interface UseInfinitePaginationOptions {
  pageSize?: number;
  resetKey?: string | number | null;
}

export function useInfinitePagination<T>(
  items: T[],
  options: UseInfinitePaginationOptions = {}
) {
  const { pageSize = 10, resetKey } = options;
  const [loadedPages, setLoadedPages] = useState<number>(1);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const lastLoadTimeRef = useRef<number>(0);

  // Reset back to page 1 (10 items) whenever filter/tab/list identity changes
  useEffect(() => {
    setLoadedPages(1);
  }, [resetKey]);

  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const clampedPages = Math.min(loadedPages, totalPages);
  const visibleCount = Math.min(totalItems, clampedPages * pageSize);
  const hasMore = visibleCount < totalItems;
  const remainingCount = Math.max(0, totalItems - visibleCount);
  const nextBatchSize = Math.min(pageSize, remainingCount);

  const visibleItems = useMemo(
    () => items.slice(0, visibleCount),
    [items, visibleCount]
  );

  const loadMore = useCallback(() => {
    const now = Date.now();
    if (now - lastLoadTimeRef.current < 150) return;
    lastLoadTimeRef.current = now;
    setLoadedPages((prev) => {
      const next = prev + 1;
      return next <= totalPages ? next : totalPages;
    });
  }, [totalPages]);

  const ensurePage = useCallback(
    (targetPage: number) => {
      if (targetPage <= 1) return;
      setLoadedPages((prev) => Math.max(prev, Math.min(totalPages, targetPage)));
    },
    [totalPages]
  );

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;

    const scrollRoot = findScrollParent(el);

    const isRootScrolled = () => {
      if (scrollRoot) return scrollRoot.scrollTop > 4;
      return window.scrollY > 4;
    };

    const handleScroll = () => {
      if (!isRootScrolled()) return;
      if (scrollRoot) {
        const distanceToBottom =
          scrollRoot.scrollHeight - (scrollRoot.scrollTop + scrollRoot.clientHeight);
        if (distanceToBottom <= 180) {
          loadMore();
        }
      } else {
        const rect = el.getBoundingClientRect();
        if (rect.top <= window.innerHeight + 180) {
          loadMore();
        }
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && isRootScrolled()) {
            loadMore();
            break;
          }
        }
      },
      {
        root: scrollRoot,
        rootMargin: '160px 0px',
        threshold: 0.01,
      }
    );

    observer.observe(el);
    const target: HTMLElement | Window = scrollRoot || window;
    target.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      observer.disconnect();
      target.removeEventListener('scroll', handleScroll);
    };
  }, [hasMore, loadMore, visibleCount, resetKey]);

  return {
    visibleItems,
    visibleCount,
    totalItems,
    loadedPages: clampedPages,
    totalPages,
    hasMore,
    remainingCount,
    nextBatchSize,
    loadMore,
    ensurePage,
    sentinelRef,
    pageSize,
  };
}
