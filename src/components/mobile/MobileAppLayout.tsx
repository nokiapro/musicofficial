import React, { useState, useRef, useEffect, Suspense, lazy } from 'react';
import {
  Monitor,
  Smartphone,
  Play,
  Pause,
  Heart,
  FileText,
  CheckCircle,
  Plus,
  Download,
  Share2,
  ListPlus,
  FolderPlus,
  Sparkles,
  Headphones,
  Crown,
  Trash2,
  MoreVertical,
  FolderHeart,
  Shuffle,
  X,
} from 'lucide-react';
import { useMusic } from '../../context/MusicContext';
import { buildAndroidIntentUrl, buildSongAppDeepLink, buildSongPermalinkUrl } from '../../utils/songPermalink';
import { MobileTopBar } from './MobileTopBar';
import { MobileBottomNav } from './MobileBottomNav';
import { MobileMiniPlayer } from './MobileMiniPlayer';
import { ArtistNames } from '../common/ArtistNames';
import { useAutoScrollToSong } from '../../hooks/useAutoScrollToSong';
import { useInfinitePagination } from '../../hooks/useInfinitePagination';
import { InfiniteListFooter } from '../common/InfiniteListFooter';
import { LazyModalSlot } from '../common/LazyModalSlot';
import { ScrollToTopButton } from '../common/ScrollToTopButton';
import { isSongInScheduledFreeListen } from '../../utils/freeListenUtils';

const MobileProfileView = lazy(() =>
  import('./MobileProfileView').then((m) => ({ default: m.MobileProfileView }))
);
const AdminPageView = lazy(() =>
  import('../admin/AdminPageView').then((m) => ({ default: m.AdminPageView }))
);
const MobileFullPlayerModal = lazy(() =>
  import('./MobileFullPlayerModal').then((m) => ({ default: m.MobileFullPlayerModal }))
);
const CuratedAlbumsView = lazy(() =>
  import('../albums/CuratedAlbumsView').then((m) => ({ default: m.CuratedAlbumsView }))
);
const PlaylistDetailView = lazy(() =>
  import('../playlist/PlaylistDetailView').then((m) => ({ default: m.PlaylistDetailView }))
);
const ArtistBioPageView = lazy(() =>
  import('../artists/ArtistBioPageView').then((m) => ({ default: m.ArtistBioPageView }))
);

const MobileTabFallback: React.FC = () => (
  <div className="py-16 flex items-center justify-center">
    <div className="w-7 h-7 rounded-full border-2 border-white/15 border-t-[var(--color-accent)] animate-spin" />
  </div>
);

export const MobileAppLayout: React.FC = () => {
  const {
    songs,
    currentSong,
    isPlaying,
    activeMobileTab,
    setActiveMobileTab,
    setViewMode,
    playSong,
    togglePlay,
    likedSongIds,
    toggleLike,
    isSongPurchased,
    setSelectedLrcSong,
    setSongToBuy,
    setIsDemoLimitModalOpen,
    userBalance,
    setIsTopUpModalOpen,
    openShareModal,
    openAddToPlaylistModal,
    downloadSong,
    openDownloadModal,
    playlists,
    siteSettings,
    selectedPlaylist,
    setSelectedPlaylist,
    createPlaylist,
    deletePlaylist,
    playPlaylist,
    preferredAudioFormat,
    setPreferredAudioFormat,
    currentUser,
    setIsLoginModalOpen,
    setPlaybackSource,
    searchQuery,
    theme,
    allSearchableSongs,
    exclusiveAlbums,
    playAlbumTrack,
    playCustomPool,
    playSongFromPool,
    isMobileFullPlayerOpen,
    selectedArtistName,
    openedViaPermalinkSong,
    dismissDeepLinkBanner,
  } = useMusic();
  const mobileMainRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (activeMobileTab === 'artists' || selectedArtistName) {
      if (mobileMainRef.current) {
        mobileMainRef.current.scrollTop = 0;
      }
    }
  }, [activeMobileTab, selectedArtistName]);

  const [librarySubTab, setLibrarySubTab] = useState<'liked' | 'playlists' | 'purchased'>('liked');
  const [discoverPricingFilter, setDiscoverPricingFilter] = useState<'all' | 'free' | 'paid'>('all');
  const [storePricingFilter, setStorePricingFilter] = useState<'all' | 'paid' | 'free' | 'owned'>('all');
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [isCreatingPl, setIsCreatingPl] = useState(false);
  const [activeMenuSongId, setActiveMenuSongId] = useState<string | null>(null);
  const [menuPositionMap, setMenuPositionMap] = useState<Record<string, 'down' | 'up'>>({});
  const [isPlayMenuOpen, setIsPlayMenuOpen] = useState(false);
  const [scrollTrigger, setScrollTrigger] = useState(0);
  const discoverListRef = useRef<HTMLDivElement | null>(null);
  const chartListRef = useRef<HTMLDivElement | null>(null);
  const likedListRef = useRef<HTMLDivElement | null>(null);
  const purchasedListRef = useRef<HTMLDivElement | null>(null);

  // Search filtering across all songs and album tracks (Requirement 3)
  const baseSearchPool = searchQuery.trim() ? (allSearchableSongs || songs) : songs;
  const filteredSongs = searchQuery.trim()
    ? baseSearchPool.filter(
        (s) =>
          s.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
          s.artists.toLowerCase().includes(searchQuery.toLowerCase()) ||
          (s.album ? s.album.toLowerCase().includes(searchQuery.toLowerCase()) : false)
      )
    : songs;

  const isFreeSong = (s: { price?: number; isAlbumTrack?: boolean }) =>
    !s.isAlbumTrack && (s.price ?? 0) <= 0;

  // Requirement 14: Hiển thị theo vần ABC ở mobile
  const allSortedDiscoverSongs = [...filteredSongs].sort((a, b) =>
    a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' })
  );

  const freeDiscoverCount = allSortedDiscoverSongs.filter((s) => isFreeSong(s)).length;
  const paidDiscoverList = allSortedDiscoverSongs.filter((s) => !isFreeSong(s));
  const paidDiscoverCount = paidDiscoverList.length;

  const sortedDiscoverSongs =
    discoverPricingFilter === 'free'
      ? allSortedDiscoverSongs.filter((s) => isFreeSong(s))
      : discoverPricingFilter === 'paid'
      ? paidDiscoverList
      : allSortedDiscoverSongs;

  const handlePlayInOrder = () => {
    const listToPlay = sortedDiscoverSongs.length > 0 ? sortedDiscoverSongs : songs;
    if (listToPlay.length === 0) return;
    playCustomPool(listToPlay, 'Danh sách bài hát', false, listToPlay[0]);
    setScrollTrigger((t) => t + 1);
    setIsPlayMenuOpen(false);
  };

  const handlePlayRandom = () => {
    const listToPlay = sortedDiscoverSongs.length > 0 ? sortedDiscoverSongs : songs;
    if (listToPlay.length === 0) return;
    playCustomPool(listToPlay, 'Danh sách bài hát', true);
    setScrollTrigger((t) => t + 1);
    setIsPlayMenuOpen(false);
  };

  const handleToggleSongMenu = (e: React.MouseEvent, songId: string) => {
    e.stopPropagation();
    if (activeMenuSongId === songId) {
      setActiveMenuSongId(null);
      return;
    }
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const dir = spaceBelow >= 240 ? 'down' : 'up';
    setMenuPositionMap((prev) => ({ ...prev, [songId]: dir }));
    setActiveMenuSongId(songId);
  };

  const totalSongs = allSortedDiscoverSongs.length;
  const purchasedCount = paidDiscoverList.filter((s) => isSongPurchased(s.id)).length;
  const unpurchasedCount = Math.max(0, paidDiscoverCount - purchasedCount);

  // Gộp tất cả bài hát từ catalog và album tuyển chọn (loại bỏ trùng ID) để bài hát đã tim luôn hiển thị trên mọi thiết bị
  const rawMobilePool = allSearchableSongs && allSearchableSongs.length > 0 ? allSearchableSongs : songs;
  const mobileLibraryPool = Array.from(new Map(rawMobilePool.map((s) => [s.id, s])).values());
  const likedSongs = mobileLibraryPool.filter((s) => likedSongIds.includes(s.id));
  const ownedSongs = songs.filter((s) => (s.price ?? 0) > 0 && isSongPurchased(s.id));

  const storeFreeSongs = songs.filter((s) => isFreeSong(s));
  const storePaidSongs = songs.filter((s) => !isFreeSong(s));
  const storeFilteredSongs = [...(
    storePricingFilter === 'free'
      ? storeFreeSongs
      : storePricingFilter === 'paid'
      ? storePaidSongs
      : storePricingFilter === 'owned'
      ? ownedSongs
      : songs
  )].sort((a, b) => a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' }));

  const userPlaylists = playlists.filter((p) => !p.userId || (currentUser && p.userId === currentUser.uid));
  const rankedSongs = [...songs].sort((a, b) => (b.playCount || 0) - (a.playCount || 0));

  const discoverPagination = useInfinitePagination(sortedDiscoverSongs, {
    pageSize: 10,
    resetKey: `mobile-discover-${discoverPricingFilter}-${searchQuery.trim()}`,
  });
  const storePagination = useInfinitePagination(storeFilteredSongs, {
    pageSize: 10,
    resetKey: `mobile-store-${activeMobileTab}-${storePricingFilter}`,
  });
  const chartPagination = useInfinitePagination(rankedSongs, {
    pageSize: 10,
    resetKey: `mobile-chart-${activeMobileTab}`,
  });
  const likedPagination = useInfinitePagination(likedSongs, {
    pageSize: 10,
    resetKey: `mobile-liked-${librarySubTab}`,
  });
  const playlistsPagination = useInfinitePagination(userPlaylists, {
    pageSize: 10,
    resetKey: `mobile-playlists-${activeMobileTab}-${librarySubTab}`,
  });
  const purchasedPagination = useInfinitePagination(ownedSongs, {
    pageSize: 10,
    resetKey: `mobile-purchased-${librarySubTab}`,
  });

  useAutoScrollToSong({
    containerRef: discoverListRef,
    songId: currentSong?.id,
    enabled: activeMobileTab === 'discover',
    viewKey: 'mobile-discover',
    paginatedList: sortedDiscoverSongs,
    pageSize: discoverPagination.pageSize,
    currentPage: discoverPagination.loadedPages,
    onPageChange: discoverPagination.ensurePage,
    cumulative: true,
    manualTrigger: scrollTrigger,
  });

  useAutoScrollToSong({
    containerRef: chartListRef,
    songId: currentSong?.id,
    enabled: activeMobileTab === 'chart',
    viewKey: 'mobile-chart',
    paginatedList: rankedSongs,
    pageSize: chartPagination.pageSize,
    currentPage: chartPagination.loadedPages,
    onPageChange: chartPagination.ensurePage,
    cumulative: true,
    manualTrigger: scrollTrigger,
  });

  useAutoScrollToSong({
    containerRef: likedListRef,
    songId: currentSong?.id,
    enabled: activeMobileTab === 'library' && librarySubTab === 'liked',
    viewKey: 'mobile-library-liked',
    paginatedList: likedSongs,
    pageSize: likedPagination.pageSize,
    currentPage: likedPagination.loadedPages,
    onPageChange: likedPagination.ensurePage,
    cumulative: true,
    manualTrigger: scrollTrigger,
  });

  useAutoScrollToSong({
    containerRef: purchasedListRef,
    songId: currentSong?.id,
    enabled: activeMobileTab === 'library' && librarySubTab === 'purchased' && Boolean(currentUser),
    viewKey: 'mobile-library-purchased',
    paginatedList: ownedSongs,
    pageSize: purchasedPagination.pageSize,
    currentPage: purchasedPagination.loadedPages,
    onPageChange: purchasedPagination.ensurePage,
    cumulative: true,
    manualTrigger: scrollTrigger,
  });



  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;
    await createPlaylist(newPlaylistName.trim());
    setNewPlaylistName('');
    setIsCreatingPl(false);
  };

  const renderTabContent = () => {
    switch (activeMobileTab) {
      case 'discover':
        return (
          <div className="space-y-3.5 px-3 pb-32 pt-2.5 select-none">
            {/* Header with song count, purchase statistics & circular Play button */}
            <div className="flex items-center justify-between pb-1 gap-2">
              <div className="min-w-0 flex-1">
                <h1 className="font-display text-lg font-extrabold text-[var(--text-primary)] tracking-tight truncate">
                  Danh Sách Bài Hát
                </h1>
                <p className="text-[11px] text-[var(--text-secondary)] truncate tabular-nums">
                  Tổng {totalSongs} bài · Miễn phí: <span className="text-cyan-400 font-bold">{freeDiscoverCount}</span> · Trả phí: <span className="text-amber-300 font-bold">{paidDiscoverCount}</span> (Đã mua: <span className="text-emerald-400 font-bold">{purchasedCount}</span>)
                </p>
              </div>

              {/* Circular Play button with Play Order / Random Dropdown safely right-aligned */}
              <div className="relative shrink-0">
                <button
                  onClick={() => setIsPlayMenuOpen(!isPlayMenuOpen)}
                  disabled={songs.length === 0}
                  className="accent-glow-btn w-10 h-10 rounded-full text-white flex items-center justify-center transition-transform active:scale-95 disabled:opacity-40 shrink-0 cursor-pointer"
                  title="Phát nhạc (Theo thứ tự hoặc Ngẫu nhiên)"
                >
                  <Play className="w-5 h-5 fill-current ml-0.5 text-white" />
                </button>

                {isPlayMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40 bg-transparent"
                      onClick={() => setIsPlayMenuOpen(false)}
                    />
                    <div
                      style={{ color: 'var(--text-primary)' }}
                      className="glass-panel absolute right-0 top-12 w-56 rounded-2xl shadow-2xl p-2 z-50 animate-in zoom-in-95 duration-150 space-y-1"
                    >
                      <button
                        onClick={handlePlayInOrder}
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-white/10 text-left transition-colors cursor-pointer"
                      >
                        <div className="w-7 h-7 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                          <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                        </div>
                        <div>
                          <p className="text-xs font-bold text-[var(--text-primary)]">Phát theo thứ tự</p>
                          <p className="text-[9px] text-[var(--text-secondary)]">Phát lần lượt từ bài đầu</p>
                        </div>
                      </button>

                      <button
                        onClick={handlePlayRandom}
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-white/10 text-left transition-colors cursor-pointer"
                      >
                        <div className="w-7 h-7 rounded-lg bg-purple-500/20 text-[#c273ed] flex items-center justify-center shrink-0">
                          <Shuffle className="w-3.5 h-3.5" />
                        </div>
                        <div>
                          <p className="text-xs font-bold text-[var(--text-primary)]">Phát ngẫu nhiên</p>
                          <p className="text-[9px] text-[var(--text-secondary)]">Xáo trộn bài hát ngẫu nhiên</p>
                        </div>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Filter Miễn phí / Trả phí */}
            <div className="grid grid-cols-3 p-1 bg-black/30 rounded-2xl border border-white/10 text-[11px] font-bold gap-1">
              <button
                onClick={() => setDiscoverPricingFilter('all')}
                style={discoverPricingFilter === 'all' ? { backgroundColor: 'var(--color-accent)' } : undefined}
                className={`py-1.5 rounded-xl text-center transition-all cursor-pointer ${
                  discoverPricingFilter === 'all' ? 'text-white shadow' : 'text-white/60 hover:text-white'
                }`}
              >
                Tất cả ({totalSongs})
              </button>
              <button
                onClick={() => setDiscoverPricingFilter('free')}
                className={`py-1.5 rounded-xl text-center transition-all cursor-pointer ${
                  discoverPricingFilter === 'free'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-cyan-300/80 hover:text-cyan-300'
                }`}
              >
                Miễn phí ({freeDiscoverCount})
              </button>
              <button
                onClick={() => setDiscoverPricingFilter('paid')}
                className={`py-1.5 rounded-xl text-center transition-all cursor-pointer ${
                  discoverPricingFilter === 'paid'
                    ? 'bg-amber-500 text-black shadow'
                    : 'text-amber-300/80 hover:text-amber-300'
                }`}
              >
                Trả phí ({paidDiscoverCount})
              </button>
            </div>

            {/* 128kbps & 320kbps Audio Format Switcher */}
            <div className="w-full">
              <div className="grid grid-cols-2 p-1 bg-black/30 rounded-2xl border border-white/10 text-xs shadow-sm w-full">
                <button
                  onClick={() => setPreferredAudioFormat('128')}
                  className={`py-2 rounded-xl font-bold transition-all text-center flex items-center justify-center cursor-pointer ${
                    preferredAudioFormat === '128'
                      ? 'bg-blue-600 text-white shadow-md ring-1 ring-blue-400/40'
                      : 'text-white/60 hover:text-white'
                  }`}
                  title="Phát tất cả các bài hát ở định dạng MP3 128kbps"
                >
                  <span>128kbps</span>
                </button>
                <button
                  onClick={() => setPreferredAudioFormat('320')}
                  className={`py-2 rounded-xl font-bold transition-all text-center flex items-center justify-center cursor-pointer ${
                    preferredAudioFormat === '320'
                      ? 'bg-amber-600 text-white shadow-md ring-1 ring-amber-400/40'
                      : 'text-white/60 hover:text-white'
                  }`}
                  title="Phát tất cả các bài hát ở định dạng MP3 320kbps chất lượng cao"
                >
                  <span>320kbps</span>
                </button>
              </div>
            </div>

            {/* Invisible backdrop when 3-dots popover is open */}
            {activeMenuSongId && (
              <div
                className="fixed inset-0 z-30 bg-transparent"
                onClick={() => setActiveMenuSongId(null)}
              />
            )}

            {/* Songs List */}
            <div ref={discoverListRef} className="space-y-2">
              {discoverPagination.visibleItems.map((song, idx) => {
                const isCurrent = currentSong ? currentSong.id === song.id : false;
                const isFree = isFreeSong(song);
                const isPurchased = !isFree && isSongPurchased(song.id);
                const hasDownloadAccess = isFree || isPurchased;
                const isLiked = likedSongIds.includes(song.id);

                return (
                  <div
                    key={song.id}
                    data-song-id={song.id}
                    onClick={() => {
                      if (song.isAlbumTrack) {
                        const found = exclusiveAlbums.find((a) => a.id === song.albumId || a.title === song.album);
                        if (found) playAlbumTrack(song as any, found);
                        else playSong(song);
                      } else {
                        if (isCurrent) {
                          setPlaybackSource('Danh sách bài hát');
                          togglePlay();
                        } else {
                          playSongFromPool(song, sortedDiscoverSongs, 'Danh sách bài hát');
                        }
                      }
                    }}
                    style={
                      isCurrent
                        ? {
                            backgroundColor: 'color-mix(in srgb, var(--color-accent) 18%, transparent)',
                            borderColor: 'color-mix(in srgb, var(--color-accent) 45%, transparent)',
                          }
                        : undefined
                    }
                    className={`relative p-2.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-2.5 ${
                      isCurrent
                        ? 'shadow-md'
                        : 'bg-white/[0.04] border-white/[0.06] active:bg-white/10'
                    }`}
                  >
                    {/* Left Info: STT, Cover, Title, Artist */}
                    <div className="flex items-center gap-2.5 truncate flex-1 min-w-0">
                      <span className="w-6 text-center text-xs font-bold text-white/45 font-mono tabular-nums shrink-0">
                        {(idx + 1).toString().padStart(2, '0')}
                      </span>

                      <div className="relative w-11 h-11 rounded-lg overflow-hidden shrink-0 shadow-sm border border-white/10 bg-zinc-900">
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
                          {isCurrent && isPlaying ? (
                            <Pause className="w-4 h-4 text-white fill-current" />
                          ) : (
                            <Play className="w-4 h-4 text-white fill-current ml-0.5" />
                          )}
                        </div>
                      </div>

                      <div className="truncate flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p
                            style={isCurrent ? { color: 'var(--color-accent)' } : undefined}
                            className={`text-xs font-bold truncate ${isCurrent ? '' : 'text-white'}`}
                          >
                            {song.title}
                          </p>
                          {!song.isAlbumTrack && (
                            isFree ? (
                              <span className="shrink-0 px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30 text-[9px] font-extrabold text-cyan-300">
                                Miễn phí
                              </span>
                            ) : isPurchased ? (
                              <span className="shrink-0 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[9px] font-extrabold text-emerald-300">
                                Đã mua
                              </span>
                            ) : isSongInScheduledFreeListen(song) ? (
                              <span className="shrink-0 px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/35 text-[9px] font-extrabold text-cyan-300">
                                Nghe Free
                              </span>
                            ) : null
                          )}
                        </div>
                        <div className="text-[10px] text-white/60 truncate mt-0.5">
                          <ArtistNames artists={song.artists} linkClassName="text-white/60 hover:text-white transition-colors" />
                        </div>
                      </div>
                    </div>

                    {/* Right: 3-dots Menu Button */}
                    <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={(e) => handleToggleSongMenu(e, song.id)}
                        style={activeMenuSongId === song.id ? { backgroundColor: 'var(--color-accent)' } : undefined}
                        className={`p-1.5 rounded-xl transition-all cursor-pointer ${
                          activeMenuSongId === song.id
                            ? 'text-white shadow-md'
                            : 'hover:bg-white/10 text-white/60 hover:text-white'
                        }`}
                        title="Tùy chọn bài hát"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>

                      {/* 3-dots Popup Dropdown Menu */}
                      {activeMenuSongId === song.id && (
                        <>
                          <div
                            className="fixed inset-0 z-30 bg-transparent"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveMenuSongId(null);
                            }}
                          />
                          <div
                            style={{ color: 'var(--text-primary)' }}
                            className={`glass-panel absolute right-0 ${
                              menuPositionMap[song.id] === 'up'
                                ? 'bottom-9 origin-bottom-right'
                                : 'top-9 origin-top-right'
                            } w-48 rounded-2xl shadow-2xl p-1.5 z-40 text-xs space-y-0.5 animate-in fade-in zoom-in-95 duration-150`}
                          >
                            {/* 1. Yêu thích (Tim) */}
                            <button
                              onClick={() => {
                                toggleLike(song.id);
                                setActiveMenuSongId(null);
                              }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/10 text-left transition-colors cursor-pointer"
                            >
                              <Heart className={`w-3.5 h-3.5 ${isLiked ? 'text-red-500 fill-red-500' : 'text-white/70'}`} />
                              <span>{isLiked ? 'Đã yêu thích' : 'Yêu thích bài hát'}</span>
                            </button>

                            {/* 2. Xem lời bài hát (LRC) */}
                            <button
                              onClick={() => {
                                setSelectedLrcSong(song);
                                setActiveMenuSongId(null);
                              }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/10 text-left transition-colors cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5 text-[#c273ed]" />
                              <span>Xem lời bài hát (LRC)</span>
                            </button>

                            {/* 3. Thêm vào playlist / Đã thêm vào playlist (Requirement 6) */}
                            {playlists.some((pl) => Array.isArray(pl.songIds) && pl.songIds.includes(song.id)) ? (
                              <button
                                onClick={() => {
                                  openAddToPlaylistModal(song);
                                  setActiveMenuSongId(null);
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/10 text-left transition-colors text-emerald-400 group cursor-pointer"
                                title="Bài hát đã có trong danh sách phát"
                              >
                                <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                <span className="font-semibold text-emerald-400">Đã thêm vào playlist</span>
                              </button>
                            ) : (
                              <button
                                onClick={() => {
                                  openAddToPlaylistModal(song);
                                  setActiveMenuSongId(null);
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/10 text-left transition-colors cursor-pointer"
                              >
                                <ListPlus className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                                <span>Thêm vào playlist</span>
                              </button>
                            )}

                            {/* 4. Chia sẻ link bài hát */}
                            <button
                              onClick={() => {
                                openShareModal(song);
                                setActiveMenuSongId(null);
                              }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/10 text-left transition-colors cursor-pointer"
                            >
                              <Share2 className="w-3.5 h-3.5 text-cyan-400" />
                              <span>Chia sẻ link bài hát</span>
                            </button>

                            {/* 5. Tải bài hát về máy */}
                            <button
                              onClick={() => {
                                setActiveMenuSongId(null);
                                if (hasDownloadAccess) {
                                  openDownloadModal(song);
                                } else {
                                  setSongToBuy(song);
                                  setIsDemoLimitModalOpen(true);
                                }
                              }}
                              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/10 text-left transition-colors cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5 text-emerald-400" />
                              <span>
                                {isFree
                                  ? 'Tải miễn phí về máy'
                                  : isPurchased
                                  ? 'Tải bài hát về máy'
                                  : 'Mua & Tải bài hát'}
                              </span>
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="glass-panel rounded-2xl overflow-hidden">
              <InfiniteListFooter
                sentinelRef={discoverPagination.sentinelRef}
                visibleCount={discoverPagination.visibleCount}
                totalItems={discoverPagination.totalItems}
                loadedPages={discoverPagination.loadedPages}
                totalPages={discoverPagination.totalPages}
                hasMore={discoverPagination.hasMore}
                nextBatchSize={discoverPagination.nextBatchSize}
                onLoadMore={discoverPagination.loadMore}
                itemLabel="bài hát"
                compact
              />
            </div>
          </div>
        );

      case 'store':
        return (
          <div className="space-y-3 px-3 pb-32 pt-2.5 select-none">
            {/* Filter pills for Store: Tất cả / Trả phí / Miễn phí / Đã mua */}
            <div className="flex items-center p-1 bg-black/30 border border-white/10 rounded-xl gap-1 overflow-x-auto no-scrollbar text-[11px] font-bold">
              <button
                onClick={() => setStorePricingFilter('all')}
                style={storePricingFilter === 'all' ? { backgroundColor: 'var(--color-accent)' } : undefined}
                className={`px-3 py-1.5 rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                  storePricingFilter === 'all' ? 'text-white shadow' : 'text-white/60 hover:text-white'
                }`}
              >
                Tất cả ({songs.length})
              </button>
              <button
                onClick={() => setStorePricingFilter('paid')}
                className={`px-3 py-1.5 rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                  storePricingFilter === 'paid'
                    ? 'bg-amber-500 text-black shadow'
                    : 'text-amber-300/80 hover:text-amber-300'
                }`}
              >
                Trả phí ({storePaidSongs.length})
              </button>
              <button
                onClick={() => setStorePricingFilter('free')}
                className={`px-3 py-1.5 rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                  storePricingFilter === 'free'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-cyan-300/80 hover:text-cyan-300'
                }`}
              >
                Miễn phí ({storeFreeSongs.length})
              </button>
              <button
                onClick={() => setStorePricingFilter('owned')}
                className={`px-3 py-1.5 rounded-lg whitespace-nowrap transition-all cursor-pointer ${
                  storePricingFilter === 'owned'
                    ? 'bg-emerald-500/30 text-emerald-200 border border-emerald-400/40 shadow'
                    : 'text-emerald-300/75 hover:text-emerald-300'
                }`}
              >
                Đã mua ({ownedSongs.length})
              </button>
            </div>

            {/* Songs in Store */}
            <div className="space-y-2">
              {storePagination.visibleItems.map((song) => {
                const isFree = isFreeSong(song);
                const isPurchased = !isFree && isSongPurchased(song.id);
                const hasDownloadAccess = isFree || isPurchased;
                return (
                  <div
                    key={song.id}
                    className="glass-panel p-3.5 rounded-2xl flex items-center justify-between gap-2.5"
                  >
                    <div className="truncate flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-white truncate">{song.title}</span>
                        <span className="text-[9px] px-1.5 py-0.2 rounded font-mono font-bold bg-white/10 text-white/80 shrink-0">
                          {song.audioFormat === '320' ? '320k' : '128k'}
                        </span>
                      </div>
                      <div className="text-[10px] text-white/55 truncate mt-0.5">
                        <ArtistNames artists={song.artists} linkClassName="text-white/55 hover:text-white transition-colors" />
                      </div>
                      <p className="text-xs font-bold text-amber-400 mt-1 whitespace-nowrap">
                        {isFree ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 text-[10px] font-extrabold whitespace-nowrap">
                            MIỄN PHÍ · 0 đ
                          </span>
                        ) : isPurchased ? (
                          <span className="text-emerald-400 font-extrabold whitespace-nowrap">ĐÃ SỞ HỮU</span>
                        ) : (
                          <span className="whitespace-nowrap font-mono tabular-nums">
                            {(song.price ?? 20000).toLocaleString('vi-VN')}&nbsp;đ
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="shrink-0 flex items-center gap-1.5">
                      {hasDownloadAccess ? (
                        <button
                          onClick={() => openDownloadModal(song)}
                          className="p-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow flex items-center justify-center transition-colors cursor-pointer"
                          title={isFree ? 'Tải bài hát miễn phí' : 'Tải bài hát'}
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            setSongToBuy(song);
                            setIsDemoLimitModalOpen(true);
                          }}
                          className="accent-glow-btn px-3.5 py-1.5 rounded-full text-white text-xs font-bold active:scale-95 transition-all cursor-pointer"
                        >
                          Mua ngay
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="glass-panel rounded-2xl overflow-hidden">
              <InfiniteListFooter
                sentinelRef={storePagination.sentinelRef}
                visibleCount={storePagination.visibleCount}
                totalItems={storePagination.totalItems}
                loadedPages={storePagination.loadedPages}
                totalPages={storePagination.totalPages}
                hasMore={storePagination.hasMore}
                nextBatchSize={storePagination.nextBatchSize}
                onLoadMore={storePagination.loadMore}
                itemLabel="bài hát"
                compact
              />
            </div>
          </div>
        );

      case 'chart': {
        return (
          <div className="space-y-3 px-3 pb-32 pt-2.5 select-none">
            <div className="flex items-center justify-between pb-1">
              <div>
                <h1 className="font-display text-lg font-black text-white tracking-tight flex items-center gap-1.5">
                  <span
                    style={{
                      backgroundImage: 'linear-gradient(90deg, var(--color-accent), #22d3ee)',
                    }}
                    className="bg-clip-text text-transparent"
                  >
                    #xuankenchart
                  </span>
                </h1>
                <p className="text-[11px] text-white/55">Xếp hạng bài hát nghe nhiều nhất thời gian thực</p>
              </div>
            </div>

            <div ref={chartListRef} className="space-y-2">
              {chartPagination.visibleItems.map((song, i) => {
                const rank = i + 1;
                const isCurrent = currentSong?.id === song.id;
                return (
                  <div
                    key={song.id}
                    data-song-id={song.id}
                    onClick={() => {
                      setPlaybackSource('#xuankenchart');
                      playSong(song);
                    }}
                    style={
                      isCurrent
                        ? {
                            backgroundColor: 'color-mix(in srgb, var(--color-accent) 18%, transparent)',
                            borderColor: 'color-mix(in srgb, var(--color-accent) 45%, transparent)',
                          }
                        : undefined
                    }
                    className={`flex items-center justify-between p-2.5 rounded-2xl border transition-all cursor-pointer ${
                      isCurrent
                        ? 'shadow'
                        : 'bg-white/[0.04] border-white/[0.06] active:bg-white/10'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 truncate min-w-0 flex-1">
                      <div className={`w-7 h-7 rounded-lg border flex items-center justify-center font-black text-xs shrink-0 font-mono tabular-nums ${
                        rank === 1
                          ? 'border-amber-400/50 text-amber-300 bg-amber-500/15'
                          : rank === 2
                          ? 'border-sky-400/50 text-sky-300 bg-sky-500/15'
                          : rank === 3
                          ? 'border-rose-400/50 text-rose-300 bg-rose-500/15'
                          : 'border-transparent text-white/45'
                      }`}>
                        {rank === 1 ? <Crown className="w-3.5 h-3.5 fill-amber-400 text-amber-400" /> : rank}
                      </div>

                      <div className="relative w-9 h-9 rounded-lg overflow-hidden shrink-0 border border-white/10 bg-zinc-900">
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
                          className={`w-full h-full bg-gradient-to-tr ${song.coverGradient || 'from-purple-600 to-indigo-800'} flex items-center justify-center text-[10px] font-bold text-white/50 ${
                            song.coverImage ? 'absolute inset-0 -z-10' : ''
                          }`}
                        >
                          XK
                        </div>
                      </div>

                      <div className="truncate">
                        <p
                          style={isCurrent ? { color: 'var(--color-accent)' } : undefined}
                          className={`text-xs font-bold truncate ${isCurrent ? '' : 'text-white'}`}
                        >
                          {song.title}
                        </p>
                        <div className="text-[10px] text-white/55 truncate">
                          <ArtistNames artists={song.artists} linkClassName="text-white/55 hover:text-white transition-colors" />
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <span className="text-[10px] font-mono tabular-nums font-bold text-emerald-400 flex items-center gap-0.5">
                        <Headphones className="w-3 h-3 text-emerald-400/75" />
                        {(song.playCount || 0).toLocaleString('vi-VN')}
                      </span>

                      <button
                        onClick={() => openShareModal(song)}
                        className="p-1 text-white/45 hover:text-white cursor-pointer"
                        title="Chia sẻ link bài hát"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="glass-panel rounded-2xl overflow-hidden">
              <InfiniteListFooter
                sentinelRef={chartPagination.sentinelRef}
                visibleCount={chartPagination.visibleCount}
                totalItems={chartPagination.totalItems}
                loadedPages={chartPagination.loadedPages}
                totalPages={chartPagination.totalPages}
                hasMore={chartPagination.hasMore}
                nextBatchSize={chartPagination.nextBatchSize}
                onLoadMore={chartPagination.loadMore}
                itemLabel="bài hát"
                compact
              />
            </div>
          </div>
        );
      }

      case 'library': {
        return (
          <div className="space-y-3 px-3 pb-32 pt-2.5 select-none">
            {/* Sub-tabs: Yêu thích, Playlists, Đã mua */}
            <div className="flex items-center p-1 bg-black/30 border border-white/10 rounded-xl gap-1 overflow-x-auto no-scrollbar text-xs">
              <button
                onClick={() => setLibrarySubTab('liked')}
                style={librarySubTab === 'liked' ? { backgroundColor: 'var(--color-accent)' } : undefined}
                className={`flex-1 py-1.5 px-2.5 rounded-lg font-bold transition-all whitespace-nowrap text-center cursor-pointer tabular-nums ${
                  librarySubTab === 'liked'
                    ? 'text-white shadow'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                Yêu thích ({likedSongs.length})
              </button>
              <button
                onClick={() => {
                  setLibrarySubTab('playlists');
                  setSelectedPlaylist(null);
                }}
                style={librarySubTab === 'playlists' ? { backgroundColor: 'var(--color-accent)' } : undefined}
                className={`flex-1 py-1.5 px-2.5 rounded-lg font-bold transition-all whitespace-nowrap text-center cursor-pointer tabular-nums ${
                  librarySubTab === 'playlists'
                    ? 'text-white shadow'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                Playlists ({userPlaylists.length})
              </button>
              <button
                onClick={() => setLibrarySubTab('purchased')}
                style={librarySubTab === 'purchased' ? { backgroundColor: 'var(--color-accent)' } : undefined}
                className={`flex-1 py-1.5 px-2.5 rounded-lg font-bold transition-all whitespace-nowrap text-center cursor-pointer tabular-nums ${
                  librarySubTab === 'purchased'
                    ? 'text-white shadow'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                Đã mua ({ownedSongs.length})
              </button>
            </div>

            {/* Subtab 1: Yêu thích */}
            {librarySubTab === 'liked' && (
              <div ref={likedListRef} className="space-y-2">
                {!currentUser && likedSongs.length > 0 && (
                  <div className="glass-panel p-3 rounded-xl text-[11px] text-white/85 flex items-center justify-between gap-2">
                    <span>Đăng nhập để đồng bộ bài hát yêu thích sang thiết bị khác.</span>
                    <button
                      onClick={() => setIsLoginModalOpen(true)}
                      className="accent-glow-btn px-2.5 py-1 rounded-lg text-white font-bold text-[10px] shrink-0 cursor-pointer"
                    >
                      Đăng nhập
                    </button>
                  </div>
                )}

                {likedSongs.length === 0 ? (
                  <div className="glass-panel py-12 text-center text-white/50 text-xs rounded-2xl">
                    Chưa có bài hát yêu thích. Hãy bấm icon tim để lưu bài hát!
                  </div>
                ) : (
                  likedPagination.visibleItems.map((song) => {
                    const isCurrent = currentSong?.id === song.id;
                    return (
                    <div
                      key={song.id}
                      data-song-id={song.id}
                      onClick={() => {
                        setPlaybackSource('Thư viện cá nhân');
                        playSong(song);
                      }}
                      style={
                        isCurrent
                          ? {
                              backgroundColor: 'color-mix(in srgb, var(--color-accent) 18%, transparent)',
                              borderColor: 'color-mix(in srgb, var(--color-accent) 45%, transparent)',
                            }
                          : undefined
                      }
                      className={`flex items-center justify-between p-2.5 rounded-xl border active:bg-white/10 cursor-pointer gap-2.5 transition-all ${
                        isCurrent
                          ? 'shadow'
                          : 'bg-white/[0.04] border-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1 truncate">
                        <div className="relative w-10 h-10 rounded-lg overflow-hidden shrink-0 border border-white/10 shadow bg-zinc-900">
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
                            className={`w-full h-full bg-gradient-to-tr ${song.coverGradient || 'from-purple-600 to-indigo-800'} flex items-center justify-center text-[10px] font-bold text-white/60 ${
                              song.coverImage ? 'absolute inset-0 -z-10' : ''
                            }`}
                          >
                            XK
                          </div>
                        </div>
                        <div className="truncate">
                          <p style={isCurrent ? { color: 'var(--color-accent)' } : undefined} className="text-xs font-bold text-white truncate">{song.title}</p>
                          <div className="text-[10px] text-white/55 truncate mt-0.5">
                            <ArtistNames artists={song.artists} linkClassName="text-white/55 hover:text-white transition-colors" />
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => openShareModal(song)}
                          className="p-1 text-white/45 hover:text-white cursor-pointer"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => toggleLike(song.id)} className="p-1 text-rose-500 cursor-pointer">
                          <Heart className="w-4 h-4 fill-rose-500" />
                        </button>
                      </div>
                    </div>
                    );
                  })
                )}

                <div className="glass-panel rounded-2xl overflow-hidden">
                  <InfiniteListFooter
                    sentinelRef={likedPagination.sentinelRef}
                    visibleCount={likedPagination.visibleCount}
                    totalItems={likedPagination.totalItems}
                    loadedPages={likedPagination.loadedPages}
                    totalPages={likedPagination.totalPages}
                    hasMore={likedPagination.hasMore}
                    nextBatchSize={likedPagination.nextBatchSize}
                    onLoadMore={likedPagination.loadMore}
                    itemLabel="bài hát"
                    compact
                  />
                </div>
              </div>
            )}

            {/* Subtab 2: Custom Playlists */}
            {librarySubTab === 'playlists' && !currentUser && (
              <div className="glass-panel py-12 px-4 flex flex-col items-center justify-center text-center select-none rounded-2xl">
                <FolderPlus style={{ color: 'var(--color-accent)' }} className="w-8 h-8 mb-2" />
                <p className="font-display text-sm font-bold text-white mb-1">Playlist Cá Nhân</p>
                <p className="text-xs text-white/55 max-w-xs mb-3">Đăng nhập để tạo và lưu danh sách bài hát yêu thích.</p>
                <button
                  onClick={() => setIsLoginModalOpen(true)}
                  className="accent-glow-btn px-4 py-1.5 rounded-full text-white font-bold text-xs cursor-pointer active:scale-95"
                >
                  Đăng Nhập Ngay
                </button>
              </div>
            )}

            {librarySubTab === 'playlists' && currentUser && selectedPlaylist && (
              <PlaylistDetailView playlist={selectedPlaylist} onBack={() => setSelectedPlaylist(null)} />
            )}

            {librarySubTab === 'playlists' && currentUser && !selectedPlaylist && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white/70 uppercase tracking-wider">Danh sách phát cá nhân</span>
                  <button
                    onClick={() => setIsCreatingPl(true)}
                    className="accent-glow-btn px-3.5 py-1.5 rounded-full text-white font-bold text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    <span>+ Tạo mới</span>
                  </button>
                </div>

                {isCreatingPl && (
                  <form onSubmit={handleCreatePlaylist} className="glass-panel p-3.5 rounded-2xl space-y-2.5">
                    <input
                      type="text"
                      required
                      value={newPlaylistName}
                      onChange={(e) => setNewPlaylistName(e.target.value)}
                      placeholder="Nhập tên playlist mới..."
                      className="w-full bg-black/40 border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[var(--color-accent)]"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setIsCreatingPl(false)}
                        className="px-3 py-1 text-xs text-white/60 cursor-pointer"
                      >
                        Hủy
                      </button>
                      <button
                        type="submit"
                        className="accent-glow-btn px-4 py-1 rounded-xl text-white font-bold text-xs cursor-pointer"
                      >
                        Tạo
                      </button>
                    </div>
                  </form>
                )}

                {userPlaylists.length === 0 ? (
                  <div className="glass-panel py-12 text-center text-white/50 text-xs rounded-2xl">
                    Chưa có playlist nào. Hãy bấm "+ Tạo mới" để tạo danh sách phát riêng!
                  </div>
                ) : (
                  playlistsPagination.visibleItems.map((pl) => (
                    <div
                      key={pl.id}
                      className="glass-panel p-3.5 rounded-2xl flex items-center justify-between gap-2"
                    >
                      <div
                        className="truncate min-w-0 flex-1 cursor-pointer active:opacity-70"
                        onClick={() => setSelectedPlaylist(pl)}
                        title="Xem danh sách bài hát trong playlist"
                      >
                        <h4 className="font-display text-xs font-bold text-white truncate">{pl.name}</h4>
                        <p className="text-[10px] text-white/55 tabular-nums">{Array.isArray(pl.songIds) ? pl.songIds.length : 0} bài hát · Chạm để xem</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => playPlaylist(pl, 'order')}
                          disabled={!Array.isArray(pl.songIds) || pl.songIds.length === 0}
                          className="accent-glow-btn px-2.5 py-1 rounded-lg text-white font-bold text-[10px] flex items-center gap-1 disabled:opacity-30 active:scale-95 transition-all cursor-pointer"
                          title="Phát theo thứ tự"
                        >
                          <Play className="w-3 h-3 fill-current ml-0.5" />
                          <span>Thứ tự</span>
                        </button>
                        <button
                          onClick={() => playPlaylist(pl, 'shuffle')}
                          disabled={!Array.isArray(pl.songIds) || pl.songIds.length === 0}
                          className="px-2.5 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] border border-white/15 text-white font-bold text-[10px] flex items-center gap-1 disabled:opacity-30 active:scale-95 transition-all cursor-pointer"
                          title="Phát ngẫu nhiên"
                        >
                          <Shuffle className="w-3 h-3" />
                          <span>Random</span>
                        </button>
                        <button
                          onClick={() => deletePlaylist(pl.id)}
                          className="p-1 text-white/45 hover:text-red-400 cursor-pointer"
                          title="Xóa playlist"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
                <div className="glass-panel rounded-2xl overflow-hidden">
                  <InfiniteListFooter
                    sentinelRef={playlistsPagination.sentinelRef}
                    visibleCount={playlistsPagination.visibleCount}
                    totalItems={playlistsPagination.totalItems}
                    loadedPages={playlistsPagination.loadedPages}
                    totalPages={playlistsPagination.totalPages}
                    hasMore={playlistsPagination.hasMore}
                    nextBatchSize={playlistsPagination.nextBatchSize}
                    onLoadMore={playlistsPagination.loadMore}
                    itemLabel="playlist"
                    compact
                  />
                </div>
              </div>
            )}

            {/* Subtab 3: Đã mua (Download 128/320kbps) */}
            {librarySubTab === 'purchased' && !currentUser && (
              <div className="glass-panel py-12 px-4 flex flex-col items-center justify-center text-center select-none rounded-2xl">
                <FolderHeart className="w-8 h-8 text-emerald-400 mb-2" />
                <p className="font-display text-sm font-bold text-white mb-1">Kho Nhạc Bản Quyền</p>
                <p className="text-xs text-white/55 max-w-xs mb-3">Đăng nhập tài khoản để xem các bài hát đã mua của bạn.</p>
                <button
                  onClick={() => setIsLoginModalOpen(true)}
                  className="px-4 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow cursor-pointer active:scale-95"
                >
                  Đăng Nhập Ngay
                </button>
              </div>
            )}

            {librarySubTab === 'purchased' && currentUser && (
              <div ref={purchasedListRef} className="space-y-2">
                {ownedSongs.length === 0 ? (
                  <div className="glass-panel py-12 text-center text-white/50 text-xs rounded-2xl">
                    Chưa có bài hát bản quyền nào được mua.
                  </div>
                ) : (
                  purchasedPagination.visibleItems.map((song) => {
                    const isCurrent = currentSong?.id === song.id;
                    return (
                    <div
                      key={song.id}
                      data-song-id={song.id}
                      onClick={() => {
                        setPlaybackSource('Thư viện cá nhân');
                        playSong(song);
                      }}
                      style={
                        isCurrent
                          ? {
                              backgroundColor: 'color-mix(in srgb, var(--color-accent) 18%, transparent)',
                              borderColor: 'color-mix(in srgb, var(--color-accent) 45%, transparent)',
                            }
                          : undefined
                      }
                      className={`flex items-center justify-between p-2.5 rounded-2xl border cursor-pointer gap-2.5 transition-all ${
                        isCurrent
                          ? 'shadow'
                          : 'bg-white/[0.04] border-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1 truncate">
                        <div className="relative w-10 h-10 rounded-lg overflow-hidden shrink-0 border border-white/10 shadow bg-zinc-900">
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
                            className={`w-full h-full bg-gradient-to-tr ${song.coverGradient || 'from-purple-600 to-indigo-800'} flex items-center justify-center text-[10px] font-bold text-white/60 ${
                              song.coverImage ? 'absolute inset-0 -z-10' : ''
                            }`}
                          >
                            XK
                          </div>
                        </div>
                        <div className="truncate">
                          <p style={isCurrent ? { color: 'var(--color-accent)' } : undefined} className="text-xs font-bold text-white truncate">{song.title}</p>
                          <div className="text-[10px] text-white/55 truncate mt-0.5">
                            <ArtistNames artists={song.artists} linkClassName="text-white/55 hover:text-white transition-colors" />
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                          {song.audioFormat === '320' ? '320k' : '128k'} Full
                        </span>
                        <button
                          onClick={() => downloadSong(song, song.audioFormat)}
                          className="p-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs flex items-center justify-center shadow transition-colors cursor-pointer"
                          title="Tải về máy"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    );
                  })
                )}

                <div className="glass-panel rounded-2xl overflow-hidden">
                  <InfiniteListFooter
                    sentinelRef={purchasedPagination.sentinelRef}
                    visibleCount={purchasedPagination.visibleCount}
                    totalItems={purchasedPagination.totalItems}
                    loadedPages={purchasedPagination.loadedPages}
                    totalPages={purchasedPagination.totalPages}
                    hasMore={purchasedPagination.hasMore}
                    nextBatchSize={purchasedPagination.nextBatchSize}
                    onLoadMore={purchasedPagination.loadMore}
                    itemLabel="bài hát"
                    compact
                  />
                </div>
              </div>
            )}
          </div>
        );
      }

      case 'admin':
        return (
          <div className="pb-32 px-3 pt-3 max-w-6xl mx-auto">
            <AdminPageView />
          </div>
        );

      case 'albums':
        return (
          <div className="space-y-3 px-3 pb-32 pt-2 select-none">
            <CuratedAlbumsView />
          </div>
        );

      case 'artists':
        return (
          <div className="space-y-3 px-3 pb-32 pt-2 select-none">
            <ArtistBioPageView />
          </div>
        );

      case 'profile':
        return <MobileProfileView />;

      default:
        return null;
    }
  };

  return (
    <div
      data-theme={theme}
      className="h-[100dvh] w-full text-[var(--text-primary)] flex flex-col items-center justify-start sm:py-4 transition-colors duration-300 overflow-hidden"
      style={{ backgroundColor: 'var(--bg-primary)', color: 'var(--text-primary)' }}
    >
      {/* Top Banner on Desktop when viewing Mobile App mode */}
      <div
        className="hidden sm:flex items-center justify-between w-full max-w-[460px] px-4 py-2 mb-2 rounded-xl glass-panel text-xs text-[var(--text-primary)] shrink-0"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Smartphone style={{ color: 'var(--color-accent)' }} className="w-4 h-4 shrink-0" />
          <span className="font-semibold truncate">
            {siteSettings?.siteName ? `${siteSettings.siteName} - Giao diện Mobile App` : 'Giao diện Mobile App'}
          </span>
        </div>
        <button
          onClick={() => setViewMode('pc')}
          className="accent-glow-btn flex items-center gap-1.5 px-3 py-1 text-white rounded-lg font-medium transition-all cursor-pointer"
        >
          <Monitor className="w-3.5 h-3.5" />
          <span>Về Web PC</span>
        </button>
      </div>

      {/* Phone Frame on Desktop or Edge-to-Edge on Mobile Phone */}
      <div
        data-theme={theme}
        className="w-full h-full sm:max-w-[460px] sm:h-[860px] sm:max-h-[92vh] sm:rounded-[44px] sm:border-[8px] sm:border-zinc-800 sm:ring-1 sm:ring-white/20 sm:shadow-[0_25px_60px_-15px_rgba(0,0,0,0.9)] flex flex-col relative overflow-hidden transition-colors duration-200"
        style={{ backgroundColor: 'var(--bg-primary)', color: 'var(--text-primary)' }}
      >
        {/* Dynamic Island / Notch on Desktop Mockup */}
        <div className="hidden sm:flex justify-center pt-2 pb-1 bg-[var(--bg-header)]">
          <div className="w-24 h-4 bg-black rounded-full border border-zinc-800" />
        </div>

        {/* Mobile App Header */}
        <MobileTopBar />

        {/* Smart "Open in App" Banner when landing on Mobile via shared song permalink */}
        {openedViaPermalinkSong && (
          <div className="px-3 py-2 bg-gradient-to-r from-[#9b4de0]/30 via-[#6d28d9]/25 to-emerald-500/20 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <div className="w-7 h-7 rounded-lg bg-[#9b4de0]/30 border border-white/15 flex items-center justify-center shrink-0 overflow-hidden">
                {openedViaPermalinkSong.coverImage ? (
                  <img
                    src={openedViaPermalinkSong.coverImage}
                    alt={openedViaPermalinkSong.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Smartphone className="w-3.5 h-3.5 text-purple-300" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-white truncate">
                  {openedViaPermalinkSong.title}
                </p>
                <p className="text-[9px] text-white/65 truncate">
                  Đã cài App? Mở nghe trực tiếp trên ứng dụng
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <a
                href={
                  typeof navigator !== 'undefined' &&
                  /Android/i.test(navigator.userAgent || '')
                    ? buildAndroidIntentUrl(openedViaPermalinkSong, {
                        customScheme: siteSettings?.appCustomScheme,
                        androidPackageName: siteSettings?.androidPackageName,
                        fallbackWebUrl: buildSongPermalinkUrl(
                          typeof window !== 'undefined' ? window.location.origin : '',
                          openedViaPermalinkSong
                        ),
                      })
                    : buildSongAppDeepLink(openedViaPermalinkSong, siteSettings?.appCustomScheme)
                }
                className="px-2.5 py-1 rounded-lg bg-[#9b4de0] hover:bg-[#8539c9] text-white text-[10px] font-bold shadow transition-colors"
              >
                Mở App
              </a>
              <button
                type="button"
                onClick={dismissDeepLinkBanner}
                className="p-1 rounded-lg hover:bg-white/10 text-white/60 hover:text-white transition-colors cursor-pointer"
                title="Đóng"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Main Content Area */}
        <main ref={mobileMainRef} className="flex-1 min-h-0 flex flex-col ambient-page-glow overflow-y-auto no-scrollbar">
          <Suspense fallback={<MobileTabFallback />}>{renderTabContent()}</Suspense>
        </main>

        {/* Scroll-to-Top Floating Button */}
        <ScrollToTopButton
          scrollContainerRef={mobileMainRef}
          resetKey={`${activeMobileTab}-${librarySubTab}-${selectedArtistName || ''}-${selectedPlaylist?.id || ''}`}
          compact
          className="absolute right-3.5"
          style={{
            bottom: currentSong
              ? 'calc(8.25rem + env(safe-area-inset-bottom, 0px))'
              : 'calc(4.5rem + env(safe-area-inset-bottom, 0px))',
          }}
        />

        {/* Mini Player */}
        <MobileMiniPlayer />

        {/* Bottom Tab Navigation */}
        <MobileBottomNav />

        {/* Mobile Full Player (only loads when opened) */}
        <Suspense fallback={null}>
          <LazyModalSlot when={isMobileFullPlayerOpen && Boolean(currentSong)}>
            <MobileFullPlayerModal />
          </LazyModalSlot>
        </Suspense>
      </div>
    </div>
  );
};
