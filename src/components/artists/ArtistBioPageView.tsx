import React, { useState, useMemo, useRef, useLayoutEffect } from 'react';
import {
  Mic2,
  Play,
  Shuffle,
  Heart,
  Plus,
  Search,
  ArrowLeft,
  BadgeCheck,
  Sparkles,
  Award,
  Share2,
  ExternalLink,
  Edit3,
  BellPlus,
  BellRing,
  Check,
  Info,
  User,
  IdCard,
  Calendar,
  MapPin,
  Star,
  Music,
  Globe,
  MoreVertical,
  ListPlus,
  CheckCircle,
} from 'lucide-react';
import { useMusic } from '../../context/MusicContext';
import { ArtistBio, Song } from '../../types/music';
import { ArtistNames } from '../common/ArtistNames';
import { normalizeAudioFormat } from '../../utils/audioUrlUtils';
import {
  ARTIST_DEFAULT_COVER_URL,
  buildAutoArtistBio,
  extractCatalogArtists,
  formatArtistName,
  normalizeArtistKey,
  songHasArtist,
} from '../../utils/artistUtils';
import { isUntouchedLegacyDemoArtistBio } from '../../services/musicService';
import { useAutoScrollToSong } from '../../hooks/useAutoScrollToSong';
import { useInfinitePagination } from '../../hooks/useInfinitePagination';
import { InfiniteListFooter } from '../common/InfiniteListFooter';

interface ArtistBioPageViewProps {
  onEditArtistInAdmin?: (artist: ArtistBio) => void;
}

export const ArtistBioPageView: React.FC<ArtistBioPageViewProps> = ({ onEditArtistInAdmin }) => {
  const {
    artistBios,
    selectedArtistName,
    setSelectedArtistName,
    songs,
    exclusiveAlbums,
    currentSong,
    isPlaying,
    playSong,
    togglePlay,
    playCustomPool,
    toggleLike,
    likedSongIds,
    openAddToPlaylistModal,
    playlists,
    openShareModal,
    isAdmin,
    setActiveDesktopTab,
    setActiveMobileTab,
    openArtistEditInAdmin,
    effectiveIsMobile,
    isFollowingArtist,
    toggleFollowArtist,
    artistNotifications,
    playNotificationSong,
    markArtistNotificationsRead,
  } = useMusic();

  const [searchQuery, setSearchQuery] = useState('');
  const [activeMenuSongId, setActiveMenuSongId] = useState<string | null>(null);
  const [menuPositionMap, setMenuPositionMap] = useState<Record<string, 'down' | 'up'>>({});
  const pageRootRef = useRef<HTMLDivElement | null>(null);

  // Extract all unique artists across the entire catalog (songs + album tracks)
  const catalogArtistsList = useMemo(
    () => extractCatalogArtists(songs, exclusiveAlbums),
    [songs, exclusiveAlbums]
  );

  const allPlatformArtists = useMemo(() => {
    const artistMap = new Map<string, { songCount: number; sampleCover: string }>();
    for (const item of catalogArtistsList) {
      artistMap.set(item.key, {
        songCount: item.songCount,
        sampleCover: item.sampleCover,
      });
    }
    return artistMap;
  }, [catalogArtistsList]);

  // Merge registered artist bios (excluding untouched demos) with any artists found in catalog
  const mergedArtists = useMemo(() => {
    const list: Array<ArtistBio & { songCount: number }> = [];
    const seenNames = new Set<string>();

    // 1. Registered real bios
    for (const bio of artistBios) {
      if (isUntouchedLegacyDemoArtistBio(bio)) continue;
      const lower = normalizeArtistKey(bio.name);
      if (!lower || seenNames.has(lower)) continue;
      seenNames.add(lower);
      const catalogInfo = allPlatformArtists.get(lower);
      list.push({
        ...bio,
        songCount: catalogInfo?.songCount || 0,
      });
    }

    // 2. Any artist appearing in songs/albums not yet saved
    for (const catArt of catalogArtistsList) {
      if (!seenNames.has(catArt.key)) {
        seenNames.add(catArt.key);
        const generated = buildAutoArtistBio(catArt.name, catArt.sampleCover);
        list.push({
          ...generated,
          songCount: catArt.songCount,
        });
      }
    }

    return list;
  }, [artistBios, catalogArtistsList, allPlatformArtists]);

  // Filtered artists for directory view
  const filteredArtists = useMemo(() => {
    if (!searchQuery.trim()) return mergedArtists;
    const q = searchQuery.toLowerCase().trim();
    return mergedArtists.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        (a.realName && a.realName.toLowerCase().includes(q)) ||
        (a.genres && a.genres.some((g) => g.toLowerCase().includes(q))) ||
        (a.hometown && a.hometown.toLowerCase().includes(q))
    );
  }, [mergedArtists, searchQuery]);

  // Currently selected artist profile
  const currentArtistBio = useMemo(() => {
    if (!selectedArtistName) return null;
    const lower = normalizeArtistKey(selectedArtistName);
    const found = mergedArtists.find((a) => normalizeArtistKey(a.name) === lower);
    if (found) return found;

    const info = allPlatformArtists.get(lower);
    return {
      ...buildAutoArtistBio(selectedArtistName, info?.sampleCover),
      songCount: info?.songCount || 0,
    };
  }, [selectedArtistName, mergedArtists, allPlatformArtists]);

  // All songs featuring this artist (from songs and exclusive albums)
  const artistSongs = useMemo(() => {
    if (!selectedArtistName) return [];

    const matchesArtist = (artistsStr?: string) => songHasArtist(artistsStr, selectedArtistName);

    const result: Song[] = [];
    const seenSongIds = new Set<string>();

    // 1. Songs from catalog
    songs.forEach((s) => {
      if (matchesArtist(s.artists) && !seenSongIds.has(s.id)) {
        seenSongIds.add(s.id);
        result.push(s);
      }
    });

    // 2. Songs from curated albums
    exclusiveAlbums.forEach((alb) => {
      (alb.songs || []).forEach((as) => {
        if (matchesArtist(as.artists) && !seenSongIds.has(as.id)) {
          seenSongIds.add(as.id);
          result.push({
            id: as.id,
            stt: as.stt,
            title: as.title,
            artists: as.artists,
            duration: as.duration,
            coverImage: as.coverImage || alb.coverImage,
            coverGradient: 'from-purple-600 to-indigo-800',
            album: alb.title,
            releaseDate: alb.releaseYear || '2026',
            lyrics: as.lyrics || [],
            lrcRaw: as.lrcRaw || '',
            audioFormat: normalizeAudioFormat(as.audioFormat),
            price: 0,
            isPurchased: true,
            isAlbumTrack: true,
            albumId: alb.id,
            demoUrl: as.demoUrl || as.mp3_128Url || as.mp3Url || as.wavUrl,
            mp3_128Url: as.mp3_128Url || as.mp3Url,
            mp3Url: as.mp3Url || as.wavUrl,
            playCount: Number(as.playCount) || 0,
            plays: `${(Number(as.playCount) || 0).toLocaleString('vi-VN')} lượt nghe`,
          });
        }
      });
    });

    return result;
  }, [selectedArtistName, songs, exclusiveAlbums]);

  const artistSongsListRef = useRef<HTMLDivElement | null>(null);
  const [scrollTrigger, setScrollTrigger] = useState(0);

  // Always scroll to top of page when user opens or switches an artist bio
  useLayoutEffect(() => {
    setScrollTrigger(0);
    if (!selectedArtistName) return;

    const scrollToTop = () => {
      let node: HTMLElement | null = pageRootRef.current;
      while (node) {
        const style = window.getComputedStyle(node);
        const canScroll =
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          node.scrollHeight > node.clientHeight;
        if (canScroll || node.tagName === 'MAIN') {
          node.scrollTop = 0;
          if (typeof node.scrollTo === 'function') {
            node.scrollTo({ top: 0, behavior: 'auto' });
          }
        }
        node = node.parentElement;
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    };

    scrollToTop();
    const raf = window.requestAnimationFrame(scrollToTop);
    return () => window.cancelAnimationFrame(raf);
  }, [selectedArtistName]);

  const artistSongsPagination = useInfinitePagination(artistSongs, {
    pageSize: 10,
    resetKey: selectedArtistName || 'none',
  });
  const artistsPagination = useInfinitePagination(filteredArtists, {
    pageSize: 10,
    resetKey: searchQuery.trim(),
  });

  useAutoScrollToSong({
    containerRef: artistSongsListRef,
    songId: currentSong?.id,
    enabled: Boolean(currentArtistBio && selectedArtistName && scrollTrigger > 0),
    viewKey: selectedArtistName || null,
    paginatedList: artistSongs,
    pageSize: artistSongsPagination.pageSize,
    currentPage: artistSongsPagination.loadedPages,
    onPageChange: artistSongsPagination.ensurePage,
    cumulative: true,
    manualTrigger: scrollTrigger,
    itemCount: artistSongs.length,
  });

  const handlePlayAll = (shuffle: boolean = false) => {
    if (artistSongs.length === 0) return;
    playCustomPool(
      artistSongs,
      `Nghệ sĩ ${selectedArtistName}`,
      shuffle,
      shuffle ? undefined : artistSongs[0]
    );
    setScrollTrigger((t) => t + 1);
  };

  const handleToggleSongMenu = (e: React.MouseEvent, songId: string) => {
    e.stopPropagation();
    if (activeMenuSongId === songId) {
      setActiveMenuSongId(null);
      return;
    }
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const dir = spaceBelow >= 220 ? 'down' : 'up';
    setMenuPositionMap((prev) => ({ ...prev, [songId]: dir }));
    setActiveMenuSongId(songId);
  };

  const handleSongClick = (song: Song) => {
    if (activeMenuSongId) {
      setActiveMenuSongId(null);
    }
    if (currentSong?.id === song.id) {
      togglePlay();
      return;
    }
    playCustomPool(artistSongs, `Nghệ sĩ ${selectedArtistName}`, false, song);
  };

  const handleGoToAdmin = (artist?: ArtistBio) => {
    if (onEditArtistInAdmin && artist) {
      onEditArtistInAdmin(artist);
    }
    if (artist) {
      openArtistEditInAdmin(artist);
    } else {
      setActiveDesktopTab('admin');
      setActiveMobileTab('admin');
    }
  };

  // -------------------------------------------------------------
  // VIEW 1: SINGLE ARTIST PROFILE & DISCOGRAPHY
  // -------------------------------------------------------------
  if (currentArtistBio && selectedArtistName) {
    const isPlayingCurrentPool =
      isPlaying &&
      currentSong &&
      artistSongs.some((s) => s.id === currentSong.id);
    const isFollowed = isFollowingArtist(currentArtistBio.name);
    const currentArtistKey = normalizeArtistKey(currentArtistBio.name);
    const artistUnreadNotifs = artistNotifications.filter(
      (n) => !n.read && n.artistKey === currentArtistKey
    );

    return (
      <div ref={pageRootRef} className="w-full space-y-6 pb-28 pt-2 text-white">
        {/* Top bar: Mobile back navigation and/or Admin edit button */}
        {(effectiveIsMobile || isAdmin) && (
          <div className="flex items-center justify-between min-h-[36px]">
            {effectiveIsMobile ? (
              <button
                type="button"
                onClick={() => setSelectedArtistName(null)}
                className="group flex items-center gap-2 rounded-xl bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white/90 transition-all hover:bg-white/20 hover:text-white"
              >
                <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-1" />
                <span>Tất cả ca sĩ & nghệ sĩ</span>
              </button>
            ) : (
              <div />
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={() => handleGoToAdmin(currentArtistBio)}
                className="flex items-center gap-1.5 rounded-xl border border-purple-500/40 bg-purple-600/20 px-3.5 py-1.5 text-xs font-medium text-purple-300 transition-colors hover:bg-purple-600/30 ml-auto"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>Chỉnh sửa tiểu sử</span>
              </button>
            )}
          </div>
        )}

        {/* Hero Section */}
        <div className="glass-panel relative overflow-hidden rounded-3xl p-5 sm:p-7 md:p-8">
          {/* Background image backdrop */}
          {currentArtistBio.bannerUrl && (
            <div className="pointer-events-none absolute inset-0 -z-10 opacity-25">
              <img
                src={currentArtistBio.bannerUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover blur-sm"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[var(--bg-primary)] via-[var(--bg-primary)]/75 to-transparent" />
            </div>
          )}

          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            {/* Left: Avatar + Artist Name + Verified Tick */}
            <div className="flex flex-col sm:flex-row items-center gap-5 min-w-0 flex-1">
              <div className="flex flex-col items-center sm:items-start shrink-0">
                <div className="relative">
                  <div
                    aria-hidden="true"
                    className="absolute -inset-2 rounded-full blur-xl opacity-45 pointer-events-none"
                    style={{ backgroundColor: 'var(--color-accent)' }}
                  />
                  <div className="relative h-28 w-28 overflow-hidden rounded-full ring-2 ring-white/20 shadow-2xl sm:h-36 sm:w-36 md:h-44 md:w-44 bg-zinc-900">
                    <img
                      src={currentArtistBio.avatarUrl}
                      alt={formatArtistName(currentArtistBio.name)}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-500 hover:scale-105"
                    />
                  </div>
                </div>
              </div>

              {/* Artist Name + Verified Tick */}
              <div className="min-w-0 flex-1 text-center sm:text-left">
                <div className="inline-flex max-w-full items-center justify-center sm:justify-start gap-2.5">
                  <h1 className="font-display truncate text-2xl font-black text-white sm:text-4xl md:text-5xl">
                    {formatArtistName(currentArtistBio.name)}
                  </h1>
                  {currentArtistBio.isVerified && (
                    <span
                      title="Nghệ sĩ đã xác minh"
                      className="inline-flex items-center justify-center shrink-0"
                    >
                      <BadgeCheck className="h-6 w-6 sm:h-7 sm:w-7 fill-emerald-500 text-white" />
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Top-Right Stacked Actions: Line 1 Play All, Line 2 Shuffle, Line 3 Follow */}
            <div className="flex flex-col gap-2.5 w-full sm:w-[225px] shrink-0">
              <button
                type="button"
                onClick={() => handlePlayAll(false)}
                disabled={artistSongs.length === 0}
                className="accent-glow-btn flex w-full items-center justify-center gap-2 rounded-full px-6 py-2.5 font-bold text-white transition-all hover:scale-[1.02] disabled:opacity-50 text-sm active:scale-95 cursor-pointer"
              >
                <Play className="h-4 w-4 fill-white" />
                <span>{isPlayingCurrentPool ? 'Tiếp tục phát' : 'Phát tất cả'}</span>
              </button>

              <button
                type="button"
                onClick={() => handlePlayAll(true)}
                disabled={artistSongs.length === 0}
                className="flex w-full items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.07] px-6 py-2.5 font-semibold text-white transition-all hover:bg-white/[0.14] disabled:opacity-50 text-sm active:scale-95 cursor-pointer"
              >
                <Shuffle className="h-4 w-4" />
                <span>Phát ngẫu nhiên</span>
              </button>

              <button
                type="button"
                onClick={() => toggleFollowArtist(currentArtistBio.name)}
                style={
                  isFollowed
                    ? {
                        borderColor: 'color-mix(in srgb, var(--color-accent) 60%, transparent)',
                        backgroundColor: 'color-mix(in srgb, var(--color-accent) 22%, transparent)',
                      }
                    : undefined
                }
                title={
                  isFollowed
                    ? `Đang bật thông báo bài hát mới từ ${formatArtistName(currentArtistBio.name)}`
                    : `Theo dõi ${formatArtistName(currentArtistBio.name)} để nhận thông báo khi có bài mới`
                }
                className={`flex w-full items-center justify-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold transition-all active:scale-95 cursor-pointer border ${
                  isFollowed
                    ? 'text-white shadow-lg'
                    : 'border-white/20 bg-white/[0.08] hover:bg-white/[0.15] text-white'
                }`}
              >
                {isFollowed ? (
                  <>
                    <BellRing className="h-4 w-4 text-emerald-400" />
                    <span>Đang theo dõi</span>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  </>
                ) : (
                  <>
                    <BellPlus className="h-4 w-4" />
                    <span>Theo dõi</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Unread New Song Notification Banner for this Artist */}
          {artistUnreadNotifs.length > 0 && (
            <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-t border-white/[0.08] pt-4">
              <div className="flex items-center gap-2 min-w-0 text-xs">
                <BellRing className="h-4 w-4 text-emerald-400 shrink-0 animate-pulse" />
                <span className="text-emerald-200 font-semibold truncate">
                  Có {artistUnreadNotifs.length} bài hát mới: {artistUnreadNotifs[0].songTitle}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => playNotificationSong(artistUnreadNotifs[0])}
                  className="rounded-full bg-emerald-500 hover:bg-emerald-400 px-3.5 py-1 text-[11px] font-bold text-black transition-colors cursor-pointer"
                >
                  Nghe ngay
                </button>
                <button
                  type="button"
                  onClick={() => markArtistNotificationsRead(currentArtistBio.name)}
                  className="rounded-full bg-white/10 hover:bg-white/20 px-3 py-1 text-[11px] font-medium text-white/80 transition-colors cursor-pointer"
                >
                  Đã xem
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Main Content Grid: Songs (Left 2 cols) + Sticky Artist Info & Biography (Right 1 col) */}
        <div className="grid grid-cols-1 gap-5 lg:gap-6 lg:grid-cols-3 lg:items-start">
          {/* Discography / Songs list featuring this artist (2 columns) */}
          <div className="glass-panel space-y-4 rounded-3xl p-5 sm:p-6 lg:col-span-2">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
              <div>
                <h2 className="font-display flex flex-wrap items-center gap-1.5 text-lg font-bold text-white tabular-nums">
                  <span>Bài Hát Của {formatArtistName(currentArtistBio.name)}</span>
                  {currentArtistBio.isVerified && (
                    <BadgeCheck className="h-4 w-4 shrink-0 fill-emerald-500 text-white" />
                  )}
                  <span>({artistSongs.length})</span>
                </h2>
                <p className="text-xs text-white/60">
                  Bao gồm các ca khúc solo và các ca khúc kết hợp cùng nghệ sĩ khác
                </p>
              </div>

              {artistSongs.length > 0 && (
                <button
                  type="button"
                  onClick={() => handlePlayAll(false)}
                  style={{ color: 'var(--color-accent)' }}
                  className="flex items-center gap-1.5 text-xs font-semibold hover:opacity-80 transition-opacity cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>Phát danh sách này</span>
                </button>
              )}
            </div>

            {artistSongs.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/15 py-12 text-center text-sm text-white/50">
                Chưa có bài hát nào của nghệ sĩ này trong hệ thống.
              </div>
            ) : (
              <div ref={artistSongsListRef} className="divide-y divide-white/[0.05]">
                {artistSongsPagination.visibleItems.map((song, index) => {
                  const isCur = currentSong?.id === song.id;
                  const isSongPlaying = isCur && isPlaying;
                  const isLiked = likedSongIds.includes(song.id);

                  return (
                    <div
                      key={song.id}
                      data-song-id={song.id}
                      onClick={() => handleSongClick(song)}
                      style={
                        isCur
                          ? {
                              backgroundColor: 'color-mix(in srgb, var(--color-accent) 18%, transparent)',
                              boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--color-accent) 32%, transparent)',
                            }
                          : undefined
                      }
                      className={`group flex items-center justify-between gap-3 rounded-xl p-2.5 transition-all cursor-pointer ${
                        isCur ? 'text-white' : 'text-white hover:bg-white/[0.06]'
                      }`}
                    >
                      {/* Index or Equalizer / Play indicator */}
                      <div className="relative flex w-7 h-7 shrink-0 items-center justify-center text-xs text-white/45 font-mono tabular-nums">
                        {isSongPlaying ? (
                          <div className="flex items-end gap-0.5 h-4">
                            <span style={{ backgroundColor: 'var(--color-accent)' }} className="w-0.5 rounded-full animate-soundwave-1" />
                            <span style={{ backgroundColor: 'var(--color-accent)' }} className="w-0.5 rounded-full animate-soundwave-2" />
                            <span style={{ backgroundColor: 'var(--color-accent)' }} className="w-0.5 rounded-full animate-soundwave-3" />
                          </div>
                        ) : (
                          <>
                            <span className="transition-opacity group-hover:opacity-0">{(index + 1).toString().padStart(2, '0')}</span>
                            <Play className="absolute inset-0 m-auto h-3.5 w-3.5 fill-current text-white opacity-0 group-hover:opacity-100 pointer-events-none group-hover:pointer-events-auto transition-opacity" />
                          </>
                        )}
                      </div>

                      {/* Cover & Title */}
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <div className="relative h-10 w-10 shrink-0 rounded-lg overflow-hidden border border-white/10 shadow-sm bg-zinc-900">
                          <img
                            src={song.coverImage || ARTIST_DEFAULT_COVER_URL}
                            alt={song.title}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              style={isCur ? { color: 'var(--color-accent)' } : undefined}
                              className="truncate text-sm font-semibold"
                            >
                              {song.title}
                            </span>
                            {song.isAlbumTrack && (
                              <span className="shrink-0 text-[10px] font-medium text-indigo-300">
                                · Album
                              </span>
                            )}
                            <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.2 text-[9px] uppercase text-white/70 font-mono">
                              {song.audioFormat === '320' ? '320k' : '128k'}
                            </span>
                          </div>
                          <div className="text-xs text-white/55">
                            <ArtistNames
                              artists={song.artists}
                              className="text-xs"
                              linkClassName="text-white/60 hover:text-white transition-colors"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Plays count (desktop) */}
                      <div className="hidden text-xs text-white/45 md:block tabular-nums shrink-0">
                        {`${(Number(song.playCount) || 0).toLocaleString('vi-VN')} lượt nghe`}
                      </div>

                      {/* Actions: Mobile uses 3-dots vertical menu; Desktop keeps inline quick buttons */}
                      {effectiveIsMobile ? (
                        <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                          {activeMenuSongId === song.id && (
                            <div
                              className="fixed inset-0 z-30 bg-transparent"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveMenuSongId(null);
                              }}
                            />
                          )}
                          <button
                            type="button"
                            onClick={(e) => handleToggleSongMenu(e, song.id)}
                            style={
                              activeMenuSongId === song.id
                                ? { backgroundColor: 'var(--color-accent)' }
                                : undefined
                            }
                            className={`relative z-40 p-1.5 rounded-xl transition-all cursor-pointer ${
                              activeMenuSongId === song.id
                                ? 'text-white shadow-md'
                                : 'hover:bg-white/10 text-white/60 hover:text-white'
                            }`}
                            title="Tùy chọn bài hát"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>

                          {activeMenuSongId === song.id && (
                            <div
                              style={{ color: 'var(--text-primary)' }}
                              className={`glass-panel absolute right-0 ${
                                menuPositionMap[song.id] === 'up'
                                  ? 'bottom-9 origin-bottom-right'
                                  : 'top-9 origin-top-right'
                              } w-48 rounded-2xl shadow-2xl p-1.5 z-40 text-xs space-y-0.5 animate-in fade-in zoom-in-95 duration-150`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  toggleLike(song.id);
                                  setActiveMenuSongId(null);
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/10 text-left transition-colors cursor-pointer"
                              >
                                <Heart
                                  className={`w-3.5 h-3.5 ${
                                    isLiked ? 'text-red-500 fill-red-500' : 'text-white/70'
                                  }`}
                                />
                                <span>{isLiked ? 'Đã yêu thích' : 'Yêu thích bài hát'}</span>
                              </button>

                              {playlists.some(
                                (pl) => Array.isArray(pl.songIds) && pl.songIds.includes(song.id)
                              ) ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    openAddToPlaylistModal(song);
                                    setActiveMenuSongId(null);
                                  }}
                                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/10 text-left transition-colors text-emerald-400 cursor-pointer"
                                >
                                  <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                  <span className="font-semibold text-emerald-400">
                                    Đã thêm vào playlist
                                  </span>
                                </button>
                              ) : (
                                <button
                                  type="button"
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

                              <button
                                type="button"
                                onClick={() => {
                                  openShareModal(song);
                                  setActiveMenuSongId(null);
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-white/10 text-left transition-colors cursor-pointer"
                              >
                                <Share2 className="w-3.5 h-3.5 text-cyan-400" />
                                <span>Chia sẻ bài hát</span>
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleLike(song.id);
                            }}
                            className={`rounded-lg p-1.5 transition-colors hover:bg-white/10 ${
                              isLiked ? 'text-red-500' : 'text-white/40 hover:text-white'
                            }`}
                            title={isLiked ? 'Bỏ thích' : 'Yêu thích'}
                          >
                            <Heart className={`h-4 w-4 ${isLiked ? 'fill-current' : ''}`} />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openAddToPlaylistModal(song);
                            }}
                            className="rounded-lg p-1.5 text-white/40 transition-colors hover:bg-white/10 hover:text-white"
                            title="Thêm vào playlist"
                          >
                            <Plus className="h-4 w-4" />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openShareModal(song);
                            }}
                            className="rounded-lg p-1.5 text-white/40 transition-colors hover:bg-white/10 hover:text-white"
                            title="Chia sẻ bài hát"
                          >
                            <Share2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
                <div className="rounded-xl overflow-hidden mt-2">
                  <InfiniteListFooter
                    sentinelRef={artistSongsPagination.sentinelRef}
                    visibleCount={artistSongsPagination.visibleCount}
                    totalItems={artistSongsPagination.totalItems}
                    loadedPages={artistSongsPagination.loadedPages}
                    totalPages={artistSongsPagination.totalPages}
                    hasMore={artistSongsPagination.hasMore}
                    nextBatchSize={artistSongsPagination.nextBatchSize}
                    onLoadMore={artistSongsPagination.loadMore}
                    itemLabel="bài hát"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Sticky Right Sidebar: Thông Tin Chi Tiết + Tiểu Sử & Sự Nghiệp (1 column) */}
          <aside className="space-y-5 lg:sticky lg:top-4 lg:max-h-[calc(100vh-10.5rem)] lg:overflow-y-auto no-scrollbar">
            {/* Details Card */}
            <div className="glass-panel space-y-4 rounded-3xl p-5 sm:p-6">
              <div className="flex items-center gap-2 font-display text-base font-bold text-white">
                <Info style={{ color: 'var(--color-accent)' }} className="h-4.5 w-4.5 shrink-0" />
                <span>Thông Tin Chi Tiết</span>
              </div>

              <div className="space-y-3 text-xs">
                <div className="flex justify-between items-center gap-2 border-b border-white/[0.07] pb-2">
                  <span className="inline-flex items-center gap-2 text-white/55 shrink-0">
                    <User className="h-3.5 w-3.5 text-rose-400/90 shrink-0" />
                    <span>Nghệ danh</span>
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-white min-w-0">
                    <span className="truncate">{formatArtistName(currentArtistBio.name)}</span>
                    {currentArtistBio.isVerified && (
                      <BadgeCheck className="h-3.5 w-3.5 shrink-0 fill-emerald-500 text-white" />
                    )}
                  </span>
                </div>
                {currentArtistBio.realName && (
                  <div className="flex justify-between items-center gap-2 border-b border-white/[0.07] pb-2">
                    <span className="inline-flex items-center gap-2 text-white/55 shrink-0">
                      <IdCard className="h-3.5 w-3.5 text-sky-400/90 shrink-0" />
                      <span>Tên khai sinh</span>
                    </span>
                    <span className="font-semibold text-white text-right truncate">{currentArtistBio.realName}</span>
                  </div>
                )}
                {currentArtistBio.birthDate && (
                  <div className="flex justify-between items-center gap-2 border-b border-white/[0.07] pb-2">
                    <span className="inline-flex items-center gap-2 text-white/55 shrink-0">
                      <Calendar className="h-3.5 w-3.5 text-amber-400/90 shrink-0" />
                      <span>Ngày sinh</span>
                    </span>
                    <span className="font-semibold text-white tabular-nums">{currentArtistBio.birthDate}</span>
                  </div>
                )}
                {currentArtistBio.hometown && (
                  <div className="flex justify-between items-center gap-2 border-b border-white/[0.07] pb-2">
                    <span className="inline-flex items-center gap-2 text-white/55 shrink-0">
                      <MapPin className="h-3.5 w-3.5 text-emerald-400/90 shrink-0" />
                      <span>Quê quán</span>
                    </span>
                    <span className="font-semibold text-white text-right truncate">{currentArtistBio.hometown}</span>
                  </div>
                )}
                {currentArtistBio.debutYear && (
                  <div className="flex justify-between items-center gap-2 border-b border-white/[0.07] pb-2">
                    <span className="inline-flex items-center gap-2 text-white/55 shrink-0">
                      <Star className="h-3.5 w-3.5 text-purple-400/90 shrink-0" />
                      <span>Khởi nghiệp</span>
                    </span>
                    <span className="font-semibold text-white tabular-nums">{currentArtistBio.debutYear}</span>
                  </div>
                )}
                <div className="flex justify-between items-center gap-2 border-b border-white/[0.07] pb-2">
                  <span className="inline-flex items-center gap-2 text-white/55 shrink-0">
                    <Music style={{ color: 'var(--color-accent)' }} className="h-3.5 w-3.5 shrink-0" />
                    <span>Số bài hát trên hệ thống</span>
                  </span>
                  <span style={{ color: 'var(--color-accent)' }} className="font-semibold tabular-nums">{artistSongs.length} bài</span>
                </div>
              </div>

              {/* Social media presence */}
              {currentArtistBio.socialLinks && (
                <div className="space-y-2 pt-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/70">
                    <Globe className="h-3.5 w-3.5 text-cyan-400/90 shrink-0" />
                    <span>Kênh Trực Tuyến:</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {currentArtistBio.socialLinks.youtube && (
                      <a
                        href={currentArtistBio.socialLinks.youtube}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 rounded-lg bg-red-600/20 px-2.5 py-1 text-xs text-red-300 transition-colors hover:bg-red-600/30"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>YouTube</span>
                      </a>
                    )}
                    {currentArtistBio.socialLinks.facebook && (
                      <a
                        href={currentArtistBio.socialLinks.facebook}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 rounded-lg bg-blue-600/20 px-2.5 py-1 text-xs text-blue-300 transition-colors hover:bg-blue-600/30"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Facebook</span>
                      </a>
                    )}
                    {currentArtistBio.socialLinks.tiktok && (
                      <a
                        href={currentArtistBio.socialLinks.tiktok}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-xs text-white/80 transition-colors hover:bg-white/20"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>TikTok</span>
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Biography & Achievements Card (moved into right sidebar alongside Thông Tin Chi Tiết) */}
            <div className="glass-panel space-y-4 rounded-3xl p-5 sm:p-6">
              <div className="flex items-center gap-2 font-display text-base font-bold text-white">
                <Mic2 style={{ color: 'var(--color-accent)' }} className="h-4.5 w-4.5" />
                <span>Tiểu Sử & Sự Nghiệp</span>
              </div>

              <p className="whitespace-pre-line text-xs sm:text-sm leading-relaxed text-white/80">
                {currentArtistBio.bio}
              </p>

              {/* Achievements */}
              {currentArtistBio.achievements && currentArtistBio.achievements.length > 0 && (
                <div className="space-y-2.5 pt-3 border-t border-white/[0.06]">
                  <div style={{ color: 'var(--color-accent)' }} className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider">
                    <Award className="h-4 w-4" />
                    <span>Thành Tích & Dấu Ấn Tiêu Biểu</span>
                  </div>
                  <div className="space-y-2">
                    {currentArtistBio.achievements.map((item, idx) => (
                      <div
                        key={idx}
                        className="flex items-start gap-2.5 rounded-xl bg-white/[0.04] border border-white/[0.05] p-3 text-xs text-white/90"
                      >
                        <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // VIEW 2: ARTISTS DIRECTORY (GRID OF ALL ARTISTS)
  // -------------------------------------------------------------
  return (
    <div ref={pageRootRef} className="w-full space-y-6 pb-28 pt-2 text-white">
      {/* Header Banner */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center border-b border-white/[0.08] pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Mic2 style={{ color: 'var(--color-accent)' }} className="h-6 w-6" />
            <h1 className="font-display text-2xl font-extrabold text-white sm:text-3xl">Tiểu Sử Ca Sĩ</h1>
          </div>
          <p className="mt-1 text-xs text-white/60 sm:text-sm">
            Khám phá câu chuyện âm nhạc, cuộc đời và toàn bộ bài hát của các nghệ sĩ hàng đầu trên XuanKen Music
          </p>
        </div>

        {/* Search input */}
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/45" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm kiếm ca sĩ, nghệ danh..."
            className="w-full rounded-full border border-white/15 bg-white/[0.07] py-2.5 pl-10 pr-4 text-xs text-white placeholder-white/45 outline-none transition-all focus:border-[var(--color-accent)] focus:bg-white/[0.11]"
          />
        </div>
      </div>

      {/* Grid of Artists */}
      {filteredArtists.length === 0 ? (
        <div className="glass-panel rounded-3xl border border-dashed border-white/15 py-16 text-center text-sm text-white/55">
          Không tìm thấy ca sĩ nào khớp với từ khóa "{searchQuery}".
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {artistsPagination.visibleItems.map((artist) => (
            <div
              key={artist.id}
              onClick={() => setSelectedArtistName(artist.name)}
              className="glass-panel group relative flex flex-col items-center rounded-2xl p-4 text-center transition-all duration-300 cursor-pointer hover:-translate-y-1 hover:border-white/20"
            >
              {/* Circular Avatar */}
              <div className="relative mb-2.5 h-24 w-24 overflow-hidden rounded-full ring-2 ring-white/15 shadow-lg transition-all duration-300 group-hover:scale-105 group-hover:ring-[var(--color-accent)] sm:h-28 sm:w-28 shrink-0 bg-zinc-900">
                <img
                  src={artist.avatarUrl}
                  alt={formatArtistName(artist.name)}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-black/25 opacity-0 transition-opacity group-hover:opacity-100 flex items-center justify-center pointer-events-none">
                  <div className="accent-glow-btn rounded-full p-2.5 text-white shadow-lg">
                    <Play className="h-4 w-4 fill-white ml-0.5" />
                  </div>
                </div>
              </div>

              {/* Stage Name + Verified Tick */}
              <div className="flex items-center justify-center gap-1 w-full">
                <span className="font-display truncate text-sm font-bold text-white transition-colors group-hover:text-white">
                  {formatArtistName(artist.name)}
                </span>
                {artist.isVerified && (
                  <span title="Nghệ sĩ đã xác minh" className="inline-flex items-center shrink-0">
                    <BadgeCheck className="w-4 h-4 fill-emerald-500 text-white" />
                  </span>
                )}
              </div>

              {/* Real Name or Hometown */}
              {artist.realName && (
                <div className="truncate text-[11px] text-white/50">{artist.realName}</div>
              )}

              {/* Songs count & Genre */}
              <div className="mt-2 flex items-center gap-1.5 text-[11px] text-white/60 tabular-nums">
                <span style={{ color: 'var(--color-accent)' }} className="font-semibold">{artist.songCount} bài hát</span>
                {artist.genres && artist.genres[0] && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{artist.genres[0]}</span>
                  </>
                )}
              </div>
            </div>
          ))}
          </div>
          <div className="glass-panel rounded-2xl overflow-hidden">
            <InfiniteListFooter
              sentinelRef={artistsPagination.sentinelRef}
              visibleCount={artistsPagination.visibleCount}
              totalItems={artistsPagination.totalItems}
              loadedPages={artistsPagination.loadedPages}
              totalPages={artistsPagination.totalPages}
              hasMore={artistsPagination.hasMore}
              nextBatchSize={artistsPagination.nextBatchSize}
              onLoadMore={artistsPagination.loadMore}
              itemLabel="nghệ sĩ"
            />
          </div>
        </>
      )}
    </div>
  );
};
