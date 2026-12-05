import React, { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, Play, Trash2, X, Music2 } from 'lucide-react';
import { useMusic } from '../../context/MusicContext';
import { useAnimatedPresence } from '../../hooks/useAnimatedPresence';
import { ARTIST_DEFAULT_COVER_URL } from '../../utils/artistUtils';

interface ArtistNotificationBellProps {
  compact?: boolean;
}

const formatRelativeTime = (iso: string): string => {
  try {
    const diffMs = Date.now() - new Date(iso).getTime();
    if (!Number.isFinite(diffMs) || diffMs < 60_000) return 'Vừa xong';
    const mins = Math.floor(diffMs / 60_000);
    if (mins < 60) return `${mins} phút trước`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} giờ trước`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} ngày trước`;
    return new Date(iso).toLocaleDateString('vi-VN');
  } catch {
    return '';
  }
};

export const ArtistNotificationBell: React.FC<ArtistNotificationBellProps> = ({ compact = false }) => {
  const {
    artistNotifications,
    unreadNotificationCount,
    markAllNotificationsRead,
    clearArtistNotifications,
    playNotificationSong,
    navigateToArtist,
    followedArtists,
    theme,
  } = useMusic();

  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { shouldRender, isClosing } = useAnimatedPresence(isOpen, 160);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  return (
    <div className="relative shrink-0" ref={containerRef}>
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        style={isOpen ? { backgroundColor: 'var(--color-accent)' } : undefined}
        className={`relative ${
          compact ? 'w-8 h-8' : 'w-9 h-9'
        } rounded-full flex items-center justify-center border transition-all cursor-pointer ${
          isOpen
            ? 'text-white border-white/20 shadow-lg'
            : 'bg-white/[0.06] hover:bg-white/[0.14] border-white/[0.09] text-white/80 hover:text-white'
        }`}
        title={
          unreadNotificationCount > 0
            ? `${unreadNotificationCount} thông báo bài hát mới từ ca sĩ đang theo dõi`
            : 'Thông báo bài hát mới từ ca sĩ theo dõi'
        }
        aria-label="Thông báo ca sĩ"
      >
        <Bell className={`w-4 h-4 ${unreadNotificationCount > 0 ? 'text-amber-300' : ''}`} />
        {unreadNotificationCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center border border-black shadow tabular-nums">
            {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
          </span>
        )}
      </button>

      {shouldRender && (
        <div
          data-theme={theme}
          className={`absolute right-0 ${
            compact ? 'top-10 w-72' : 'top-12 w-80 sm:w-96'
          } glass-panel rounded-3xl p-4 z-50 text-white shadow-2xl space-y-3 origin-top-right ${
            isClosing
              ? 'animate-out slide-out-to-top-2 duration-150'
              : 'animate-in slide-in-from-top-2 duration-200'
          }`}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
            <div className="flex items-center gap-2 min-w-0">
              <div
                className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--color-accent) 22%, transparent)',
                  color: 'var(--color-accent)',
                }}
              >
                <Bell className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-xs sm:text-sm font-bold font-display truncate">
                  Thông Báo Bài Mới
                </h3>
                <p className="text-[10px] text-white/50 truncate">
                  Đang theo dõi {followedArtists.length} ca sĩ
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {unreadNotificationCount > 0 && (
                <button
                  type="button"
                  onClick={markAllNotificationsRead}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-emerald-300 transition-colors cursor-pointer"
                  title="Đánh dấu tất cả đã đọc"
                >
                  <CheckCheck className="w-4 h-4" />
                </button>
              )}
              {artistNotifications.length > 0 && (
                <button
                  type="button"
                  onClick={clearArtistNotifications}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-white/50 hover:text-rose-300 transition-colors cursor-pointer"
                  title="Xóa tất cả thông báo"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1 rounded-full hover:bg-white/10 text-white/60 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Notifications List */}
          {artistNotifications.length === 0 ? (
            <div className="py-7 px-3 text-center space-y-2">
              <div className="w-10 h-10 rounded-full bg-white/5 border border-white/10 flex items-center justify-center mx-auto text-white/35">
                <Music2 className="w-5 h-5" />
              </div>
              <p className="text-xs text-white/60 leading-relaxed">
                Chưa có thông báo bài hát mới nào. Hãy bấm{' '}
                <strong className="text-white">Theo dõi</strong> ở trang ca sĩ để nhận thông báo khi có bài mới!
              </p>
            </div>
          ) : (
            <div className="max-h-80 overflow-y-auto space-y-1.5 pr-0.5">
              {artistNotifications.map((notif) => (
                <div
                  key={notif.id}
                  onClick={() => {
                    playNotificationSong(notif);
                    setIsOpen(false);
                  }}
                  className={`group flex items-center gap-3 p-2.5 rounded-2xl border transition-all cursor-pointer ${
                    notif.read
                      ? 'border-white/5 bg-white/[0.02] hover:bg-white/[0.07]'
                      : 'border-purple-500/35 bg-purple-500/12 hover:bg-purple-500/20'
                  }`}
                >
                  <div className="relative w-10 h-10 rounded-xl overflow-hidden border border-white/10 bg-zinc-900 shrink-0">
                    <img
                      src={notif.coverImage || ARTIST_DEFAULT_COVER_URL}
                      alt={notif.songTitle}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <Play className="w-4 h-4 text-white fill-white" />
                    </div>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {!notif.read && (
                        <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigateToArtist(notif.artistName);
                          setIsOpen(false);
                        }}
                        className="text-[11px] font-bold text-purple-300 hover:underline truncate cursor-pointer text-left"
                      >
                        {notif.artistName}
                      </button>
                      <span className="text-[10px] text-white/40 ml-auto shrink-0">
                        {formatRelativeTime(notif.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-white truncate mt-0.5">
                      Bài mới: {notif.songTitle}
                    </p>
                    {notif.albumTitle && (
                      <p className="text-[10px] text-white/50 truncate">
                        Album: {notif.albumTitle}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
