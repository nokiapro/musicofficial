import React, { useId } from 'react';
import { useMusic } from '../../context/MusicContext';

interface PlayerIceOverlayProps {
  variant: 'pc' | 'mobile';
}

interface CrackSegment {
  d: string;
  width?: number;
  opacity?: number;
}

const LEFT_CRACK_LINES: CrackSegment[] = [
  // Primary deep fracture radiating inward from top-left frozen corner
  { d: 'M 0 16 L 26 21 L 52 13 L 84 26 L 118 21 L 154 34 L 188 30 L 216 40', width: 1.4, opacity: 0.96 },
  // Secondary fracture slicing down toward bottom-left
  { d: 'M 26 21 L 37 45 L 24 69 L 44 92', width: 1.2, opacity: 0.92 },
  // Upper rim shatter running into top snow crust
  { d: 'M 52 13 L 67 3 L 91 9 L 125 2 L 148 9', width: 1.05, opacity: 0.88 },
  // Forked crystalline veins
  { d: 'M 84 26 L 98 46 L 88 66 L 109 80', width: 0.9, opacity: 0.82 },
  { d: 'M 37 45 L 62 52 L 80 43 L 98 46', width: 0.72, opacity: 0.74 },
  { d: 'M 118 21 L 136 10 L 164 15 L 184 8', width: 0.68, opacity: 0.7 },
  { d: 'M 98 46 L 122 57 L 141 50', width: 0.58, opacity: 0.62 },
  { d: 'M 24 69 L 6 78', width: 0.7, opacity: 0.72 },
  { d: 'M 154 34 L 170 49 L 196 47', width: 0.52, opacity: 0.55 },
  { d: 'M 188 30 L 206 18 L 234 21', width: 0.48, opacity: 0.5 },
  { d: 'M 44 92 L 66 84 L 84 95', width: 0.55, opacity: 0.58 },
];

const RIGHT_CRACK_LINES: CrackSegment[] = [
  // Primary fracture radiating from top-right frozen crust
  { d: 'M 310 15 L 280 22 L 250 13 L 218 27 L 184 21 L 148 34 L 116 29 L 90 39', width: 1.4, opacity: 0.96 },
  // Vertical jagged fracture down right edge
  { d: 'M 280 22 L 269 47 L 283 70 L 263 93', width: 1.2, opacity: 0.92 },
  // Top lip shatter
  { d: 'M 250 13 L 233 3 L 206 10 L 178 2 L 154 9', width: 1.0, opacity: 0.88 },
  // Branching veins
  { d: 'M 218 27 L 202 47 L 213 67 L 192 81', width: 0.88, opacity: 0.82 },
  { d: 'M 269 47 L 243 53 L 226 44 L 202 47', width: 0.72, opacity: 0.74 },
  { d: 'M 184 21 L 165 11 L 136 16 L 114 9', width: 0.65, opacity: 0.68 },
  { d: 'M 283 70 L 304 79', width: 0.7, opacity: 0.7 },
  { d: 'M 148 34 L 131 48 L 106 45', width: 0.52, opacity: 0.55 },
  { d: 'M 263 93 L 241 85 L 222 95', width: 0.55, opacity: 0.58 },
];

const TOP_CENTER_CRACK_LINES: CrackSegment[] = [
  { d: 'M 20 0 L 33 11 L 52 8 L 71 21 L 96 14 L 114 19', width: 1.1, opacity: 0.9 },
  { d: 'M 52 8 L 61 23 L 47 32', width: 0.7, opacity: 0.72 },
  { d: 'M 220 0 L 204 13 L 182 9 L 158 22 L 138 15 L 122 20', width: 1.05, opacity: 0.88 },
  { d: 'M 182 9 L 173 25 L 188 33', width: 0.65, opacity: 0.7 },
];

const MOBILE_LEFT_CRACKS: CrackSegment[] = [
  { d: 'M 0 11 L 20 15 L 40 9 L 64 21 L 91 16 L 116 25', width: 1.3, opacity: 0.96 },
  { d: 'M 20 15 L 28 34 L 16 50 L 31 64', width: 1.05, opacity: 0.9 },
  { d: 'M 40 9 L 54 2 L 78 7', width: 0.88, opacity: 0.82 },
  { d: 'M 64 21 L 74 37 L 62 49', width: 0.72, opacity: 0.74 },
  { d: 'M 28 34 L 47 40 L 60 33', width: 0.58, opacity: 0.64 },
  { d: 'M 16 50 L 4 56', width: 0.6, opacity: 0.65 },
];

const MOBILE_RIGHT_CRACKS: CrackSegment[] = [
  { d: 'M 180 10 L 158 16 L 136 9 L 111 21 L 84 16 L 62 24', width: 1.3, opacity: 0.96 },
  { d: 'M 158 16 L 148 34 L 161 50 L 144 64', width: 1.05, opacity: 0.9 },
  { d: 'M 136 9 L 121 2 L 99 8', width: 0.88, opacity: 0.82 },
  { d: 'M 111 21 L 101 38 L 113 49', width: 0.72, opacity: 0.74 },
  { d: 'M 148 34 L 128 40 L 116 34', width: 0.58, opacity: 0.64 },
  { d: 'M 161 50 L 176 56', width: 0.6, opacity: 0.65 },
];

const renderCrackCluster = (segments: CrackSegment[], prefix: string) => (
  <>
    {/* Layer 1: Deep dark icy crevice shadow giving recessed 3D depth */}
    <g transform="translate(0.9, 1.1)" fill="none" strokeLinecap="round" strokeLinejoin="miter">
      {segments.map((seg, i) => (
        <path
          key={`${prefix}-shadow-${i}`}
          d={seg.d}
          stroke="rgba(3, 18, 36, 0.82)"
          strokeWidth={(seg.width || 1) + 0.65}
          strokeOpacity={(seg.opacity || 0.85) * 0.9}
        />
      ))}
    </g>
    {/* Layer 2: Cool glacial cyan-blue inner light refraction */}
    <g transform="translate(0.35, 0.45)" fill="none" strokeLinecap="round" strokeLinejoin="miter">
      {segments.map((seg, i) => (
        <path
          key={`${prefix}-cyan-${i}`}
          d={seg.d}
          stroke="rgba(125, 211, 252, 0.76)"
          strokeWidth={(seg.width || 1) + 0.15}
          strokeOpacity={seg.opacity || 0.85}
        />
      ))}
    </g>
    {/* Layer 3: Razor-sharp bright specular fracture highlight */}
    <g fill="none" strokeLinecap="round" strokeLinejoin="miter">
      {segments.map((seg, i) => (
        <path
          key={`${prefix}-spec-${i}`}
          d={seg.d}
          stroke="rgba(250, 253, 255, 0.97)"
          strokeWidth={Math.max(0.42, (seg.width || 1) * 0.7)}
          strokeOpacity={seg.opacity || 0.85}
        />
      ))}
    </g>
  </>
);

export const PlayerIceOverlay: React.FC<PlayerIceOverlayProps> = ({ variant }) => {
  const { isSnowEnabled } = useMusic();
  const uid = useId().replace(/:/g, '');

  if (!isSnowEnabled) return null;

  const isPc = variant === 'pc';
  const frostFilterId = `frost-grain-${variant}-${uid}`;

  return (
    <>
      {/* BASE FROZEN CRUST & REALISTIC CRACKED ICE LAYER (behind interactive controls & text) */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none select-none overflow-hidden z-[1]"
      >
        {/* Frosted glass & clinging cold mist along outer perimeter */}
        <div
          className="absolute inset-0"
          style={{
            background: isPc
              ? `
                radial-gradient(ellipse 36% 100% at 0% 0%, rgba(224, 242, 254, 0.25), rgba(125, 211, 252, 0.09) 55%, transparent 80%),
                radial-gradient(ellipse 36% 100% at 100% 0%, rgba(224, 242, 254, 0.25), rgba(125, 211, 252, 0.09) 55%, transparent 80%),
                radial-gradient(ellipse 28% 72% at 32% 0%, rgba(186, 230, 253, 0.14), transparent 72%),
                radial-gradient(ellipse 28% 72% at 68% 0%, rgba(186, 230, 253, 0.14), transparent 72%),
                linear-gradient(180deg, rgba(224, 242, 254, 0.18) 0%, rgba(186, 230, 253, 0.07) 26%, transparent 64%, rgba(186, 230, 253, 0.08) 100%)
              `
              : `
                radial-gradient(ellipse 46% 100% at 0% 0%, rgba(224, 242, 254, 0.26), rgba(125, 211, 252, 0.09) 55%, transparent 80%),
                radial-gradient(ellipse 46% 100% at 100% 0%, rgba(224, 242, 254, 0.26), rgba(125, 211, 252, 0.09) 55%, transparent 80%),
                linear-gradient(180deg, rgba(224, 242, 254, 0.19) 0%, rgba(186, 230, 253, 0.07) 30%, transparent 68%, rgba(186, 230, 253, 0.07) 100%)
              `,
            boxShadow:
              'inset 0 1px 0 rgba(255, 255, 255, 0.62), inset 0 5px 18px rgba(186, 230, 253, 0.24), inset 0 -1px 9px rgba(125, 211, 252, 0.12)',
          }}
        />

        {/* Subtle icy sheen sweep across frozen surface */}
        <div
          className="absolute inset-y-0 -left-1/3 w-1/2 ice-sheen-sweep"
          style={{
            background:
              'linear-gradient(108deg, transparent 20%, rgba(224, 242, 254, 0.09) 46%, rgba(255, 255, 255, 0.16) 50%, rgba(186, 230, 253, 0.08) 54%, transparent 80%)',
          }}
        />

        {isPc ? (
          <>
            {/* Left Frozen Ice Crust + Granular Frost + Shattered Facets + Cracks */}
            <svg
              viewBox="0 0 310 96"
              className="absolute left-0 top-0 h-full w-[310px]"
              preserveAspectRatio="xMinYMin meet"
            >
              <defs>
                <linearGradient id={`pc-ice-left-${uid}`} x1="0%" y1="0%" x2="100%" y2="85%">
                  <stop offset="0%" stopColor="rgba(240, 249, 255, 0.36)" />
                  <stop offset="38%" stopColor="rgba(186, 230, 253, 0.2)" />
                  <stop offset="76%" stopColor="rgba(125, 211, 252, 0.08)" />
                  <stop offset="100%" stopColor="rgba(125, 211, 252, 0)" />
                </linearGradient>
                <filter id={frostFilterId} x="0%" y="0%" width="100%" height="100%">
                  <feTurbulence type="fractalNoise" baseFrequency="0.22" numOctaves="3" seed="11" result="noise" />
                  <feColorMatrix
                    type="matrix"
                    in="noise"
                    values="0 0 0 0 0.88  0 0 0 0 0.96  0 0 0 0 1  0 0 0 0.28 0"
                    result="frost"
                  />
                  <feComposite in="frost" in2="SourceAlpha" operator="in" />
                </filter>
              </defs>

              {/* Jagged clinging ice sheet silhouette */}
              <path
                d="M 0 0 L 255 0 L 234 9 L 198 11 L 170 25 L 136 22 L 116 42 L 88 56 L 66 84 L 44 96 L 0 96 Z"
                fill={`url(#pc-ice-left-${uid})`}
              />
              {/* Granular hoarfrost texture clipped inside the clinging ice crust */}
              <path
                d="M 0 0 L 240 0 L 208 13 L 166 24 L 122 40 L 82 62 L 42 96 L 0 96 Z"
                fill="white"
                filter={`url(#${frostFilterId})`}
              />
              {/* Angled crystalline ice shards between cracks */}
              <polygon points="0,16 26,21 37,45 0,49" fill="rgba(255, 255, 255, 0.12)" />
              <polygon points="26,21 52,13 84,26 62,52 37,45" fill="rgba(186, 230, 253, 0.14)" />
              <polygon points="52,13 67,3 91,9 118,21 84,26" fill="rgba(255, 255, 255, 0.17)" />
              <polygon points="84,26 118,21 154,34 122,57 98,46" fill="rgba(125, 211, 252, 0.1)" />
              <polygon points="0,49 37,45 24,69 0,76" fill="rgba(224, 242, 254, 0.13)" />
              <polygon points="24,69 37,45 62,52 44,92" fill="rgba(186, 230, 253, 0.08)" />
              {renderCrackCluster(LEFT_CRACK_LINES, 'pc-l')}
              {/* Crisp crystal impact highlights */}
              <circle cx="26" cy="21" r="1.5" fill="rgba(255,255,255,0.94)" />
              <circle cx="84" cy="26" r="1.2" fill="rgba(224,242,254,0.88)" />
              <circle cx="154" cy="34" r="1" fill="rgba(224,242,254,0.75)" />
            </svg>

            {/* Right Frozen Ice Crust + Granular Frost + Shattered Facets + Cracks */}
            <svg
              viewBox="0 0 310 96"
              className="absolute right-0 top-0 h-full w-[310px]"
              preserveAspectRatio="xMaxYMin meet"
            >
              <defs>
                <linearGradient id={`pc-ice-right-${uid}`} x1="100%" y1="0%" x2="0%" y2="85%">
                  <stop offset="0%" stopColor="rgba(240, 249, 255, 0.36)" />
                  <stop offset="38%" stopColor="rgba(186, 230, 253, 0.2)" />
                  <stop offset="76%" stopColor="rgba(125, 211, 252, 0.08)" />
                  <stop offset="100%" stopColor="rgba(125, 211, 252, 0)" />
                </linearGradient>
              </defs>

              <path
                d="M 310 0 L 58 0 L 80 10 L 116 11 L 144 24 L 180 22 L 198 42 L 224 56 L 246 85 L 266 96 L 310 96 Z"
                fill={`url(#pc-ice-right-${uid})`}
              />
              <path
                d="M 310 0 L 74 0 L 106 14 L 146 25 L 190 41 L 232 64 L 268 96 L 310 96 Z"
                fill="white"
                filter={`url(#${frostFilterId})`}
              />
              <polygon points="310,15 280,22 269,47 310,50" fill="rgba(255, 255, 255, 0.12)" />
              <polygon points="280,22 250,13 218,27 243,53 269,47" fill="rgba(186, 230, 253, 0.14)" />
              <polygon points="250,13 233,3 206,10 184,21 218,27" fill="rgba(255, 255, 255, 0.17)" />
              <polygon points="218,27 184,21 148,34 180,52 202,47" fill="rgba(125, 211, 252, 0.1)" />
              <polygon points="310,50 269,47 283,70 310,77" fill="rgba(224, 242, 254, 0.13)" />
              {renderCrackCluster(RIGHT_CRACK_LINES, 'pc-r')}
              <circle cx="280" cy="22" r="1.5" fill="rgba(255,255,255,0.94)" />
              <circle cx="218" cy="27" r="1.2" fill="rgba(224,242,254,0.88)" />
              <circle cx="148" cy="34" r="1" fill="rgba(224,242,254,0.75)" />
            </svg>

            {/* Center-Top Subtle Ice Rim Cracks (framing top lip above controls cleanly) */}
            <svg
              viewBox="0 0 240 40"
              className="absolute top-0 left-1/2 -translate-x-1/2 w-[240px] h-[40px]"
              preserveAspectRatio="xMidYMin meet"
            >
              <polygon points="20,0 52,8 71,21 33,11" fill="rgba(224, 242, 254, 0.13)" />
              <polygon points="220,0 182,9 158,22 204,13" fill="rgba(224, 242, 254, 0.13)" />
              {renderCrackCluster(TOP_CENTER_CRACK_LINES, 'pc-c')}
            </svg>
          </>
        ) : (
          <>
            {/* Mobile Mini Player Left & Right Frozen Crust + Granular Frost + Cracks */}
            <svg
              viewBox="0 0 180 66"
              className="absolute left-0 top-0 h-full w-[180px]"
              preserveAspectRatio="xMinYMin meet"
            >
              <defs>
                <linearGradient id={`mob-ice-left-${uid}`} x1="0%" y1="0%" x2="100%" y2="85%">
                  <stop offset="0%" stopColor="rgba(240, 249, 255, 0.35)" />
                  <stop offset="42%" stopColor="rgba(186, 230, 253, 0.18)" />
                  <stop offset="100%" stopColor="rgba(125, 211, 252, 0)" />
                </linearGradient>
                <filter id={frostFilterId} x="0%" y="0%" width="100%" height="100%">
                  <feTurbulence type="fractalNoise" baseFrequency="0.24" numOctaves="3" seed="5" result="noise" />
                  <feColorMatrix
                    type="matrix"
                    in="noise"
                    values="0 0 0 0 0.88  0 0 0 0 0.96  0 0 0 0 1  0 0 0 0.28 0"
                    result="frost"
                  />
                  <feComposite in="frost" in2="SourceAlpha" operator="in" />
                </filter>
              </defs>
              <path
                d="M 0 0 L 138 0 L 116 9 L 91 16 L 64 21 L 47 40 L 31 64 L 0 66 Z"
                fill={`url(#mob-ice-left-${uid})`}
              />
              <path
                d="M 0 0 L 122 0 L 96 12 L 58 24 L 30 64 L 0 66 Z"
                fill="white"
                filter={`url(#${frostFilterId})`}
              />
              <polygon points="0,11 20,15 28,34 0,38" fill="rgba(255, 255, 255, 0.13)" />
              <polygon points="20,15 40,9 64,21 47,40 28,34" fill="rgba(186, 230, 253, 0.14)" />
              <polygon points="40,9 54,2 78,7 64,21" fill="rgba(255, 255, 255, 0.16)" />
              {renderCrackCluster(MOBILE_LEFT_CRACKS, 'mob-l')}
              <circle cx="20" cy="15" r="1.25" fill="rgba(255,255,255,0.92)" />
            </svg>

            <svg
              viewBox="0 0 180 66"
              className="absolute right-0 top-0 h-full w-[180px]"
              preserveAspectRatio="xMaxYMin meet"
            >
              <defs>
                <linearGradient id={`mob-ice-right-${uid}`} x1="100%" y1="0%" x2="0%" y2="85%">
                  <stop offset="0%" stopColor="rgba(240, 249, 255, 0.35)" />
                  <stop offset="42%" stopColor="rgba(186, 230, 253, 0.18)" />
                  <stop offset="100%" stopColor="rgba(125, 211, 252, 0)" />
                </linearGradient>
              </defs>
              <path
                d="M 180 0 L 44 0 L 68 9 L 94 16 L 122 22 L 148 35 L 144 64 L 180 66 Z"
                fill={`url(#mob-ice-right-${uid})`}
              />
              <path
                d="M 180 0 L 58 0 L 88 13 L 126 26 L 148 64 L 180 66 Z"
                fill="white"
                filter={`url(#${frostFilterId})`}
              />
              <polygon points="180,10 158,16 148,34 180,38" fill="rgba(255, 255, 255, 0.13)" />
              <polygon points="158,16 136,9 111,21 128,40 148,34" fill="rgba(186, 230, 253, 0.14)" />
              <polygon points="136,9 121,2 99,8 111,21" fill="rgba(255, 255, 255, 0.16)" />
              {renderCrackCluster(MOBILE_RIGHT_CRACKS, 'mob-r')}
              <circle cx="158" cy="16" r="1.25" fill="rgba(255,255,255,0.92)" />
            </svg>
          </>
        )}
      </div>

      {/* FOREGROUND TOP-RIM SNOW CRUST & CLINGING ICICLES (sits cleanly along top lip, pointer-events-none) */}
      <div
        aria-hidden="true"
        className="absolute top-0 left-0 right-0 pointer-events-none select-none overflow-hidden z-[15]"
        style={{ height: isPc ? '19px' : '13px' }}
      >
        {/* Crisp frozen hairline top rim */}
        <div
          className="absolute top-0 left-0 right-0 h-[3px]"
          style={{
            background:
              'linear-gradient(90deg, rgba(255,255,255,0.92) 0%, rgba(224,242,254,0.72) 18%, rgba(186,230,253,0.45) 50%, rgba(224,242,254,0.74) 82%, rgba(255,255,255,0.94) 100%)',
            boxShadow: '0 1px 10px rgba(186, 230, 253, 0.5)',
          }}
        />

        {/* Irregular snow crust clinging along top edge where snow settles */}
        <svg
          viewBox={isPc ? '0 0 1200 19' : '0 0 460 13'}
          className="w-full h-full block"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id={`rim-snow-${variant}-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="rgba(255, 255, 255, 0.94)" />
              <stop offset="45%" stopColor="rgba(224, 242, 254, 0.72)" />
              <stop offset="100%" stopColor="rgba(125, 211, 252, 0.08)" />
            </linearGradient>
          </defs>
          {isPc ? (
            <path
              d="M 0 0 L 1200 0 L 1200 7 C 1185 8, 1172 15, 1166 16 C 1160 15, 1154 6, 1138 6 C 1122 6, 1114 13, 1106 14 C 1098 13, 1091 5, 1070 4 C 1030 4, 1018 11, 1008 11 C 998 11, 988 3, 955 3 C 910 3, 892 9, 882 13 C 874 13, 868 4, 835 3 C 760 2, 740 8, 728 9 C 718 9, 708 3, 665 3 C 625 3, 614 10, 604 12 C 594 10, 586 3, 540 3 C 495 3, 478 8, 468 9 C 458 8, 448 3, 395 3 C 350 3, 336 10, 326 13 C 316 11, 308 4, 265 4 C 220 4, 206 11, 196 14 C 186 11, 178 4, 138 4 C 110 4, 98 13, 88 16 C 80 13, 74 5, 52 5 C 34 5, 24 15, 15 17 C 9 15, 4 8, 0 7 Z"
              fill={`url(#rim-snow-${variant}-${uid})`}
            />
          ) : (
            <path
              d="M 0 0 L 460 0 L 460 5 C 449 6, 442 11, 437 12 C 432 11, 427 4, 412 4 C 392 4, 384 9, 376 10 C 368 9, 361 3, 335 3 C 295 2, 286 7, 278 9 C 270 7, 264 2, 232 2 C 202 2, 194 7, 186 9 C 178 7, 172 2, 135 3 C 106 3, 96 9, 88 11 C 80 9, 73 3, 48 4 C 32 4, 24 11, 17 12 C 11 11, 5 6, 0 5 Z"
              fill={`url(#rim-snow-${variant}-${uid})`}
            />
          )}
        </svg>

        {/* Crisp non-distorted crystalline icicles clinging from the top border */}
        <svg
          viewBox="0 0 120 19"
          className="absolute left-2.5 top-0 h-full w-[120px]"
          preserveAspectRatio="xMinYMin meet"
        >
          <polygon points="8,1 14.5,1 11,16" fill="rgba(186,230,253,0.82)" />
          <polygon points="9.5,1 11.8,1 11,15" fill="rgba(255,255,255,0.95)" />
          <polygon points="26,1 30.5,1 28,11" fill="rgba(186,230,253,0.72)" />
          <polygon points="58,1 65,1 61,18" fill="rgba(224,242,254,0.82)" />
          <polygon points="60,1 62.2,1 61,17" fill="rgba(255,255,255,0.94)" />
          <polygon points="88,1 93,1 90.5,12" fill="rgba(186,230,253,0.72)" />
        </svg>

        <svg
          viewBox="0 0 120 19"
          className="absolute right-2.5 top-0 h-full w-[120px]"
          preserveAspectRatio="xMaxYMin meet"
        >
          <polygon points="27,1 32,1 29.5,12" fill="rgba(186,230,253,0.72)" />
          <polygon points="55,1 62,1 58,18" fill="rgba(224,242,254,0.82)" />
          <polygon points="57,1 59.2,1 58,17" fill="rgba(255,255,255,0.94)" />
          <polygon points="89.5,1 94,1 91.5,11" fill="rgba(186,230,253,0.72)" />
          <polygon points="105.5,1 112,1 109,16" fill="rgba(186,230,253,0.82)" />
          <polygon points="107,1 109.5,1 109,15" fill="rgba(255,255,255,0.95)" />
        </svg>
      </div>
    </>
  );
};
