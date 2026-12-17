import React from 'react';
import { AlertTriangle, Play, WifiOff, X } from 'lucide-react';
import { useMusic } from '../../context/MusicContext';

export const PlaybackNoticeToast: React.FC = () => {
  const { playbackNotice, dismissPlaybackNotice } = useMusic();

  if (!playbackNotice) return null;

  const isOffline = playbackNotice.type === 'offline';
  const isInfo = playbackNotice.type === 'info';

  return (
    <div className="fixed top-20 left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-6 z-50 w-[calc(100vw-24px)] max-w-md animate-in slide-in-from-top-3 fade-in duration-200">
      <div
        className={`glass-panel rounded-2xl border p-3.5 text-white shadow-2xl flex items-start gap-3 ${
          isInfo
            ? 'border-cyan-400/45 bg-[#12192b]/95 shadow-cyan-950/40'
            : isOffline
            ? 'border-amber-500/45 bg-[#20160f]/95 shadow-amber-950/40'
            : 'border-red-500/45 bg-[#1f1018]/95 shadow-red-950/40'
        }`}
      >
        <div
          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
            isInfo
              ? 'bg-cyan-500/20 text-cyan-300'
              : isOffline
              ? 'bg-amber-500/20 text-amber-300'
              : 'bg-red-500/20 text-red-300'
          }`}
        >
          {isInfo ? (
            <Play className="w-4 h-4 fill-current ml-0.5" />
          ) : isOffline ? (
            <WifiOff className="w-4 h-4" />
          ) : (
            <AlertTriangle className="w-4 h-4" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p
            className={`text-xs font-bold ${
              isInfo ? 'text-cyan-300' : isOffline ? 'text-amber-300' : 'text-red-300'
            }`}
          >
            {playbackNotice.title}
          </p>
          <p className="text-[11px] text-white/85 leading-relaxed mt-0.5 break-words">
            {playbackNotice.message}
          </p>
        </div>

        <button
          type="button"
          onClick={dismissPlaybackNotice}
          className="p-1 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          aria-label="Đóng thông báo lỗi phát nhạc"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
