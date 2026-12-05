import React, { useEffect, useState, useCallback } from 'react';
import { ArrowUp } from 'lucide-react';

interface ScrollToTopButtonProps {
  scrollContainerRef: React.RefObject<HTMLElement | null>;
  resetKey?: string | null;
  threshold?: number;
  className?: string;
  style?: React.CSSProperties;
  compact?: boolean;
}

export const ScrollToTopButton: React.FC<ScrollToTopButtonProps> = ({
  scrollContainerRef,
  resetKey,
  threshold = 140,
  className = '',
  style,
  compact = false,
}) => {
  const [visible, setVisible] = useState(false);

  const checkScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) {
      setVisible(false);
      return;
    }

    const { scrollTop, scrollHeight, clientHeight } = el;
    const isScrollable = scrollHeight > clientHeight + 60;
    if (!isScrollable) {
      setVisible(false);
      return;
    }

    const distanceFromBottom = scrollHeight - clientHeight - scrollTop;
    const isNearBottom = scrollTop > 40 && distanceFromBottom <= 120;
    setVisible(scrollTop >= threshold || isNearBottom);
  }, [scrollContainerRef, threshold]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    checkScroll();
    const raf = window.requestAnimationFrame(checkScroll);
    const handleScroll = () => checkScroll();

    el.addEventListener('scroll', handleScroll, { passive: true });
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(checkScroll) : null;
    if (resizeObserver) {
      resizeObserver.observe(el);
      if (el.firstElementChild) {
        resizeObserver.observe(el.firstElementChild);
      }
    }

    return () => {
      window.cancelAnimationFrame(raf);
      el.removeEventListener('scroll', handleScroll);
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
    };
  }, [scrollContainerRef, checkScroll, resetKey]);

  const handleScrollToTop = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <button
      type="button"
      onClick={handleScrollToTop}
      aria-label="Lên đầu trang"
      title="Lên đầu trang"
      style={style}
      className={`accent-glow-btn z-30 flex items-center justify-center rounded-full border border-white/25 text-white shadow-xl backdrop-blur-md transition-all duration-200 cursor-pointer active:scale-95 ${
        compact ? 'h-10 w-10' : 'h-10 px-3.5 gap-1.5 text-xs font-bold'
      } ${
        visible
          ? 'opacity-100 translate-y-0 pointer-events-auto'
          : 'opacity-0 translate-y-3 pointer-events-none'
      } ${className}`}
    >
      <ArrowUp className="h-4 w-4 shrink-0" />
      {!compact && <span className="hidden sm:inline">Lên đầu</span>}
    </button>
  );
};
