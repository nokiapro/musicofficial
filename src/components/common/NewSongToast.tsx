import React from 'react';
import { BellRing, Play, X } from 'lucide-react';
import { useMusic } from '../../context/MusicContext';
import { ARTIST_DEFAULT_COVER_URL } from '../../utils/artistUtils';

export const NewSongToast: React.FC = () => {
  const {
    activeNewSongToast,
    dismissNewSongToast,
    playNotificationSong,
    navigateToArtist,
  } = useMusic();

  if (!activeNewSongToast) return null;

  return (
    <div className="fixed top-20 right-3 sm:right-6 z-50 w-[calc(100vw-24px)] max-w-sm animate-in slide-in-from-top-3 fade-in duration-200">
      <div className="glass-panel rounded-2xl border border-purple-500/40 bg-[#170f23]/95 p-3.5 text-white shadow-2xl shadow-purple-900/40 flex items-center gap-3">
        <div className="relative w-12 h-12 rounded-xl overflow-hidden border border-white/15 bg-zinc-900 shrink-0">
          <img
            src={activeNewSongToast.coverImage || ARTIST_DEFAULT_COVER_URL}
            alt={activeNewSongToast.songTitle}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-400">
            <BellRing className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              Ca sĩ{' '}
              <button
                type="button"
                onClick={() => {
                  navigateToArtist(activeNewSongToast.artistName);
                  dismissNewSongToast();
                }}
                className="underline hover:text-emerald-300 cursor-pointer"
              >
                {activeNewSongToast.artistName}
              </button>{' '}
              ra bài mới!
            </span>
          </div>

          <p className="text-sm font-bold text-white truncate mt-0.5">
            {activeNewSongToast.songTitle}
          </p>

          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => playNotificationSong(activeNewSongToast)}
              className="accent-glow-btn inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold text-white cursor-pointer active:scale-95 transition-transform"
            >
              <Play className="w-3 h-3 fill-white" />
              <span>Nghe ngay</span>
            </button>
            <button
              type="button"
              onClick={() => {
                navigateToArtist(activeNewSongToast.artistName);
                dismissNewSongToast();
              }}
              className="rounded-full bg-white/10 hover:bg-white/15 px-3 py-1 text-[11px] font-semibold text-white/85 cursor-pointer transition-colors"
            >
              Xem ca sĩ
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={dismissNewSongToast}
          className="self-start p-1 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          aria-label="Đóng thông báo"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
