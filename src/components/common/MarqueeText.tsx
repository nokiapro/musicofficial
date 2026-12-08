import React, { useEffect, useRef, useState, useCallback } from 'react';

interface MarqueeTextProps {
  text: string;
  className?: string;
  style?: React.CSSProperties;
  align?: 'left' | 'center';
  gapPx?: number;
  speedPxPerSec?: number;
}

export const MarqueeText: React.FC<MarqueeTextProps> = ({
  text,
  className = '',
  style,
  align = 'left',
  gapPx = 44,
  speedPxPerSec = 36,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<HTMLSpanElement | null>(null);
  const [overflowDistance, setOverflowDistance] = useState(0);

  const checkOverflow = useCallback(() => {
    const container = containerRef.current;
    const measure = measureRef.current;
    if (!container || !measure) {
      setOverflowDistance(0);
      return;
    }
    const containerW = container.clientWidth;
    const textW = measure.scrollWidth;
    if (textW > containerW + 2) {
      setOverflowDistance(textW + gapPx);
    } else {
      setOverflowDistance(0);
    }
  }, [gapPx]);

  useEffect(() => {
    checkOverflow();
    const raf = window.requestAnimationFrame(checkOverflow);

    const container = containerRef.current;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(checkOverflow) : null;
    if (ro && container) {
      ro.observe(container);
    }
    window.addEventListener('resize', checkOverflow);

    return () => {
      window.cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', checkOverflow);
    };
  }, [text, checkOverflow]);

  const isOverflowing = overflowDistance > 0;
  const durationSecs = isOverflowing
    ? Math.max(5.5, Number((overflowDistance / speedPxPerSec + 1.4).toFixed(2)))
    : 0;

  return (
    <div
      ref={containerRef}
      className={`relative w-full overflow-hidden whitespace-nowrap ${
        !isOverflowing && align === 'center' ? 'text-center' : 'text-left'
      }`}
      style={
        isOverflowing
          ? {
              maskImage: 'linear-gradient(to right, transparent 0%, black 5%, black 95%, transparent 100%)',
              WebkitMaskImage: 'linear-gradient(to right, transparent 0%, black 5%, black 95%, transparent 100%)',
            }
          : undefined
      }
      title={text}
    >
      {/* Hidden measurement span for accurate single-line text width */}
      <span
        ref={measureRef}
        aria-hidden="true"
        className={`pointer-events-none invisible absolute left-0 top-0 whitespace-nowrap ${className}`}
      >
        {text}
      </span>

      {isOverflowing ? (
        <div
          key={text}
          className="inline-flex items-center whitespace-nowrap will-change-transform marquee-loop-track"
          style={{
            ['--marquee-distance' as string]: `-${overflowDistance}px`,
            ['--marquee-duration' as string]: `${durationSecs}s`,
          }}
        >
          <span className={className} style={{ ...style, paddingRight: `${gapPx}px` }}>
            {text}
          </span>
          <span aria-hidden="true" className={className} style={{ ...style, paddingRight: `${gapPx}px` }}>
            {text}
          </span>
        </div>
      ) : (
        <span className={`inline-block max-w-full truncate ${className}`} style={style}>
          {text}
        </span>
      )}
    </div>
  );
};
