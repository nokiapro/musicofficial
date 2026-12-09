import React, { useId } from 'react';

interface WavyProgressBarProps {
  trackRef: React.RefObject<HTMLDivElement | null>;
  progressPercent: number;
  isPlaying: boolean;
  isDragging?: boolean;
  valueNow: number;
  valueMax: number;
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  gradientColors?: [string, string, string];
  thumbClassName?: string;
  thumbAlwaysVisible?: boolean;
  variant?: 'compact' | 'relaxed';
}

// Compact wave (Mobile): 24px period, 80 periods = 1920px wide
const COMPACT_PERIOD = 24;
const COMPACT_COUNT = 80;
const COMPACT_WIDTH = COMPACT_PERIOD * COMPACT_COUNT;
const COMPACT_PATH = (() => {
  const parts: string[] = ['M 0 8'];
  for (let i = 0; i < COMPACT_COUNT; i++) {
    const x0 = i * COMPACT_PERIOD;
    parts.push(`Q ${x0 + 6} 2.5, ${x0 + 12} 8 T ${x0 + 24} 8`);
  }
  return parts.join(' ');
})();

// Relaxed wave (PC): wider 56px period & gentler amplitude so it looks spaced out and smooth
const RELAXED_PERIOD = 56;
const RELAXED_COUNT = 36;
const RELAXED_WIDTH = RELAXED_PERIOD * RELAXED_COUNT;
const RELAXED_PATH = (() => {
  const parts: string[] = ['M 0 8'];
  for (let i = 0; i < RELAXED_COUNT; i++) {
    const x0 = i * RELAXED_PERIOD;
    parts.push(`Q ${x0 + 14} 4.5, ${x0 + 28} 8 T ${x0 + 56} 8`);
  }
  return parts.join(' ');
})();

export const WavyProgressBar: React.FC<WavyProgressBarProps> = ({
  trackRef,
  progressPercent,
  isPlaying,
  isDragging = false,
  valueNow,
  valueMax,
  onPointerDown,
  gradientColors,
  thumbClassName = '',
  thumbAlwaysVisible = false,
  variant = 'compact',
}) => {
  const gradId = useId().replace(/:/g, '');
  const clampedPct = Math.min(100, Math.max(0, progressPercent));
  const isRelaxed = variant === 'relaxed';
  const waveWidth = isRelaxed ? RELAXED_WIDTH : COMPACT_WIDTH;
  const wavePath = isRelaxed ? RELAXED_PATH : COMPACT_PATH;

  return (
    <div
      ref={trackRef}
      onPointerDown={onPointerDown}
      role="slider"
      aria-valuemin={0}
      aria-valuemax={valueMax}
      aria-valuenow={valueNow}
      className="relative flex-1 py-2 cursor-pointer group flex items-center select-none touch-none"
    >
      <div className="w-full h-4 relative flex items-center overflow-visible">
        {/* Unplayed straight track from current progress to 100% */}
        <div
          className={`absolute top-1/2 -translate-y-1/2 h-1 rounded-full bg-white/18 ${
            isDragging ? '' : 'transition-[left] duration-100 ease-linear'
          }`}
          style={{
            left: `${clampedPct}%`,
            right: 0,
          }}
        />

        {/* Played wavy sine track from 0% to current progress */}
        <div
          className={`absolute left-0 top-1/2 -translate-y-1/2 h-4 overflow-hidden flex items-center pointer-events-none ${
            isDragging ? '' : 'transition-[width] duration-100 ease-linear'
          }`}
          style={{
            width: `${clampedPct}%`,
            filter: gradientColors
              ? 'drop-shadow(0 0 6px rgba(16, 185, 129, 0.55))'
              : 'drop-shadow(0 0 6px color-mix(in srgb, var(--color-accent, #9b4de0) 65%, transparent))',
          }}
        >
          <svg
            width={waveWidth}
            height={16}
            viewBox={`0 0 ${waveWidth} 16`}
            className={`shrink-0 block ${
              isRelaxed ? 'wavy-progress-svg-relaxed' : 'wavy-progress-svg'
            }`}
            style={{
              animationPlayState: isPlaying ? 'running' : 'paused',
            }}
          >
            <defs>
              <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
                {gradientColors ? (
                  <>
                    <stop offset="0%" stopColor={gradientColors[0]} />
                    <stop offset="50%" stopColor={gradientColors[1]} />
                    <stop offset="100%" stopColor={gradientColors[2]} />
                  </>
                ) : (
                  <>
                    <stop offset="0%" stopColor="var(--color-accent, #9b4de0)" />
                    <stop offset="50%" stopColor="color-mix(in srgb, var(--color-accent, #9b4de0) 70%, #ffffff 30%)" />
                    <stop offset="100%" stopColor="var(--color-accent, #9b4de0)" />
                  </>
                )}
              </linearGradient>
            </defs>
            <g
              style={{
                transformOrigin: '0px 8px',
                transform: isPlaying ? 'scaleY(1)' : 'scaleY(0.28)',
                transition: 'transform 0.25s ease',
              }}
            >
              <path
                d={wavePath}
                fill="none"
                stroke={`url(#${gradId})`}
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          </svg>
        </div>

        {/* Thumb handle */}
        <div
          className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full pointer-events-none transition-all duration-150 ${
            thumbAlwaysVisible
              ? 'w-3 h-3 bg-white ring-2 ring-[var(--color-accent)] shadow-[0_0_8px_var(--color-accent)]'
              : `w-3 h-3 bg-white shadow-md ${
                  isDragging ? 'opacity-100 scale-115' : 'opacity-0 group-hover:opacity-100'
                }`
          } ${isDragging ? 'scale-125' : ''} ${thumbClassName}`}
          style={{ left: `${clampedPct}%` }}
        />
      </div>
    </div>
  );
};
