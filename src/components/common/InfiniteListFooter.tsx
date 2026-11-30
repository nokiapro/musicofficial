import React from 'react';
import { ChevronDown } from 'lucide-react';

interface InfiniteListFooterProps {
  sentinelRef: React.RefObject<HTMLDivElement | null>;
  visibleCount: number;
  totalItems: number;
  loadedPages: number;
  totalPages: number;
  hasMore: boolean;
  nextBatchSize: number;
  onLoadMore: () => void;
  itemLabel?: string;
  compact?: boolean;
}

export const InfiniteListFooter: React.FC<InfiniteListFooterProps> = ({
  sentinelRef,
  visibleCount,
  totalItems,
  loadedPages,
  totalPages,
  hasMore,
  nextBatchSize,
  onLoadMore,
  itemLabel = 'bài hát',
  compact = false,
}) => {
  if (totalItems === 0) return null;

  return (
    <div
      ref={sentinelRef}
      className={`flex flex-col sm:flex-row items-center justify-between gap-2.5 ${
        compact ? 'px-3 py-2.5' : 'px-5 py-3.5'
      } border-t border-white/[0.08] bg-white/[0.02] text-xs`}
    >
      <p className="text-[11px] sm:text-xs text-white/55 tabular-nums">
        Đang hiển thị <span className="text-white/90 font-bold">{visibleCount}</span> /{' '}
        <span className="text-white/90 font-bold">{totalItems}</span> {itemLabel}
        {totalPages > 1 ? ` · Trang ${loadedPages}/${totalPages}` : ''}
      </p>

      {hasMore ? (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onLoadMore}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.12] text-white/90 hover:text-white text-[11px] sm:text-xs font-bold transition-all active:scale-95 cursor-pointer"
        >
          <span>Kéo xuống hoặc bấm để xem thêm {nextBatchSize} {itemLabel}</span>
          <ChevronDown className="w-3.5 h-3.5 text-[var(--color-accent)]" />
        </button>
      ) : (
        totalItems > 10 && (
          <span className="text-[11px] text-white/40 font-medium">
            Đã hiển thị toàn bộ danh sách ({totalItems} {itemLabel})
          </span>
        )
      )}
    </div>
  );
};
