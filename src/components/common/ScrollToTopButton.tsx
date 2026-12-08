import React, { useEffect, useState, useCallback, useRef } from 'react';
import { ArrowUp } from 'lucide-react';

interface ScrollToTopButtonProps {
  scrollContainerRef: React.RefObject<HTMLElement | null>;
  resetKey?: string | null;
  threshold?: number;
  autoHideMs?: number;
  className?: string;
  style?: React.CSSProperties;
  compact?: boolean;
}

export const ScrollToTopButton: React.FC<ScrollToTopButtonProps> = ({
  scrollContainerRef,
  resetKey,
  threshold = 140,
  autoHideMs = 5000,
  className = '',
  style,
  compact = false,
}) => {
  const [visible, setVisible] = useState(false);
  const hideTimerRef = useRef<number | null>(null);
  const isInteractingRef = useRef(false);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(() => {
    clearHideTimer();
    if (isInteractingRef.current) return;
    hideTimerRef.current = window.setTimeout(() => {
      setVisible(false);
      hideTimerRef.current = null;
    }, autoHideMs);
  }, [autoHideMs, clearHideTimer]);

  const canShowAtCurrentScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return false;
    const { scrollTop, scrollHeight, clientHeight } = el;
    const isScrollable = scrollHeight > clientHeight + 60;
    if (!isScrollable) return false;

    const distanceFromBottom = scrollHeight - clientHeight - scrollTop;
    const isNearBottom = scrollTop > 40 && distanceFromBottom <= 120;
    return scrollTop >= threshold || isNearBottom;
  }, [scrollContainerRef, threshold]);

  const revealOnUserMove = useCallback(() => {
    if (!canShowAtCurrentScroll()) {
      clearHideTimer();
      setVisible(false);
      return;
    }
    setVisible(true);
    scheduleHide();
  }, [canShowAtCurrentScroll, clearHideTimer, scheduleHide]);

  // Reset visibility when tab/view changes
  useEffect(() => {
    clearHideTimer();
    setVisible(false);
  }, [resetKey, clearHideTimer]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const handleScroll = () => {
      revealOnUserMove();
    };

    const handleWheelOrTouchMove = () => {
      if (canShowAtCurrentScroll()) {
        revealOnUserMove();
      }
    };

    const handleResizeOrMutate = () => {
      if (!canShowAtCurrentScroll()) {
        clearHideTimer();
        setVisible(false);
      }
    };

    el.addEventListener('scroll', handleScroll, { passive: true });
    el.addEventListener('wheel', handleWheelOrTouchMove, { passive: true });
    el.addEventListener('touchmove', handleWheelOrTouchMove, { passive: true });

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleResizeOrMutate) : null;
    if (resizeObserver) {
      resizeObserver.observe(el);
      if (el.firstElementChild) {
        resizeObserver.observe(el.firstElementChild);
      }
    }

    return () => {
      clearHideTimer();
      el.removeEventListener('scroll', handleScroll);
      el.removeEventListener('wheel', handleWheelOrTouchMove);
      el.removeEventListener('touchmove', handleWheelOrTouchMove);
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
    };
  }, [scrollContainerRef, revealOnUserMove, canShowAtCurrentScroll, clearHideTimer, resetKey]);

  const handleScrollToTop = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    clearHideTimer();
    setVisible(false);
    el.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <button
      type="button"
      onClick={handleScrollToTop}
      onMouseEnter={() => {
        isInteractingRef.current = true;
        clearHideTimer();
      }}
      onMouseLeave={() => {
        isInteractingRef.current = false;
        if (visible) scheduleHide();
      }}
      onTouchStart={() => {
        isInteractingRef.current = true;
        clearHideTimer();
      }}
      onTouchEnd={() => {
        isInteractingRef.current = false;
        if (visible) scheduleHide();
      }}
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
