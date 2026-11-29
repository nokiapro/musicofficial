import React, { useState, useRef, useEffect } from 'react';
import { Search, X, Settings, Palette, Waves, Clock, Disc3, MessageSquare, ListMusic, Mic2, CalendarCheck } from 'lucide-react';
import { useMusic } from '../../context/MusicContext';
import { ThemeId } from '../../types/music';
import { useAnimatedPresence } from '../../hooks/useAnimatedPresence';

export const MobileTopBar: React.FC = () => {
  const {
    searchQuery,
    setSearchQuery,
    activeMobileTab,
    setActiveMobileTab,
    theme,
    setTheme,
    setIsThemeModalOpen,
    sleepTimerMinutes,
    sleepTimerRemainingSeconds,
    setSleepTimer,
    crossfadeDuration,
    setCrossfadeDuration,
    currentUser,
    setSelectedAlbum,
    currentSong,
    isPlaying,
    togglePlay,
    setIsMobileFullPlayerOpen,
    hasCheckedInToday,
    todayCheckInPreview,
    setIsDailyCheckInModalOpen,
  } = useMusic();

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const settingsRef = useRef<HTMLDivElement | null>(null);
  const { shouldRender: shouldRenderSettings, isClosing: isClosingSettings } = useAnimatedPresence(
    isSettingsOpen,
    160
  );

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setIsSettingsOpen(false);
      }
    };
    if (isSettingsOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isSettingsOpen]);

  useEffect(() => {
    if (!currentUser && activeMobileTab === 'chat') {
      setActiveMobileTab('discover');
    }
  }, [currentUser, activeMobileTab, setActiveMobileTab]);

  const themeList: { id: ThemeId; name: string; hex: string }[] = [
    { id: 'purple', name: 'Tím Zing', hex: '#9b4de0' },
    { id: 'blue', name: 'Xanh Biển', hex: '#06b6d4' },
    { id: 'sunset', name: 'Hoàng Hôn', hex: '#f43f5e' },
    { id: 'emerald', name: 'Lá Quang', hex: '#10b981' },
    { id: 'gold', name: 'Hoàng Gia', hex: '#eab308' },
    { id: 'dark', name: 'AMOLED Đen', hex: '#475569' },
    { id: 'rose', name: 'Hồng Ruby', hex: '#fb7185' },
    { id: 'light', name: 'Bạch Kim', hex: '#8b5cf6' },
  ];

  return (
    <div
      data-theme={theme}
      className="sticky top-0 z-30 glass-bar border-b text-[var(--text-primary)] select-none transition-colors duration-200"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--bg-header) 84%, transparent)',
        borderColor: 'rgba(255, 255, 255, 0.08)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Top Search & Actions Row */}
      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2.5">
        {/* User avatar - Click to go to Profile */}
        <button
          onClick={() => setActiveMobileTab('profile')}
          className="relative w-8 h-8 rounded-full overflow-hidden accent-glow-btn ring-2 ring-white/20 flex items-center justify-center text-xs font-black text-white shrink-0 active:scale-95 transition-transform cursor-pointer"
          title="Xem trang Cá nhân"
        >
          {currentUser?.avatarUrl ? (
            <img
              src={currentUser.avatarUrl}
              alt={currentUser.displayName}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          ) : (
            <span>{currentUser?.displayName ? currentUser.displayName.charAt(0).toUpperCase() : 'XK'}</span>
          )}
        </button>

        {/* Search Bar Input with Clear button */}
        <div className="flex-1 flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/[0.07] border border-white/10 text-xs focus-within:border-[var(--color-accent)] focus-within:bg-white/[0.11] transition-all">
          <Search className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm bài hát, ca sỹ, file LRC..."
            className="w-full bg-transparent text-[var(--text-primary)] placeholder-[var(--text-secondary)]/60 focus:outline-none text-xs"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Daily Check-In Compact Icon Button */}
        <button
          onClick={() => setIsDailyCheckInModalOpen(true)}
          className={`relative w-8 h-8 rounded-full flex items-center justify-center border transition-all shrink-0 cursor-pointer active:scale-95 ${
            hasCheckedInToday
              ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
              : 'bg-amber-500/20 border-amber-400/45 text-amber-200'
          }`}
          title={
            hasCheckedInToday
              ? 'Đã điểm danh hôm nay'
              : `Điểm danh nhận +${todayCheckInPreview.totalAmount.toLocaleString('vi-VN')}đ`
          }
          aria-label="Điểm danh hằng ngày"
        >
          <CalendarCheck className="w-4 h-4" />
          {!hasCheckedInToday && (
            <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-rose-500 rounded-full border border-black animate-pulse" />
          )}
        </button>

        {/* Setting Button & Popover (Contains Theme, Crossfade, Sleep Timer like PC) */}
        <div className="relative shrink-0" ref={settingsRef}>
          <button
            onClick={() => setIsSettingsOpen(!isSettingsOpen)}
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-all cursor-pointer ${
              isSettingsOpen
                ? 'accent-glow-btn text-white'
                : 'bg-white/[0.08] border border-white/10 hover:bg-white/[0.15] text-white/85 hover:text-white'
            }`}
            title="Cài đặt hệ thống (Giao diện, Hẹn giờ, Crossfade)"
          >
            <Settings
              className={`w-4 h-4 transition-transform duration-300 ${
                isSettingsOpen ? 'rotate-90' : ''
              }`}
            />
            {sleepTimerRemainingSeconds !== null && (
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-emerald-400 rounded-full border border-black shadow" />
            )}
          </button>

          {/* Settings Dropdown Popover */}
          {shouldRenderSettings && (
            <div
              data-theme={theme}
              className={`glass-panel absolute right-0 top-10 w-72 rounded-2xl shadow-2xl p-4 z-50 text-[var(--text-primary)] space-y-3.5 origin-top-right ${
                isClosingSettings ? 'animate-out slide-out-to-top-2 duration-150' : 'animate-in slide-in-from-top-2 duration-200'
              }`}
              style={{ color: 'var(--text-primary)' }}
            >
              {/* Header */}
              <div className="flex items-center justify-between pb-2 border-b border-[var(--border-color)]">
                <div className="flex items-center gap-2">
                  <div
                    style={{ backgroundColor: 'var(--bg-surface-hover)', color: 'var(--color-accent)' }}
                    className="w-6 h-6 rounded-lg flex items-center justify-center"
                  >
                    <Settings className="w-3.5 h-3.5" />
                  </div>
                  <h3 className="text-xs font-bold text-[var(--text-primary)]">Cài Đặt Hệ Thống</h3>
                </div>
                <button
                  onClick={() => setIsSettingsOpen(false)}
                  className="p-1 rounded-full hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* 1. Giao diện & Chủ đề (Theme) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
                  <span className="flex items-center gap-1.5">
                    <Palette className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                    <span>Chủ đề giao diện</span>
                  </span>
                  <button
                    onClick={() => {
                      setIsSettingsOpen(false);
                      setIsThemeModalOpen(true);
                    }}
                    style={{ color: 'var(--color-accent)' }}
                    className="text-[10px] font-bold hover:underline cursor-pointer"
                  >
                    Xem tất cả 17 theme
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {themeList.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => setTheme(t.id)}
                      style={
                        theme === t.id
                          ? { borderColor: t.hex, backgroundColor: `${t.hex}33` }
                          : undefined
                      }
                      className={`flex flex-col items-center gap-1 p-1 rounded-xl border text-[9px] font-semibold transition-all cursor-pointer ${
                        theme === t.id
                          ? 'text-white shadow'
                          : 'border-white/5 bg-white/5 text-white/60 hover:text-white'
                      }`}
                    >
                      <div
                        style={{ backgroundColor: t.hex }}
                        className="w-3.5 h-3.5 rounded-full shadow-xs"
                      />
                      <span className="truncate w-full text-center">{t.name.split(' ')[0]}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* 2. Crossfade hòa trộn âm thanh */}
              <div className="space-y-1.5 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between text-xs font-semibold text-white/70">
                  <span className="flex items-center gap-1.5">
                    <Waves className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Nối nhạc Crossfade</span>
                  </span>
                  <span className="text-[10px] font-bold text-emerald-400">
                    {crossfadeDuration === 0 ? 'Tắt' : `${crossfadeDuration}s`}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {[0, 2, 3, 5].map((sec) => (
                    <button
                      key={sec}
                      onClick={() => setCrossfadeDuration(sec)}
                      className={`py-1 rounded-lg text-[10px] font-bold border transition-all ${
                        crossfadeDuration === sec
                          ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                          : 'bg-white/5 border-white/5 text-white/60 hover:text-white'
                      }`}
                    >
                      {sec === 0 ? 'Tắt' : `${sec}s`}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3. Hẹn giờ tắt nhạc */}
              <div className="space-y-1.5 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between text-xs font-semibold text-white/70">
                  <span className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-400" />
                    <span>Hẹn giờ tắt</span>
                  </span>
                  {sleepTimerRemainingSeconds !== null && (
                    <span className="text-[10px] font-mono font-bold text-amber-400">
                      {Math.floor(sleepTimerRemainingSeconds / 3600).toString().padStart(2, '0')}:
                      {Math.floor((sleepTimerRemainingSeconds % 3600) / 60).toString().padStart(2, '0')}:
                      {(sleepTimerRemainingSeconds % 60).toString().padStart(2, '0')}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {[
                    { min: null, label: 'Tắt' },
                    { min: 15, label: '15p' },
                    { min: 30, label: '30p' },
                    { min: 45, label: '45p' },
                  ].map((item, idx) => (
                    <button
                      key={idx}
                      onClick={() => setSleepTimer(item.min)}
                      className={`py-1 rounded-lg text-[10px] font-bold border transition-all ${
                        sleepTimerMinutes === item.min
                          ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                          : 'bg-white/5 border-white/5 text-white/60 hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Quick Navigation Pills for Mobile: Bài Hát, Album Nhạc Hay, Chat Box */}
      <div className="px-3 pb-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar text-[11px] font-bold">
        <button
          onClick={() => setActiveMobileTab('discover')}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-full whitespace-nowrap transition-all cursor-pointer ${
            activeMobileTab === 'discover'
              ? 'bg-[#f43f5e] text-white shadow-[0_4px_14px_rgba(244,63,94,0.45)]'
              : 'bg-white/[0.06] border border-white/[0.07] text-white/75 hover:text-white'
          }`}
        >
          <ListMusic className="w-3.5 h-3.5" />
          <span>Bài Hát</span>
        </button>

        <button
          onClick={() => {
            setActiveMobileTab('albums');
            setSelectedAlbum(null);
          }}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-full whitespace-nowrap transition-all cursor-pointer ${
            activeMobileTab === 'albums'
              ? 'bg-[#9b4de0] text-white shadow-[0_4px_14px_rgba(155,77,224,0.45)]'
              : 'bg-white/[0.06] border border-white/[0.07] text-white/75 hover:text-white'
          }`}
        >
          <Disc3 className="w-3.5 h-3.5" />
          <span>Album Nhạc Hay</span>
        </button>

        <button
          onClick={() => {
            setActiveMobileTab('artists');
          }}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-full whitespace-nowrap transition-all cursor-pointer ${
            activeMobileTab === 'artists'
              ? 'bg-[#ec4899] text-white shadow-[0_4px_14px_rgba(236,72,153,0.45)]'
              : 'bg-white/[0.06] border border-white/[0.07] text-white/75 hover:text-white'
          }`}
        >
          <Mic2 className="w-3.5 h-3.5" />
          <span>Tiểu Sử Ca Sĩ</span>
        </button>

        <button
          onClick={() => setIsDailyCheckInModalOpen(true)}
          className={`relative flex items-center gap-1.5 px-3 py-1 rounded-full whitespace-nowrap transition-all cursor-pointer shrink-0 ${
            hasCheckedInToday
              ? 'bg-emerald-500/20 border border-emerald-500/35 text-emerald-300'
              : 'bg-gradient-to-r from-amber-500/25 to-rose-500/25 border border-amber-400/45 text-amber-200'
          }`}
        >
          <CalendarCheck className="w-3.5 h-3.5" />
          <span>{hasCheckedInToday ? 'Đã điểm danh' : 'Điểm Danh'}</span>
          {!hasCheckedInToday && (
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
          )}
        </button>

        {currentUser && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => setActiveMobileTab('chat')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-full whitespace-nowrap transition-all cursor-pointer ${
                activeMobileTab === 'chat'
                  ? 'bg-[#0284c7] text-white shadow-[0_4px_14px_rgba(2,132,199,0.45)]'
                  : 'bg-white/[0.06] border border-white/[0.07] text-white/75 hover:text-white'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Chat Box</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
