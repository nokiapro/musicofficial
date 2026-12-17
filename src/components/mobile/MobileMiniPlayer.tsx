import React from 'react';
import { Play, Pause, SkipForward, Heart } from 'lucide-react';
import { useMusic } from '../../context/MusicContext';
import { ArtistNames } from '../common/ArtistNames';
import { MarqueeText } from '../common/MarqueeText';
import { PlayerIceOverlay } from '../common/PlayerIceOverlay';
import { isSongInScheduledFreeListen } from '../../utils/freeListenUtils';

export const MobileMiniPlayer: React.FC = () => {
  const {
    currentSong,
    isPlaying,
    currentTime,
    duration,
    togglePlay,
    nextSong,
    likedSongIds,
    toggleLike,
    setIsMobileFullPlayerOpen,
    isSongPurchased,
  } = useMusic();

  if (!currentSong) return null;

  const isLiked = likedSongIds.includes(currentSong.id);
  const isFree = !currentSong.isAlbumTrack && (currentSong.price ?? 0) <= 0;
  const hasFullAccess =
    isFree || isSongInScheduledFreeListen(currentSong) || isSongPurchased(currentSong.id);
  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;

  return (
    <div
      data-snow-stop="player"
      onClick={() => setIsMobileFullPlayerOpen(true)}
      className="fixed left-0 right-0 z-30 glass-bar border-t px-3.5 py-2 cursor-pointer select-none max-w-md mx-auto transition-colors duration-200"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--bg-surface) 84%, transparent)',
        borderColor: 'rgba(224, 242, 254, 0.24)',
        bottom: 'calc(3.5rem + env(safe-area-inset-bottom, 0px))',
      }}
    >
      <PlayerIceOverlay variant="mobile" />

      {/* Bottom thin progress bar with accent gradient glow */}
      <div className="absolute bottom-0 left-0 right-0 h-0.5 sm:h-1 bg-white/10 overflow-hidden z-20">
        <div
          className="h-full rounded-full glass-fill transition-[width] duration-300 ease-out"
          style={{ width: `${progressPercent}%` }}
        />
        {!hasFullAccess && duration > 60 && (
          <div
            className="absolute top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-amber-400 shadow-[0_0_6px_#f59e0b] -ml-1 pointer-events-none"
            style={{ left: `${(60 / duration) * 100}%` }}
            title="Chấm vàng: Hết hạn nghe thử 60s"
          />
        )}
      </div>

      <div className="relative z-10 flex items-center justify-between gap-3">
        {/* Left: Circular Avatar Cover with gentle spin */}
        <div className="flex items-center gap-3 truncate flex-1 min-w-0">
          <div className="relative flex items-center shrink-0">
            <div
              style={{ animationPlayState: isPlaying ? 'running' : 'paused' }}
              className={`relative z-10 w-11 h-11 rounded-full overflow-hidden shadow-lg border-2 bg-zinc-900 shrink-0 animate-spin-slow transition-colors ${
                isPlaying ? 'border-[var(--color-accent)]' : 'border-white/20'
              }`}
            >
              {currentSong.coverImage && (
                <img
                  src={currentSong.coverImage}
                  alt={currentSong.title}
                  referrerPolicy="no-referrer"
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                  className="w-full h-full object-cover"
                />
              )}
              <div
                className={`w-full h-full bg-gradient-to-tr ${
                  currentSong.coverGradient || 'from-purple-600 to-indigo-800'
                } ${currentSong.coverImage ? 'absolute inset-0 -z-10' : ''}`}
              />
            </div>
          </div>

          {/* Song title (with marquee if long) and artist */}
          <div className="min-w-0 flex-1 overflow-hidden">
            <MarqueeText
              text={currentSong.title}
              className="font-display text-xs sm:text-sm font-bold text-[var(--text-primary)] leading-tight"
            />
            <div className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
              <ArtistNames
                artists={currentSong.artists}
                linkClassName="text-[var(--text-secondary)] hover:text-white transition-colors"
              />
            </div>
          </div>
        </div>

        {/* Right Controls matching Screenshot 3: Heart, large clean Play/Pause, Next */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={(e) => {
              e.stopPropagation();
              toggleLike(currentSong.id);
            }}
            className="p-1.5 text-white/70 hover:text-red-400 active:scale-90 transition-transform cursor-pointer"
            aria-label="Thả tim"
          >
            <Heart
              className={`w-5 h-5 ${isLiked ? 'text-red-500 fill-red-500' : 'text-white/80'}`}
            />
          </button>

          <button
            onClick={(e) => {
              e.stopPropagation();
              togglePlay();
            }}
            className="p-1.5 text-white hover:opacity-85 active:scale-90 transition-transform cursor-pointer"
            aria-label={isPlaying ? 'Tạm dừng' : 'Phát tiếp'}
          >
            {isPlaying ? (
              <Pause className="w-6 h-6 fill-white" />
            ) : (
              <Play className="w-6 h-6 fill-white ml-0.5" />
            )}
          </button>

          <button
            onClick={(e) => {
              e.stopPropagation();
              nextSong();
            }}
            className="p-1.5 text-white/80 hover:text-white active:scale-90 transition-transform cursor-pointer"
            aria-label="Bài tiếp theo"
          >
            <SkipForward className="w-5 h-5 fill-white" />
          </button>
        </div>
      </div>
    </div>
  );
};
