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

// Smooth Android Material 3 wavy period (36px period, 70 periods = 2520px wide)
const WAVE_PERIOD = 36;
const WAVE_COUNT = 70;
const WAVE_WIDTH = WAVE_PERIOD * WAVE_COUNT;
const WAVE_PATH = (() => {
  const parts: string[] = ['M 0 8'];
  for (let i = 0; i < WAVE_COUNT; i++) {
    const x0 = i * WAVE_PERIOD;
    parts.push(`Q ${x0 + 9} 2.6, ${x0 + 18} 8 T ${x0 + 36} 8`);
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
}) => {
  const gradId = useId().replace(/:/g, '');
  const clampedPct = Math.min(100, Math.max(0, progressPercent));
  const thumbColor = gradientColors
    ? gradientColors[2]
    : 'color-mix(in srgb, var(--color-accent, #9b4de0) 68%, #ffffff 32%)';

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
        {/* Unplayed straight pill track starting cleanly after a small gap past the thumb */}
        {clampedPct < 96.5 && (
          <div
            className={`absolute top-1/2 -translate-y-1/2 h-1 rounded-full bg-white/22 flex items-center justify-end pr-0.5 pointer-events-none ${
              isDragging ? '' : 'transition-[left] duration-100 ease-linear'
            }`}
            style={{
              left: `calc(${clampedPct}% + 11px)`,
              right: 0,
            }}
          >
            {/* Subtle end-cap dot matching Android Media3 wavy bar */}
            <span
              className="w-1 h-1 rounded-full shrink-0"
              style={{ backgroundColor: thumbColor }}
            />
          </div>
        )}

        {/* Played wavy sine track from 0% up to the thumb */}
        <div
          className={`absolute left-0 top-1/2 -translate-y-1/2 h-4 overflow-hidden flex items-center pointer-events-none ${
            isDragging ? '' : 'transition-[width] duration-100 ease-linear'
          }`}
          style={{
            width: `${clampedPct}%`,
          }}
        >
          <svg
            width={WAVE_WIDTH}
            height={16}
            viewBox={`0 0 ${WAVE_WIDTH} 16`}
            className="shrink-0 block wavy-progress-svg"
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
                    <stop
                      offset="0%"
                      stopColor="color-mix(in srgb, var(--color-accent, #9b4de0) 68%, #ffffff 32%)"
                    />
                    <stop
                      offset="50%"
                      stopColor="color-mix(in srgb, var(--color-accent, #9b4de0) 62%, #ffffff 38%)"
                    />
                    <stop
                      offset="100%"
                      stopColor="color-mix(in srgb, var(--color-accent, #9b4de0) 68%, #ffffff 32%)"
                    />
                  </>
                )}
              </linearGradient>
            </defs>
            <g
              style={{
                transformOrigin: '0px 8px',
                transform: isPlaying ? 'scaleY(1)' : 'scaleY(0.001)',
                transition: 'transform 0.28s ease',
              }}
            >
              <path
                d={WAVE_PATH}
                fill="none"
                stroke={`url(#${gradId})`}
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </g>
          </svg>
        </div>

        {/* Always-visible solid circular thumb matching the wave color */}
        <div
          className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full pointer-events-none transition-transform duration-150 shadow-sm group-hover:scale-110 ${
            isDragging ? 'scale-125' : ''
          } ${thumbClassName}`}
          style={{
            left: `${clampedPct}%`,
            backgroundColor: thumbColor,
          }}
        />
      </div>
    </div>
  );
};
