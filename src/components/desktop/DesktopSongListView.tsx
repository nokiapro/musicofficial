import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Play,
  Pause,
  Heart,
  FileText,
  ShoppingCart,
  CheckCircle,
  Download,
  Music,
  Share2,
  ListPlus,
  MoreVertical,
  Shuffle,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useMusic } from '../../context/MusicContext';
import { Song } from '../../types/music';
import { ArtistNames } from '../common/ArtistNames';
import { useAutoScrollToSong } from '../../hooks/useAutoScrollToSong';
import { formatRemainingFreeListen, isSongInScheduledFreeListen } from '../../utils/freeListenUtils';

export const DesktopSongListView: React.FC = () => {
  const {
    songs,
    currentSong,
    isPlaying,
    playSong,
    togglePlay,
    likedSongIds,
    toggleLike,
    isSongPurchased,
    setSelectedLrcSong,
    setSongToBuy,
    setIsDemoLimitModalOpen,
    setActiveDesktopTab,
    openShareModal,
    openAddToPlaylistModal,
    preferredAudioFormat,
    setPreferredAudioFormat,
    songFormatMap,
    setSongAudioFormat,
    openDownloadModal,
    setPlaybackSource,
    playlists,
    playCustomPool,
    theme,
  } = useMusic();

  const [activeMenuSongId, setActiveMenuSongId] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState<{
    right: number;
    top?: number;
    bottom?: number;
  } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Requirement 2: Play Order or Random Dropdown state
  const [isPlayMenuOpen, setIsPlayMenuOpen] = useState(false);
  const playMenuRef = useRef<HTMLDivElement | null>(null);

  const listTopRef = useRef<HTMLDivElement | null>(null);
  const tableBodyRef = useRef<HTMLTableSectionElement | null>(null);
  const [scrollTrigger, setScrollTrigger] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pricingFilter, setPricingFilter] = useState<'all' | 'free' | 'paid'>('all');

  const handleToggleMenu = (e: React.MouseEvent, songId: string) => {
    e.stopPropagation();
    if (activeMenuSongId === songId) {
      setActiveMenuSongId(null);
      setMenuPosition(null);
      return;
    }
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const estimatedMenuHeight = 195;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < estimatedMenuHeight + 12 && rect.top > estimatedMenuHeight + 12;
    const right = Math.max(12, window.innerWidth - rect.right);

    setMenuPosition(
      openUpward
        ? { bottom: window.innerHeight - rect.top + 6, right }
        : { top: rect.bottom + 6, right }
    );
    setActiveMenuSongId(songId);
  };

  // Close Play Menu when clicking outside
  useEffect(() => {
    const handleClickOutsidePlayMenu = (e: MouseEvent) => {
      if (playMenuRef.current && !playMenuRef.current.contains(e.target as Node)) {
        setIsPlayMenuOpen(false);
      }
    };
    if (isPlayMenuOpen) {
      document.addEventListener('mousedown', handleClickOutsidePlayMenu);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutsidePlayMenu);
    };
  }, [isPlayMenuOpen]);

  // Requirement 3: Close 3-dots Song Menu when clicking outside, scrolling, or resizing
  useEffect(() => {
    const closeMenu = () => {
      setActiveMenuSongId(null);
      setMenuPosition(null);
    };
    const handleClickOutsideSongMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-song-menu-trigger]')) return;
      if (menuRef.current && !menuRef.current.contains(target)) {
        closeMenu();
      }
    };
    if (activeMenuSongId) {
      document.addEventListener('mousedown', handleClickOutsideSongMenu);
      window.addEventListener('scroll', closeMenu, true);
      window.addEventListener('resize', closeMenu);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutsideSongMenu);
      window.removeEventListener('scroll', closeMenu, true);
      window.removeEventListener('resize', closeMenu);
    };
  }, [activeMenuSongId]);

  const isFreeSong = (s: Pick<Song, 'price' | 'isAlbumTrack'>) =>
    !s.isAlbumTrack && (s.price ?? 0) <= 0;

  // Sort alphabetically A -> Z
  const allSortedSongs = [...songs].sort((a, b) =>
    a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' })
  );

  const freeCount = allSortedSongs.filter((s) => isFreeSong(s)).length;
  const paidSongsList = allSortedSongs.filter((s) => !isFreeSong(s));
  const paidCount = paidSongsList.length;
  const purchasedCount = paidSongsList.filter((s) => isSongPurchased(s.id)).length;
  const unpurchasedCount = Math.max(0, paidCount - purchasedCount);

  const sortedSongs =
    pricingFilter === 'free'
      ? allSortedSongs.filter((s) => isFreeSong(s))
      : pricingFilter === 'paid'
      ? paidSongsList
      : allSortedSongs;

  const totalSongs = sortedSongs.length;

  const ITEMS_PER_PAGE = 20;
  const totalPages = Math.max(1, Math.ceil(totalSongs / ITEMS_PER_PAGE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (safePage - 1) * ITEMS_PER_PAGE;
  const visibleSongs = sortedSongs.slice(startIndex, startIndex + ITEMS_PER_PAGE);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const handlePageChange = (page: number) => {
    const nextPage = Math.min(Math.max(1, page), totalPages);
    if (nextPage === safePage) return;
    setCurrentPage(nextPage);
    listTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const getPageNumbers = (): Array<number | 'ellipsis'> => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages: Array<number | 'ellipsis'> = [1];
    const left = Math.max(2, safePage - 1);
    const right = Math.min(totalPages - 1, safePage + 1);

    if (left > 2) pages.push('ellipsis');
    for (let p = left; p <= right; p += 1) {
      pages.push(p);
    }
    if (right < totalPages - 1) pages.push('ellipsis');
    pages.push(totalPages);
    return pages;
  };

  useAutoScrollToSong({
    containerRef: tableBodyRef,
    songId: currentSong?.id,
    enabled: true,
    viewKey: 'desktop-discover',
    paginatedList: sortedSongs,
    pageSize: ITEMS_PER_PAGE,
    currentPage: safePage,
    onPageChange: setCurrentPage,
    cumulative: false,
    manualTrigger: scrollTrigger,
  });

  const formatDuration = (seconds?: number) => {
    if (!seconds || isNaN(seconds) || seconds <= 0) return '03:30';
    const totalSecs = Math.floor(seconds);
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const handlePlayOrPause = (song: Song) => {
    setPlaybackSource('Danh sách bài hát');
    if (currentSong && currentSong.id === song.id) {
      togglePlay();
    } else {
      playSong(song);
    }
  };

  const handlePlayInOrder = () => {
    if (sortedSongs.length === 0) return;
    playCustomPool(sortedSongs, 'Danh sách bài hát', false, sortedSongs[0]);
    setScrollTrigger((t) => t + 1);
    setIsPlayMenuOpen(false);
  };

  const handlePlayRandom = () => {
    if (sortedSongs.length === 0) return;
    playCustomPool(sortedSongs, 'Danh sách bài hát', true);
    setScrollTrigger((t) => t + 1);
    setIsPlayMenuOpen(false);
  };

  return (
    <div ref={listTopRef} className="space-y-6 pb-20 select-none">
      {/* Header with Title and MP3 / WAV Global Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-white/[0.08]">
        <div className="flex items-center gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight uppercase font-display">
              Danh Sách Bài Hát
            </h1>
            <p className="text-xs text-white/55 mt-1 tabular-nums">
              Tổng <span className="text-white/90 font-semibold">{allSortedSongs.length}</span> bài • Miễn phí: <span className="text-cyan-400 font-bold">{freeCount}</span> • Trả phí: <span className="text-amber-300 font-bold">{paidCount}</span> <span className="text-white/40">(</span>Đã mua: <span className="text-emerald-400 font-bold">{purchasedCount}</span> · Chưa mua: <span className="text-amber-400 font-bold">{unpurchasedCount}</span><span className="text-white/40">)</span>
            </p>
          </div>

          {/* Circular Play button with Play Order / Random Dropdown */}
          <div className="relative" ref={playMenuRef}>
            <button
              onClick={() => setIsPlayMenuOpen(!isPlayMenuOpen)}
              disabled={sortedSongs.length === 0}
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-full accent-glow-btn text-white flex items-center justify-center transition-all active:scale-95 disabled:opacity-40 shrink-0 ml-1 cursor-pointer"
              title="Phát nhạc (Theo thứ tự hoặc Ngẫu nhiên)"
            >
              <Play className="w-5 h-5 sm:w-6 sm:h-6 fill-current ml-0.5 text-white" />
            </button>

            {isPlayMenuOpen && (
              <div className="absolute left-0 top-14 w-56 glass-panel rounded-2xl p-2 z-50 animate-in zoom-in-95 duration-150 space-y-1">
                <button
                  onClick={handlePlayInOrder}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.08] text-left transition-colors group cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform">
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-white">Phát theo thứ tự</p>
                    <p className="text-[10px] text-white/50">Phát lần lượt từ bài đầu</p>
                  </div>
                </button>

                <button
                  onClick={handlePlayRandom}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.08] text-left transition-colors group cursor-pointer"
                >
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--color-accent) 22%, transparent)',
                      color: 'var(--color-accent)',
                    }}
                  >
                    <Shuffle className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-white">Phát ngẫu nhiên</p>
                    <p className="text-[10px] text-white/50">Xáo trộn bài hát ngẫu nhiên</p>
                  </div>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Filter Miễn phí / Trả phí + 128kbps & 320kbps Audio Format Switcher */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center p-1 bg-black/30 rounded-2xl border border-white/[0.08] text-xs shadow-inner gap-0.5">
            <button
              onClick={() => {
                setPricingFilter('all');
                setCurrentPage(1);
              }}
              style={pricingFilter === 'all' ? { backgroundColor: 'var(--color-accent)' } : undefined}
              className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                pricingFilter === 'all' ? 'text-white shadow-md' : 'text-white/55 hover:text-white'
              }`}
            >
              Tất cả ({allSortedSongs.length})
            </button>
            <button
              onClick={() => {
                setPricingFilter('free');
                setCurrentPage(1);
              }}
              className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                pricingFilter === 'free'
                  ? 'bg-emerald-600 text-white shadow-md'
                  : 'text-cyan-300/80 hover:text-cyan-300'
              }`}
            >
              Miễn phí ({freeCount})
            </button>
            <button
              onClick={() => {
                setPricingFilter('paid');
                setCurrentPage(1);
              }}
              className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                pricingFilter === 'paid'
                  ? 'bg-amber-500 text-black shadow-md'
                  : 'text-amber-300/80 hover:text-amber-300'
              }`}
            >
              Trả phí ({paidCount})
            </button>
          </div>

          <div className="flex items-center p-1 bg-black/30 rounded-2xl border border-white/[0.08] text-xs shadow-inner">
            <button
              onClick={() => setPreferredAudioFormat('128')}
              className={`px-3.5 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                preferredAudioFormat === '128'
                  ? 'bg-sky-600 text-white shadow-md ring-1 ring-sky-400/40'
                  : 'text-white/55 hover:text-white'
              }`}
              title="Phát tất cả ở định dạng MP3 128kbps"
            >
              128kbps
            </button>
            <button
              onClick={() => setPreferredAudioFormat('320')}
              className={`px-3.5 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                preferredAudioFormat === '320'
                  ? 'bg-amber-600 text-white shadow-md ring-1 ring-amber-400/40'
                  : 'text-white/55 hover:text-white'
              }`}
              title="Phát tất cả ở định dạng MP3 320kbps chất lượng cao"
            >
              320kbps
            </button>
          </div>
        </div>
      </div>

      {/* Main Table: STT - TÊN BÀI - TÊN CA SỸ - LRC - THỜI LƯỢNG - 128 HAY 320 - MUA - THÊM */}
      <div className="glass-panel rounded-2xl overflow-hidden transition-colors duration-200">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.08] bg-white/[0.03] text-[11px] font-bold text-white/55 uppercase tracking-wider">
                <th className="py-3.5 px-4 text-center w-14 whitespace-nowrap">STT</th>
                <th className="py-3.5 px-4 min-w-[220px] whitespace-nowrap">TÊN BÀI</th>
                <th className="py-3.5 px-4 min-w-[160px] whitespace-nowrap">TÊN CA SỸ</th>
                <th className="py-3.5 px-4 text-center whitespace-nowrap min-w-[80px]">LRC</th>
                <th className="py-3.5 px-4 text-center whitespace-nowrap min-w-[100px]">THỜI LƯỢNG</th>
                <th className="py-3.5 px-4 text-center whitespace-nowrap min-w-[130px]">128 HAY 320</th>
                <th className="py-3.5 px-4 text-center whitespace-nowrap min-w-[110px]">MUA</th>
                <th className="py-3.5 px-4 text-center whitespace-nowrap min-w-[90px]">THÊM</th>
              </tr>
            </thead>
            <tbody ref={tableBodyRef} className="divide-y divide-white/[0.05] text-sm">
              {visibleSongs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-16 text-center text-white/50">
                    <Music className="w-10 h-10 text-white/20 mx-auto mb-2" />
                    <p className="text-base font-bold text-white">Chưa có bài hát nào trong hệ thống</p>
                    <p className="text-xs text-white/50 mt-1">Dữ liệu demo đã xóa. Hãy vào trang Admin để thêm bài hát mới.</p>
                    <button
                      onClick={() => setActiveDesktopTab('admin')}
                      className="mt-4 px-4 py-2 rounded-xl accent-glow-btn text-white text-xs font-bold transition-all cursor-pointer"
                    >
                      + Vào Quản Trị Thêm Bài Hát
                    </button>
                  </td>
                </tr>
              ) : (
                visibleSongs.map((song, idx) => {
                  const globalIndex = startIndex + idx;
                  const isCurrent = currentSong?.id === song.id;
                  const isCurrentPlaying = isCurrent && isPlaying;
                  const isFree = isFreeSong(song);
                  const isPurchased = !isFree && isSongPurchased(song.id);
                  const activeFormat = songFormatMap[song.id] || preferredAudioFormat;

                  return (
                    <tr
                      key={song.id}
                      data-song-id={song.id}
                      onClick={() => handlePlayOrPause(song)}
                      style={
                        isCurrent
                          ? { backgroundColor: 'color-mix(in srgb, var(--color-accent) 16%, transparent)' }
                          : undefined
                      }
                      className={`cursor-pointer transition-colors group ${
                        isCurrent ? '' : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      {/* 1: STT */}
                      <td className="w-14 py-3.5 px-3 text-center text-xs font-bold text-white/50 group-hover:text-white font-mono tabular-nums">
                        <div className="relative w-7 h-7 mx-auto flex items-center justify-center">
                          {isCurrentPlaying ? (
                            <div className="w-7 h-7 rounded-full accent-glow-btn text-white flex items-center justify-center">
                              <Pause className="w-3.5 h-3.5 fill-current" />
                            </div>
                          ) : (
                            <>
                              <span className="font-so text-sm tabular-nums transition-opacity group-hover:opacity-0">
                                {globalIndex + 1}
                              </span>
                              <div className="absolute inset-0 flex w-7 h-7 rounded-full bg-white text-slate-900 items-center justify-center shadow opacity-0 group-hover:opacity-100 pointer-events-none group-hover:pointer-events-auto transition-opacity">
                                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                              </div>
                            </>
                          )}
                        </div>
                      </td>

                      {/* 2: TÊN BÀI */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3.5">
                          <div className="relative w-11 h-11 rounded-lg overflow-hidden shrink-0 shadow-md border border-white/10 bg-zinc-900">
                            {song.coverImage && (
                              <img
                                src={song.coverImage}
                                alt={song.title}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                className="w-full h-full object-cover"
                              />
                            )}
                            <div
                              className={`w-full h-full bg-gradient-to-tr ${song.coverGradient || 'from-purple-600 to-indigo-800'} flex items-center justify-center ${
                                song.coverImage ? 'absolute inset-0 -z-10' : ''
                              }`}
                            >
                              <Music className="w-5 h-5 text-white/70" />
                            </div>
                          </div>
                          <div className="truncate">
                            <p
                              style={isCurrent ? { color: 'var(--color-accent)' } : undefined}
                              className={`font-bold truncate ${
                                isCurrent ? '' : 'text-white group-hover:text-white'
                              }`}
                            >
                              {song.title}
                            </p>
                            <p className="text-[11px] text-white/45 truncate mt-0.5">
                              Album: {song.album || 'XuanKen Official'}
                            </p>
                          </div>
                        </div>
                      </td>

                      {/* 3: TÊN CA SỸ */}
                      <td className="py-3.5 px-4 font-medium text-white/75 truncate">
                        <ArtistNames
                          artists={song.artists}
                          linkClassName="text-white/75 hover:text-white"
                        />
                      </td>

                      {/* 4: LRC */}
                      <td
                        className="py-3.5 px-4 text-center"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedLrcSong(song);
                        }}
                      >
                        <button
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/[0.06] border border-white/[0.12] text-white/85 hover:bg-white/[0.14] hover:text-white text-xs font-bold transition-all shadow-sm group/lrc cursor-pointer"
                          title="Bấm để xem và tải tệp lời (.lrc)"
                        >
                          <FileText className="w-3.5 h-3.5 text-[var(--color-accent)] group-hover/lrc:text-white transition-colors" />
                          <span className="font-semibold tracking-wide">LRC</span>
                        </button>
                      </td>

                      {/* 5: THỜI LƯỢNG */}
                      <td className="py-3.5 px-4 text-center font-mono text-xs text-white/60 tabular-nums">
                        {formatDuration(song.duration)}
                      </td>

                      {/* 6: 128 HAY 320 */}
                      <td className="py-3.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center p-0.5 rounded-xl bg-black/35 border border-white/[0.09] text-[11px] font-bold">
                          <button
                            onClick={() => {
                              setSongAudioFormat(song.id, '128');
                              playSong(song, '128');
                            }}
                            className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                              activeFormat === '128'
                                ? 'bg-sky-600 text-white shadow-sm ring-1 ring-sky-400/50'
                                : 'text-white/50 hover:text-white hover:bg-white/5'
                            }`}
                            title="Nghe bài này theo MP3 128kbps"
                          >
                            128
                          </button>
                          <button
                            onClick={() => {
                              setSongAudioFormat(song.id, '320');
                              playSong(song, '320');
                            }}
                            className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                              activeFormat === '320'
                                ? 'bg-amber-600 text-white shadow-sm ring-1 ring-amber-400/50'
                                : 'text-white/50 hover:text-white hover:bg-white/5'
                            }`}
                            title="Nghe bài này theo MP3 320kbps chất lượng cao"
                          >
                            320
                          </button>
                        </div>
                      </td>

                      {/* 7: MUA */}
                      <td className="py-3.5 px-4 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {isFree ? (
                          <span className="px-3 py-1 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/35 text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm whitespace-nowrap shrink-0">
                            <CheckCircle className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                            <span className="whitespace-nowrap">Miễn phí</span>
                          </span>
                        ) : isPurchased ? (
                          <span className="px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm whitespace-nowrap shrink-0">
                            <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span className="whitespace-nowrap">Đã mua</span>
                          </span>
                        ) : isSongInScheduledFreeListen(song) ? (
                          <button
                            onClick={() => {
                              setSongToBuy(song);
                              setIsDemoLimitModalOpen(true);
                            }}
                            className="px-3 py-1 rounded-full bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-400/40 text-xs font-bold transition-all shadow-sm cursor-pointer inline-flex items-center justify-center gap-1.5 active:scale-95 whitespace-nowrap shrink-0"
                            title={`Đang mở nghe thử full (${song.freeListenEndAt ? formatRemainingFreeListen(Number(song.freeListenEndAt)) : 'có thời hạn'}). Bấm để mua vĩnh viễn (${(song.price ?? 20000).toLocaleString('vi-VN')} đ)`}
                          >
                            <CheckCircle className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                            <span className="whitespace-nowrap">Nghe Free</span>
                          </button>
                        ) : (
                          <button
                            onClick={() => {
                              setSongToBuy(song);
                              setIsDemoLimitModalOpen(true);
                            }}
                            className="px-3 py-1 rounded-full bg-amber-500/15 hover:bg-amber-500 text-amber-300 hover:text-black border border-amber-500/35 text-xs font-bold transition-all shadow-sm cursor-pointer inline-flex items-center justify-center gap-1.5 active:scale-95 whitespace-nowrap shrink-0"
                            title={`Mua bản quyền full (${(song.price ?? 20000).toLocaleString('vi-VN')} đ)`}
                          >
                            <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
                            <span className="whitespace-nowrap">Chưa mua</span>
                          </button>
                        )}
                      </td>

                      {/* 8: THAO TÁC */}
                      <td className="py-3.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          data-song-menu-trigger
                          onClick={(e) => handleToggleMenu(e, song.id)}
                          className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                            activeMenuSongId === song.id
                              ? 'bg-white/20 text-white'
                              : 'hover:bg-white/10 text-white/60 hover:text-white'
                          }`}
                          title="Thao tác bài hát"
                        >
                          <MoreVertical className="w-4 h-4 mx-auto" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Fixed Dropdown Menu for 3-dots (portaled to body so glass-panel backdrop-filter doesn't offset fixed coordinates) */}
        {activeMenuSongId && menuPosition && typeof document !== 'undefined' && (() => {
          const targetSong = sortedSongs.find((s) => s.id === activeMenuSongId);
          if (!targetSong) return null;
          const isTargetFree = isFreeSong(targetSong);
          const isTargetPurchased = isTargetFree || isSongPurchased(targetSong.id);
          const isTargetLiked = likedSongIds.includes(targetSong.id);

          return createPortal(
            <div
              ref={menuRef}
              data-theme={theme}
              style={{
                top: menuPosition.top,
                bottom: menuPosition.bottom,
                right: menuPosition.right,
                color: 'var(--text-primary)',
              }}
              onClick={(e) => e.stopPropagation()}
              className="fixed w-52 glass-panel rounded-2xl p-1.5 z-[999] text-xs space-y-1 animate-in fade-in duration-150"
            >
              <button
                type="button"
                onClick={() => {
                  toggleLike(targetSong.id);
                  setActiveMenuSongId(null);
                  setMenuPosition(null);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/10 text-left font-medium transition-colors cursor-pointer"
              >
                <Heart className={`w-4 h-4 ${isTargetLiked ? 'text-red-500 fill-red-500' : 'text-white/70'}`} />
                <span>{isTargetLiked ? 'Bỏ tim bài hát' : 'Tim bài hát'}</span>
              </button>

              {playlists.some((p) => Array.isArray(p.songIds) && p.songIds.includes(targetSong.id)) ? (
                <button
                  type="button"
                  onClick={() => {
                    openAddToPlaylistModal(targetSong);
                    setActiveMenuSongId(null);
                    setMenuPosition(null);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/10 text-left font-medium text-emerald-400 transition-colors cursor-pointer"
                  title="Bài hát đã có trong playlist"
                >
                  <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="text-emerald-400 font-semibold">Đã thêm vào playlist</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    openAddToPlaylistModal(targetSong);
                    setActiveMenuSongId(null);
                    setMenuPosition(null);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/10 text-left font-medium transition-colors cursor-pointer"
                >
                  <ListPlus className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
                  <span>Thêm vào playlist</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  openShareModal(targetSong);
                  setActiveMenuSongId(null);
                  setMenuPosition(null);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/10 text-left font-medium transition-colors cursor-pointer"
              >
                <Share2 className="w-4 h-4 text-cyan-400" />
                <span>Chia sẻ bài hát</span>
              </button>

              {isTargetPurchased && (
                <button
                  type="button"
                  onClick={() => {
                    openDownloadModal(targetSong);
                    setActiveMenuSongId(null);
                    setMenuPosition(null);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/10 text-left font-medium text-emerald-300 transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4 text-emerald-400" />
                  <span>Tải nhạc về (128/320)</span>
                </button>
              )}
            </div>,
            document.body
          );
        })()}

        {totalSongs > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-5 py-3.5 border-t border-white/[0.08] bg-white/[0.02] text-xs">
            <p className="text-white/55 tabular-nums">
              Hiển thị{' '}
              <span className="text-white/90 font-bold">
                {startIndex + 1}–{Math.min(startIndex + ITEMS_PER_PAGE, totalSongs)}
              </span>{' '}
              / <span className="text-white/90 font-bold">{totalSongs}</span> bài hát
              {totalPages > 1 ? ` · Trang ${safePage}/${totalPages}` : ''}
            </p>

            {totalPages > 1 && (
              <div className="flex items-center gap-1.5 flex-wrap justify-center">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handlePageChange(safePage - 1)}
                  disabled={safePage <= 1}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] text-white/80 hover:text-white disabled:opacity-35 disabled:pointer-events-none font-bold transition-all cursor-pointer"
                  title="Trang trước"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Trước</span>
                </button>

                {getPageNumbers().map((item, idx) =>
                  item === 'ellipsis' ? (
                    <span key={`ellipsis-${idx}`} className="px-1.5 text-white/40 font-bold select-none">
                      ...
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handlePageChange(item)}
                      style={item === safePage ? { backgroundColor: 'var(--color-accent)' } : undefined}
                      className={`min-w-[32px] h-8 px-2.5 rounded-xl font-bold tabular-nums transition-all cursor-pointer ${
                        item === safePage
                          ? 'text-white shadow-md ring-1 ring-white/20'
                          : 'bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] text-white/75 hover:text-white'
                      }`}
                    >
                      {item}
                    </button>
                  )
                )}

                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handlePageChange(safePage + 1)}
                  disabled={safePage >= totalPages}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.12] text-white/80 hover:text-white disabled:opacity-35 disabled:pointer-events-none font-bold transition-all cursor-pointer"
                  title="Trang sau"
                >
                  <span className="hidden md:inline">Sau</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
