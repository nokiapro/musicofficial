import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { Song, AppUser, ThemeId, RepeatMode, ActiveDesktopTab, ActiveMobileTab, Playlist, Voucher, SiteSettings, ExclusiveAlbum, AlbumSong, ArtistBio, DailyCheckInState, DailyCheckInRecord, ArtistNewSongNotification, AudioFormat } from '../types/music';
import { auth } from '../services/firebase';
import { audioEngine } from '../services/audioEngine';
import { MusicService, mergeDailyCheckInStates, normalizeLegacyLogoUrl, LEGACY_DEMO_ARTIST_IDS, isUntouchedLegacyDemoArtistBio } from '../services/musicService';
import { calculateDailyCheckInReward, CheckInRewardBreakdown, getVietnamDateParts, getYesterdayVietnamKey } from '../utils/vietnamHolidays';
import { buildAutoArtistBio, extractCatalogArtists, formatArtistName, normalizeArtistKey, parseArtistNames, songHasArtist } from '../utils/artistUtils';
import { buildAudioCandidateUrls, normalizeAudioFormat } from '../utils/audioUrlUtils';
import { buildSongPermalinkPath, buildSongSlug, matchesSongPermalinkIdentifier, parseSongPermalinkPath } from '../utils/songPermalink';
import { isSongInScheduledFreeListen, normalizeTimestampMs } from '../utils/freeListenUtils';

export interface PlaybackNotice {
  id: number;
  title: string;
  message: string;
  type: 'error' | 'offline' | 'info';
}

// Danh sách Super Admin toàn quyền vĩnh viễn
// Bạn có thể thêm bất kỳ email nào vào mảng này để có toàn quyền như Admin chính!
export const PRIMARY_ADMIN_EMAILS: string[] = [
  'admin@xuanken.vn',
  'phamthikimthanh.qy@gmail.com',
];

export const isSuperAdminEmail = (email?: string | null): boolean => {
  if (!email) return false;
  const clean = email.toLowerCase().trim();
  return PRIMARY_ADMIN_EMAILS.some((adm) => adm.toLowerCase().trim() === clean);
};

interface MusicContextType {
  songs: Song[];
  currentSong: Song | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  isShuffle: boolean;
  repeatMode: RepeatMode;
  queue: Song[];
  history: Song[];
  likedSongIds: string[];
  likedAlbumIds: string[];
  purchasedSongIds: string[];
  theme: ThemeId;
  isSnowEnabled: boolean;
  setIsSnowEnabled: (enabled: boolean) => void;
  activeDesktopTab: ActiveDesktopTab;
  canGoBack: boolean;
  canGoForward: boolean;
  navigateBack: () => void;
  navigateForward: () => void;
  activeMobileTab: ActiveMobileTab;
  isLyricsOpen: boolean;
  isQueueDrawerOpen: boolean;
  isThemeModalOpen: boolean;
  isSleepTimerModalOpen: boolean;
  isMobileFullPlayerOpen: boolean;
  isDemoLimitModalOpen: boolean;
  isBuyModalOpen: boolean;
  isTopUpModalOpen: boolean;
  isLoginModalOpen: boolean;
  songToBuy: Song | null;
  selectedLrcSong: Song | null;
  sleepTimerMinutes: number | null;
  sleepTimerRemainingSeconds: number | null;
  searchQuery: string;
  allSearchableSongs: Song[];
  playbackSource: string;
  setPlaybackSource: (source: string) => void;
  viewMode: 'auto' | 'pc' | 'mobile';
  effectiveIsMobile: boolean;

  // Auth & Members
  currentUser: AppUser | null;
  isAdmin: boolean;
  isAuthLoading: boolean;
  members: AppUser[];
  userBalance: number;

  playSong: (song: Song, formatOverride?: AudioFormat) => void;
  playSongFromPool: (song: Song, poolList: Song[], sourceName: string) => void;
  togglePlay: () => void;
  seekTo: (seconds: number) => void;
  nextSong: () => void;
  prevSong: () => void;
  toggleLike: (songId: string) => void;
  toggleLikeAlbum: (albumId: string) => void;
  toggleShuffle: () => void;
  toggleRepeat: () => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  setTheme: (t: ThemeId) => void;
  setViewMode: (mode: 'auto' | 'pc' | 'mobile') => void;
  setSleepTimer: (minutes: number | null) => void;
  setSleepTimerSeconds: (seconds: number | null) => void;
  addToQueue: (song: Song) => void;
  removeFromQueue: (songId: string) => void;
  clearQueue: () => void;
  setSearchQuery: (q: string) => void;
  setIsLyricsOpen: (open: boolean) => void;
  setIsQueueDrawerOpen: (open: boolean) => void;
  setIsThemeModalOpen: (open: boolean) => void;
  setIsSleepTimerModalOpen: (open: boolean) => void;
  setIsMobileFullPlayerOpen: (open: boolean) => void;
  setIsDemoLimitModalOpen: (open: boolean) => void;
  setIsBuyModalOpen: (open: boolean) => void;
  setIsTopUpModalOpen: (open: boolean) => void;
  setIsLoginModalOpen: (open: boolean) => void;
  isProfileModalOpen: boolean;
  setIsProfileModalOpen: (open: boolean) => void;
  setSongToBuy: (s: Song | null) => void;
  setSelectedLrcSong: (s: Song | null) => void;
  setActiveDesktopTab: (tab: ActiveDesktopTab) => void;
  setActiveMobileTab: (tab: ActiveMobileTab) => void;
  playbackRate: number;
  setPlaybackRate: (rate: number) => void;

  // Auth methods
  loginWithEmail: (email: string, pass: string) => Promise<{ success: boolean; message: string }>;
  registerWithEmail: (email: string, pass: string) => Promise<{ success: boolean; message: string }>;
  logout: () => Promise<void>;
  updateUserProfile: (displayName: string, avatarUrl?: string) => Promise<void>;

  // Store & Wallet
  isSongPurchased: (songId: string) => boolean;
  buySong: (song: Song, priceOverride?: number, voucherCodeApplied?: string) => { success: boolean; message: string };
  topUpBalance: (amount: number) => void;

  // Admin CRUD for Songs & Members
  addNewSong: (song: Song) => Promise<{ success: boolean; rtdb?: boolean; firestore?: boolean; error?: string }>;
  editSong: (song: Song) => Promise<{ success: boolean; rtdb?: boolean; firestore?: boolean; error?: string }>;
  batchUpdateSongsDuration: (
    songUpdates: Array<{ id: string; duration: number }>,
    albumTrackUpdates: Array<{ albumId: string; songId: string; duration: number }>
  ) => Promise<{ success: boolean; updatedSongs: number; updatedAlbumTracks: number; error?: string }>;
  batchUpdateSongsPrice: (
    updates: Array<{ id: string; price: number }>
  ) => Promise<{ success: boolean; updatedSongs: number; error?: string }>;
  batchUpdateSongsFreeListen: (
    updates: Array<{
      id: string;
      freeListenStartAt: number | null;
      freeListenEndAt: number | null;
    }>
  ) => Promise<{ success: boolean; updatedSongs: number; error?: string }>;
  removeSong: (songId: string) => Promise<{ success: boolean; error?: string }>;
  syncAllToFirebase: () => Promise<{ success: boolean; rtdb: boolean; firestore: boolean; error?: string; details: string }>;
  seedDefaultSongs: () => Promise<{ success: boolean; error?: string }>;
  updateMemberBalance: (uid: string, newBalance: number) => Promise<void>;
  updateMember: (uid: string, data: { displayName?: string; role?: 'admin' | 'user'; balance?: number }) => Promise<void>;
  removeMember: (uid: string) => Promise<void>;
  toggleMemberRole: (uid: string) => Promise<void>;
  addAdminByEmail: (email: string) => Promise<{ success: boolean; message: string }>;

  // Audio Format Preference & Crossfade
  preferredAudioFormat: AudioFormat;
  setPreferredAudioFormat: (fmt: AudioFormat) => void;
  songFormatMap: Record<string, AudioFormat>;
  setSongAudioFormat: (songId: string, format: AudioFormat) => void;
  crossfadeDuration: number;
  setCrossfadeDuration: (sec: number) => void;
  isAudioSettingsModalOpen: boolean;
  setIsAudioSettingsModalOpen: (open: boolean) => void;

  // Custom Playlists
  playlists: Playlist[];
  selectedPlaylist: Playlist | null;
  setSelectedPlaylist: (playlist: Playlist | null) => void;
  createPlaylist: (name: string, description?: string) => Promise<Playlist>;
  deletePlaylist: (id: string) => Promise<void>;
  addSongToPlaylist: (playlistId: string, songId: string) => Promise<void>;
  removeSongFromPlaylist: (playlistId: string, songId: string) => Promise<void>;
  playPlaylist: (playlist: Playlist, mode?: 'order' | 'shuffle') => void;
  isPlaylistModalOpen: boolean;
  setIsPlaylistModalOpen: (open: boolean) => void;
  songForPlaylistModal: Song | null;
  openAddToPlaylistModal: (song: Song) => void;

  // Deep Linking & Share
  isShareModalOpen: boolean;
  setIsShareModalOpen: (open: boolean) => void;
  songToShare: Song | null;
  openShareModal: (song: Song) => void;
  openedViaPermalinkSong: Song | null;
  dismissDeepLinkBanner: () => void;

  // Vouchers & Coupons
  vouchers: Voucher[];
  applyVoucher: (code: string, currentPrice: number) => { success: boolean; discountAmount: number; finalPrice: number; message: string; voucher?: Voucher };
  addVoucher: (voucher: Voucher) => Promise<void>;
  removeVoucher: (id: string) => Promise<void>;

  // Download
  downloadSong: (song: Song, format?: AudioFormat) => Promise<{ success: boolean; message: string }>;
  isDownloadModalOpen: boolean;
  setIsDownloadModalOpen: (open: boolean) => void;
  songToDownload: Song | null;
  openDownloadModal: (song: Song) => void;

  // Weekly Top (Requirement 22)
  weeklyPlays: Record<string, number>;
  currentWeekKey: string;

  // Blocked Songs (Requirement 20)
  blockedSongIds: string[];
  blockSong: (songId: string) => void;
  unblockSong: (songId: string) => void;
  isSongBlocked: (songId: string) => boolean;

  // Report Issue (Requirement 20)
  reportSongIssue: (songId: string, issue: string) => Promise<{ success: boolean; message: string }>;

  // Site Settings (Requirement 11)
  siteSettings: SiteSettings;
  updateSiteSettings: (settings: Partial<SiteSettings>) => Promise<void>;

  // Exclusive / Curated Albums (Album Nhạc Hay - Strict Isolation)
  exclusiveAlbums: ExclusiveAlbum[];
  selectedAlbum: ExclusiveAlbum | null;
  setSelectedAlbum: (album: ExclusiveAlbum | null) => void;
  addExclusiveAlbum: (albumData: Omit<ExclusiveAlbum, 'id' | 'createdAt' | 'songs'>) => Promise<ExclusiveAlbum>;
  updateExclusiveAlbum: (id: string, albumData: Partial<ExclusiveAlbum>) => Promise<void>;
  deleteExclusiveAlbum: (id: string) => Promise<void>;
  addSongToAlbum: (albumId: string, songData: Omit<AlbumSong, 'id' | 'albumId' | 'createdAt'>) => Promise<AlbumSong>;
  updateSongInAlbum: (albumId: string, songId: string, songData: Partial<AlbumSong>) => Promise<void>;
  removeSongFromAlbum: (albumId: string, songId: string) => Promise<void>;
  reorderSongInAlbum: (albumId: string, songId: string, direction: 'up' | 'down') => Promise<void>;
  moveSongBetweenAlbums: (sourceAlbumId: string, targetAlbumId: string, songId: string) => Promise<void>;
  seedDefaultAlbums: () => Promise<{ success: boolean; error?: string }>;
  syncExclusiveAlbumsToFirebase: () => Promise<{ success: boolean; rtdb: boolean; firestore: boolean; error?: string }>;
  playAlbumTrack: (track: AlbumSong, album: ExclusiveAlbum, shuffle?: boolean) => void;
  playCustomPool: (poolList: Song[], sourceName: string, shuffleMode?: boolean, startSong?: Song) => void;

  // Artist Biographies (Tiểu Sử Ca Sĩ)
  artistBios: ArtistBio[];
  selectedArtistName: string | null;
  setSelectedArtistName: (name: string | null) => void;
  navigateToArtist: (artistName: string) => void;
  upsertArtistBio: (
    bio: ArtistBio,
    options?: { syncSongCovers?: boolean; previousArtistName?: string }
  ) => Promise<{ updatedSongCount: number; updatedAlbumTrackCount: number }>;
  deleteArtistBio: (id: string) => Promise<void>;
  syncArtistsFromCatalog: (force?: boolean) => Promise<{ created: number; removedDemos: number }>;
  adminArtistJumpTarget: ArtistBio | null;
  openArtistEditInAdmin: (artist: ArtistBio) => void;
  clearAdminArtistJumpTarget: () => void;

  // Artist Follow & New Song Notifications
  followedArtists: string[];
  isFollowingArtist: (artistName?: string | null) => boolean;
  toggleFollowArtist: (artistName: string) => void;
  artistNotifications: ArtistNewSongNotification[];
  unreadNotificationCount: number;
  activeNewSongToast: ArtistNewSongNotification | null;
  dismissNewSongToast: () => void;
  markNotificationRead: (notificationId: string) => void;
  markAllNotificationsRead: () => void;
  markArtistNotificationsRead: (artistName: string) => void;
  clearArtistNotifications: () => void;
  playNotificationSong: (notification: ArtistNewSongNotification) => void;

  // Daily Check-In (Điểm danh hằng ngày + thưởng ngày lễ)
  dailyCheckInState: DailyCheckInState;
  hasCheckedInToday: boolean;
  isDailyCheckInModalOpen: boolean;
  setIsDailyCheckInModalOpen: (open: boolean) => void;
  isClaimingCheckIn: boolean;
  todayCheckInPreview: CheckInRewardBreakdown;
  nextStreakIfClaimToday: number;
  claimDailyCheckIn: () => Promise<{ success: boolean; message: string; reward?: CheckInRewardBreakdown }>;

  // Playback error / network notice toast
  playbackNotice: PlaybackNotice | null;
  dismissPlaybackNotice: () => void;
}

const MusicContext = createContext<MusicContextType | null>(null);

const SITE_SETTINGS_CACHE_KEY = 'xuanken_site_settings_cache';
const SONGS_CACHE_KEY = 'xuanken_public_songs_cache_v1';
const ALBUMS_CACHE_KEY = 'xuanken_exclusive_albums_cache_v1';
const ARTIST_BIOS_CACHE_KEY = 'xuanken_artist_bios_cache_v1';
const FOLLOWED_ARTISTS_CACHE_PREFIX = 'xuanken_followed_artists_v1_';
const ARTIST_NOTIFS_CACHE_PREFIX = 'xuanken_artist_notifs_v1_';

const readCachedFollowedArtists = (uid?: string | null): string[] => {
  try {
    const raw = localStorage.getItem(`${FOLLOWED_ARTISTS_CACHE_PREFIX}${uid || 'guest'}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return Array.from(
          new Set(parsed.map((x) => normalizeArtistKey(String(x || ''))).filter(Boolean))
        );
      }
    }
  } catch {}
  return [];
};

const writeCachedFollowedArtists = (uid: string | null | undefined, list: string[]) => {
  try {
    localStorage.setItem(`${FOLLOWED_ARTISTS_CACHE_PREFIX}${uid || 'guest'}`, JSON.stringify(list));
  } catch {}
};

const readCachedArtistNotifs = (
  uid?: string | null
): { notifications: ArtistNewSongNotification[]; seenSongIdsByArtist: Record<string, string[]> } => {
  try {
    const raw = localStorage.getItem(`${ARTIST_NOTIFS_CACHE_PREFIX}${uid || 'guest'}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
          seenSongIdsByArtist:
            parsed.seenSongIdsByArtist && typeof parsed.seenSongIdsByArtist === 'object'
              ? parsed.seenSongIdsByArtist
              : {},
        };
      }
    }
  } catch {}
  return { notifications: [], seenSongIdsByArtist: {} };
};

const writeCachedArtistNotifs = (
  uid: string | null | undefined,
  notifications: ArtistNewSongNotification[],
  seenSongIdsByArtist: Record<string, string[]>
) => {
  try {
    localStorage.setItem(
      `${ARTIST_NOTIFS_CACHE_PREFIX}${uid || 'guest'}`,
      JSON.stringify({
        notifications: (notifications || []).slice(0, 50),
        seenSongIdsByArtist: seenSongIdsByArtist || {},
      })
    );
  } catch {}
};

const EMPTY_CHECKIN_STATE: DailyCheckInState = {
  lastCheckInDate: '',
  streak: 0,
  totalCheckIns: 0,
  totalEarned: 0,
  pendingWalletSyncAmount: 0,
  claimedDates: [],
  history: [],
};

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  siteName: '',
  siteSlogan: '',
  logoUrl: 'https://res.cloudinary.com/karaokenbpro-ga/image/upload/v1795941777/IMAGE/LOGOOFFICIAL.webp',
  faviconUrl: 'https://res.cloudinary.com/karaokenbpro-ga/image/upload/v1795941777/IMAGE/LOGOOFFICIAL.webp',
  defaultStartingBalance: 500000,
  defaultSongPrice: 20000,
  minListenDurationSeconds: 5,
  dailyCheckInReward: 10000,
  holidayCheckInBonus: 10000,
};

const readCachedSiteSettings = (): SiteSettings => {
  try {
    const raw = localStorage.getItem(SITE_SETTINGS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const merged: SiteSettings = {
          ...DEFAULT_SITE_SETTINGS,
          ...parsed,
          ...(typeof parsed.logoUrl === 'string' && parsed.logoUrl
            ? { logoUrl: normalizeLegacyLogoUrl(parsed.logoUrl) }
            : {}),
          ...(typeof parsed.faviconUrl === 'string' && parsed.faviconUrl
            ? { faviconUrl: normalizeLegacyLogoUrl(parsed.faviconUrl) }
            : {}),
        };
        if (merged.logoUrl !== parsed.logoUrl || merged.faviconUrl !== parsed.faviconUrl) {
          writeCachedSiteSettings(merged);
        }
        return merged;
      }
    }
  } catch (e) {}
  return DEFAULT_SITE_SETTINGS;
};

const writeCachedSiteSettings = (settings: SiteSettings) => {
  try {
    localStorage.setItem(SITE_SETTINGS_CACHE_KEY, JSON.stringify(settings));
  } catch (e) {}
};

const readCachedSongs = (): Song[] => {
  try {
    const raw = localStorage.getItem(SONGS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        let changed = false;
        const normalized = parsed.map((s: any) => {
          if (s && typeof s.coverImage === 'string' && s.coverImage) {
            const nextCover = normalizeLegacyLogoUrl(s.coverImage);
            if (nextCover !== s.coverImage) {
              changed = true;
              return { ...s, coverImage: nextCover };
            }
          }
          return s;
        });
        if (changed) {
          localStorage.setItem(SONGS_CACHE_KEY, JSON.stringify(normalized));
        }
        return normalized;
      }
    }
  } catch (e) {}
  return [];
};

const writeCachedSongs = (list: Song[]) => {
  try {
    // Strip protected 128/320 urls in public localStorage cache
    const lean = list.map(({ mp3_128Url, mp3Url, wavUrl, lrcRaw, lyrics, ...rest }) => ({
      ...rest,
      coverImage: normalizeLegacyLogoUrl(rest.coverImage),
      lyrics: [],
      lrcRaw: '',
    }));
    localStorage.setItem(SONGS_CACHE_KEY, JSON.stringify(lean));
  } catch (e) {}
};

const readCachedAlbums = (): ExclusiveAlbum[] => {
  try {
    const raw = localStorage.getItem(ALBUMS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        let changed = false;
        const normalized = parsed.map((alb: any) => {
          if (!alb || typeof alb !== 'object') return alb;
          let albChanged = false;
          const nextCover = typeof alb.coverImage === 'string' ? normalizeLegacyLogoUrl(alb.coverImage) : alb.coverImage;
          if (nextCover !== alb.coverImage) albChanged = true;
          const nextSongs = Array.isArray(alb.songs)
            ? alb.songs.map((s: any) => {
                if (s && typeof s.coverImage === 'string' && s.coverImage) {
                  const sc = normalizeLegacyLogoUrl(s.coverImage);
                  if (sc !== s.coverImage) {
                    albChanged = true;
                    return { ...s, coverImage: sc };
                  }
                }
                return s;
              })
            : alb.songs;
          if (albChanged) {
            changed = true;
            return { ...alb, coverImage: nextCover, songs: nextSongs };
          }
          return alb;
        });
        if (changed) {
          localStorage.setItem(ALBUMS_CACHE_KEY, JSON.stringify(normalized));
        }
        return normalized;
      }
    }
  } catch (e) {}
  return [];
};

const writeCachedAlbums = (list: ExclusiveAlbum[]) => {
  try {
    localStorage.setItem(ALBUMS_CACHE_KEY, JSON.stringify(list));
  } catch (e) {}
};

const readCachedArtistBios = (): ArtistBio[] => {
  try {
    const raw = localStorage.getItem(ARTIST_BIOS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((b: any) => b && typeof b === 'object' && b.name);
      }
    }
  } catch (e) {}
  return [];
};

const writeCachedArtistBios = (list: ArtistBio[]) => {
  try {
    localStorage.setItem(ARTIST_BIOS_CACHE_KEY, JSON.stringify(list));
  } catch (e) {}
};

export const MusicProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [songs, setSongs] = useState<Song[]>(() => readCachedSongs());
  const songMastersRef = useRef<Record<string, { mp3_128Url?: string; mp3Url?: string }>>({});
  const [currentSong, setCurrentSong] = useState<Song | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(210);
  const [volume, setVolumeState] = useState<number>(1.0);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isShuffle, setIsShuffle] = useState<boolean>(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('all');
  const [queue, setQueue] = useState<Song[]>([]);
  const [history, setHistory] = useState<Song[]>([]);
  const [likedSongIds, setLikedSongIds] = useState<string[]>([]);
  const [likedAlbumIds, setLikedAlbumIds] = useState<string[]>([]);
  const [followedArtists, setFollowedArtists] = useState<string[]>(() => readCachedFollowedArtists(undefined));
  const followedArtistsRef = useRef<string[]>(followedArtists);
  const [artistNotifications, setArtistNotifications] = useState<ArtistNewSongNotification[]>(
    () => readCachedArtistNotifs(undefined).notifications
  );
  const artistNotificationsRef = useRef<ArtistNewSongNotification[]>(artistNotifications);
  const seenArtistSongIdsRef = useRef<Record<string, string[]>>(
    readCachedArtistNotifs(undefined).seenSongIdsByArtist
  );
  const [activeNewSongToast, setActiveNewSongToast] = useState<ArtistNewSongNotification | null>(null);
  const newSongToastTimerRef = useRef<number | null>(null);
  const [playbackNotice, setPlaybackNotice] = useState<PlaybackNotice | null>(null);
  const playbackNoticeTimerRef = useRef<number | null>(null);
  const hasLoadedCatalogSongsRef = useRef<boolean>(false);
  const [purchasedSongIds, setPurchasedSongIds] = useState<string[]>([]);
  const [blockedSongIds, setBlockedSongIds] = useState<string[]>([]);
  const [userBalance, setUserBalance] = useState<number>(0);
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(() => readCachedSiteSettings());
  const [theme, setThemeState] = useState<ThemeId>('purple');
  const [isSnowEnabled, setIsSnowEnabledState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('xuanken_snow_enabled');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [activeDesktopTab, setActiveDesktopTabState] = useState<ActiveDesktopTab>('discover');
  const [tabHistory, setTabHistory] = useState<ActiveDesktopTab[]>(['discover']);
  const [tabHistoryIndex, setTabHistoryIndex] = useState<number>(0);

  const setActiveDesktopTab = (newTab: ActiveDesktopTab) => {
    setActiveDesktopTabState(newTab);
    setTabHistory((prev) => {
      const upToCurrent = prev.slice(0, tabHistoryIndex + 1);
      if (upToCurrent.length > 0 && upToCurrent[upToCurrent.length - 1] === newTab) {
        return upToCurrent;
      }
      const updated = [...upToCurrent, newTab];
      setTabHistoryIndex(updated.length - 1);
      return updated;
    });
  };
  const [activeMobileTab, setActiveMobileTab] = useState<ActiveMobileTab>('discover');
  const [isLyricsOpen, setIsLyricsOpen] = useState<boolean>(false);
  const [isQueueDrawerOpen, setIsQueueDrawerOpen] = useState<boolean>(false);
  const [isThemeModalOpen, setIsThemeModalOpen] = useState<boolean>(false);
  const [isSleepTimerModalOpen, setIsSleepTimerModalOpen] = useState<boolean>(false);
  const [isMobileFullPlayerOpen, setIsMobileFullPlayerOpen] = useState<boolean>(false);
  const [isDemoLimitModalOpen, setIsDemoLimitModalOpen] = useState<boolean>(false);
  const [isBuyModalOpen, setIsBuyModalOpen] = useState<boolean>(false);
  const [isTopUpModalOpen, setIsTopUpModalOpen] = useState<boolean>(false);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState<boolean>(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState<boolean>(false);
  const [songToBuy, setSongToBuy] = useState<Song | null>(null);
  const [selectedLrcSong, setSelectedLrcSong] = useState<Song | null>(null);
  const [sleepTimerMinutes, setSleepTimerMinutes] = useState<number | null>(null);
  const [sleepTimerRemainingSeconds, setSleepTimerRemainingSeconds] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [playbackSource, setPlaybackSource] = useState<string>('Bài hát gợi ý');

  // Audio Playback Settings: Format & Crossfade (Firebase Synced)
  const [preferredAudioFormat, setPreferredAudioFormatState] = useState<AudioFormat>('128');
  const [songFormatMap, setSongFormatMap] = useState<Record<string, AudioFormat>>({});
  const [isDownloadModalOpen, setIsDownloadModalOpen] = useState<boolean>(false);
  const [songToDownload, setSongToDownload] = useState<Song | null>(null);
  const [playbackRate, setPlaybackRateState] = useState<number>(1.0);
  const [crossfadeDuration, setCrossfadeDurationState] = useState<number>(3);
  const [isAudioSettingsModalOpen, setIsAudioSettingsModalOpen] = useState<boolean>(false);

  const openDownloadModal = (song: Song) => {
    setSongToDownload(song);
    setIsDownloadModalOpen(true);
  };

  const setSongAudioFormat = (songId: string, format: AudioFormat) => {
    const normalized = normalizeAudioFormat(format);
    setSongFormatMap((prev) => {
      const updated = { ...prev, [songId]: normalized };
      MusicService.saveAudioSettings(preferredAudioFormat, updated, currentUser?.uid, crossfadeDuration);
      return updated;
    });
  };

  // Playlists
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  const [isPlaylistModalOpen, setIsPlaylistModalOpen] = useState<boolean>(false);
  const [songForPlaylistModal, setSongForPlaylistModal] = useState<Song | null>(null);

  // Share & Deep Linking
  const [isShareModalOpen, setIsShareModalOpen] = useState<boolean>(false);
  const [songToShare, setSongToShare] = useState<Song | null>(null);
  const [openedViaPermalinkSong, setOpenedViaPermalinkSong] = useState<Song | null>(null);
  const dismissDeepLinkBanner = () => setOpenedViaPermalinkSong(null);

  // Vouchers

  // Vouchers
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [viewMode, setViewMode] = useState<'auto' | 'pc' | 'mobile'>('auto');
  const [windowWidth, setWindowWidth] = useState<number>(window.innerWidth);

  // Auth & Members
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(true);
  const [members, setMembers] = useState<AppUser[]>([]);

  const [activePlaylistSongs, setActivePlaylistSongs] = useState<Song[]>([]);

  // Exclusive / Curated Albums (Album Nhạc Hay - Strict Isolation)
  const [exclusiveAlbums, setExclusiveAlbums] = useState<ExclusiveAlbum[]>(() => readCachedAlbums());
  const [selectedAlbum, setSelectedAlbum] = useState<ExclusiveAlbum | null>(null);

  // Daily Check-In State
  const [dailyCheckInState, setDailyCheckInState] = useState<DailyCheckInState>(EMPTY_CHECKIN_STATE);
  const dailyCheckInRef = useRef<DailyCheckInState>(EMPTY_CHECKIN_STATE);
  const memberBaseBalanceRef = useRef<number>(0);
  const hasMigratedLegacyLogosRef = useRef<boolean>(false);
  const [isDailyCheckInModalOpen, setIsDailyCheckInModalOpen] = useState<boolean>(false);
  const [isClaimingCheckIn, setIsClaimingCheckIn] = useState<boolean>(false);

  // Artist Biographies (Tiểu Sử Ca Sĩ)
  const [artistBios, setArtistBios] = useState<ArtistBio[]>(() => readCachedArtistBios());
  const artistBiosRef = useRef<ArtistBio[]>(artistBios);
  const hasLoadedArtistBiosRef = useRef<boolean>(false);
  const suppressedAutoArtistKeysRef = useRef<Set<string>>(new Set());
  const pendingDemoDeletesRef = useRef<Set<string>>(new Set());
  const pendingAutoUpsertsRef = useRef<Map<string, ArtistBio>>(new Map());
  const isSyncingCatalogArtistsRef = useRef<boolean>(false);
  const [selectedArtistName, setSelectedArtistName] = useState<string | null>(null);
  const [adminArtistJumpTarget, setAdminArtistJumpTarget] = useState<ArtistBio | null>(null);

  useEffect(() => {
    artistBiosRef.current = artistBios;
  }, [artistBios]);

  const navigateToArtist = (artistName: string) => {
    const cleanName = (artistName || '').trim();
    if (!cleanName) return;
    setSelectedArtistName(cleanName);
    setActiveDesktopTab('artists');
    setActiveMobileTab('artists');
  };

  const openArtistEditInAdmin = (artist: ArtistBio) => {
    setAdminArtistJumpTarget(artist);
    setActiveDesktopTab('admin');
    setActiveMobileTab('admin');
  };

  const clearAdminArtistJumpTarget = () => {
    setAdminArtistJumpTarget(null);
  };

  const isCurrentUserAdmin = () =>
    Boolean(
      currentUser?.role === 'admin' ||
        isSuperAdminEmail(currentUser?.email) ||
        (auth.currentUser?.email && isSuperAdminEmail(auth.currentUser.email))
    );

  const upsertArtistBio = async (
    bio: ArtistBio,
    options?: { syncSongCovers?: boolean; previousArtistName?: string }
  ): Promise<{ updatedSongCount: number; updatedAlbumTrackCount: number }> => {
    const key = normalizeArtistKey(bio.name);
    const prevKey = options?.previousArtistName ? normalizeArtistKey(options.previousArtistName) : '';
    const prevBio = artistBiosRef.current.find(
      (b) =>
        b.id === bio.id ||
        (key && normalizeArtistKey(b.name) === key) ||
        (prevKey && normalizeArtistKey(b.name) === prevKey)
    );

    if (key) {
      suppressedAutoArtistKeysRef.current.delete(key);
    }
    pendingAutoUpsertsRef.current.delete(bio.id);

    const nextCover = normalizeLegacyLogoUrl(bio.avatarUrl) || (bio.avatarUrl || '').trim();
    const normalizedBio: ArtistBio = nextCover ? { ...bio, avatarUrl: nextCover } : bio;

    const res = await MusicService.upsertArtistBio(normalizedBio);
    if (!res.success && res.error) {
      throw new Error(res.error);
    }

    setArtistBios((prev) => {
      const idx = prev.findIndex(
        (b) => b.id === normalizedBio.id || normalizeArtistKey(b.name) === key
      );
      let updated: ArtistBio[];
      if (idx >= 0) {
        updated = [...prev];
        updated[idx] = normalizedBio;
      } else {
        updated = [...prev, normalizedBio];
      }
      artistBiosRef.current = updated;
      writeCachedArtistBios(updated);
      return updated;
    });

    const prevAvatar = normalizeLegacyLogoUrl(prevBio?.avatarUrl) || (prevBio?.avatarUrl || '').trim();
    const avatarChanged = Boolean(nextCover) && (!prevBio || prevAvatar !== nextCover);
    const shouldSyncCovers =
      Boolean(nextCover) &&
      (options?.syncSongCovers !== undefined ? options.syncSongCovers : avatarChanged);

    let updatedSongCount = 0;
    let updatedAlbumTrackCount = 0;

    if (shouldSyncCovers) {
      const targetNames = Array.from(
        new Set(
          [normalizedBio.name, options?.previousArtistName, prevBio?.name]
            .map((n) => (n || '').trim())
            .filter(Boolean)
        )
      );
      const matchesArtist = (artistsStr?: string) =>
        targetNames.some((targetName) => songHasArtist(artistsStr, targetName));

      // 1. Update all matching songs in the main catalog
      const currentSongs = songsRef.current;
      const changedSongIds: string[] = [];
      const updatedSongs = currentSongs.map((s) => {
        if (matchesArtist(s.artists) && (s.coverImage || '').trim() !== nextCover) {
          changedSongIds.push(s.id);
          return { ...s, coverImage: nextCover };
        }
        return s;
      });
      updatedSongCount = changedSongIds.length;

      if (updatedSongCount > 0) {
        songsRef.current = updatedSongs;
        setSongs(updatedSongs);
        writeCachedSongs(updatedSongs);
      }

      // 2. Update all matching tracks in exclusive albums
      const currentAlbums = exclusiveAlbumsRef.current;
      const changedAlbumTrackIds = new Set<string>();
      const updatedAlbumMap = new Map<string, ExclusiveAlbum>();
      const updatedAlbums = currentAlbums.map((alb) => {
        if (!Array.isArray(alb.songs) || alb.songs.length === 0) return alb;
        let albumModified = false;
        const nextTracks = alb.songs.map((track) => {
          if (matchesArtist(track.artists) && (track.coverImage || '').trim() !== nextCover) {
            albumModified = true;
            changedAlbumTrackIds.add(track.id);
            return { ...track, coverImage: nextCover };
          }
          return track;
        });
        if (!albumModified) return alb;
        const nextAlbum = { ...alb, songs: nextTracks };
        updatedAlbumMap.set(alb.id, nextAlbum);
        return nextAlbum;
      });
      updatedAlbumTrackCount = changedAlbumTrackIds.size;

      if (updatedAlbumTrackCount > 0) {
        exclusiveAlbumsRef.current = updatedAlbums;
        setExclusiveAlbums(updatedAlbums);
        writeCachedAlbums(updatedAlbums);
        setSelectedAlbum((prev) => (prev && updatedAlbumMap.has(prev.id) ? updatedAlbumMap.get(prev.id)! : prev));
      }

      // 3. Immediately update live playback state (currentSong, queue, history)
      const changedSongIdSet = new Set(changedSongIds);
      const shouldUpdatePlayableCover = (item: Song) =>
        changedSongIdSet.has(item.id) ||
        changedAlbumTrackIds.has(item.id) ||
        (matchesArtist(item.artists) && (item.coverImage || '').trim() !== nextCover);

      setCurrentSong((cur) => (cur && shouldUpdatePlayableCover(cur) ? { ...cur, coverImage: nextCover } : cur));
      setQueue((prev) => {
        let modified = false;
        const next = prev.map((q) => {
          if (shouldUpdatePlayableCover(q)) {
            modified = true;
            return { ...q, coverImage: nextCover };
          }
          return q;
        });
        if (modified) queueRef.current = next;
        return modified ? next : prev;
      });
      setHistory((prev) => {
        let modified = false;
        const next = prev.map((h) => {
          if (shouldUpdatePlayableCover(h)) {
            modified = true;
            return { ...h, coverImage: nextCover };
          }
          return h;
        });
        if (modified) historyRef.current = next;
        return modified ? next : prev;
      });

      // 4. Persist cover updates to Firebase RTDB & Firestore
      await Promise.all([
        updatedSongCount > 0 ? MusicService.updateSongsCoverImage(changedSongIds, nextCover) : Promise.resolve(),
        updatedAlbumTrackCount > 0 ? MusicService.saveExclusiveAlbums(updatedAlbums) : Promise.resolve(),
      ]);
    }

    return { updatedSongCount, updatedAlbumTrackCount };
  };

  const deleteArtistBio = async (id: string) => {
    const target = artistBiosRef.current.find((b) => b.id === id);
    if (target) {
      const key = normalizeArtistKey(target.name);
      if (key) {
        suppressedAutoArtistKeysRef.current.add(key);
      }
    }
    pendingAutoUpsertsRef.current.delete(id);
    pendingDemoDeletesRef.current.delete(id);

    await MusicService.deleteArtistBio(id);
    setArtistBios((prev) => {
      const updated = prev.filter((b) => b.id !== id);
      artistBiosRef.current = updated;
      writeCachedArtistBios(updated);
      return updated;
    });
    if (selectedArtistName && target && normalizeArtistKey(target.name) === normalizeArtistKey(selectedArtistName)) {
      setSelectedArtistName(null);
    }
  };

  const ensureArtistsFromStrings = async (artistsStr?: string, coverImage?: string) => {
    const names = parseArtistNames(artistsStr);
    if (names.length === 0) return;

    const current = artistBiosRef.current;
    const validExistingKeys = new Set(
      current
        .filter((b) => !isUntouchedLegacyDemoArtistBio(b))
        .map((b) => normalizeArtistKey(b.name))
    );

    const newlyCreated: ArtistBio[] = [];
    for (const rawName of names) {
      const key = normalizeArtistKey(rawName);
      if (!key) continue;
      suppressedAutoArtistKeysRef.current.delete(key);
      if (validExistingKeys.has(key)) continue;
      validExistingKeys.add(key);
      newlyCreated.push(buildAutoArtistBio(rawName, coverImage));
    }

    if (newlyCreated.length === 0) return;

    const createdKeys = new Set(newlyCreated.map((b) => normalizeArtistKey(b.name)));
    const nextList = [
      ...current.filter(
        (b) => !(isUntouchedLegacyDemoArtistBio(b) && createdKeys.has(normalizeArtistKey(b.name)))
      ),
      ...newlyCreated,
    ];
    artistBiosRef.current = nextList;
    writeCachedArtistBios(nextList);
    setArtistBios(nextList);

    const canPersist = isCurrentUserAdmin();
    for (const b of newlyCreated) {
      if (canPersist) {
        await MusicService.upsertArtistBio(b).catch(() => {
          pendingAutoUpsertsRef.current.set(b.id, b);
        });
      } else {
        pendingAutoUpsertsRef.current.set(b.id, b);
      }
    }
  };

  const syncArtistsFromCatalog = async (
    force: boolean = false
  ): Promise<{ created: number; removedDemos: number }> => {
    if (isSyncingCatalogArtistsRef.current) {
      return { created: 0, removedDemos: 0 };
    }
    if (force) {
      suppressedAutoArtistKeysRef.current.clear();
    }

    const songsPool = songsRef.current;
    const albumsPool = exclusiveAlbumsRef.current;
    const catalogArtists = extractCatalogArtists(songsPool, albumsPool);
    const catalogKeys = new Set(catalogArtists.map((a) => a.key));
    const currentBios = artistBiosRef.current;

    const demosToRemove = currentBios.filter(
      (b) =>
        LEGACY_DEMO_ARTIST_IDS.has(b.id) &&
        (isUntouchedLegacyDemoArtistBio(b) || !catalogKeys.has(normalizeArtistKey(b.name)))
    );

    const demoRemoveIds = new Set(demosToRemove.map((b) => b.id));
    const keptBios = currentBios.filter((b) => !demoRemoveIds.has(b.id));
    const existingKeys = new Set(keptBios.map((b) => normalizeArtistKey(b.name)));

    const newBios: ArtistBio[] = [];
    for (const art of catalogArtists) {
      if (!existingKeys.has(art.key) && !suppressedAutoArtistKeysRef.current.has(art.key)) {
        existingKeys.add(art.key);
        newBios.push(buildAutoArtistBio(art.name, art.sampleCover));
      }
    }

    for (const demo of demosToRemove) {
      pendingDemoDeletesRef.current.add(demo.id);
    }
    for (const created of newBios) {
      pendingAutoUpsertsRef.current.set(created.id, created);
    }

    if (demosToRemove.length > 0 || newBios.length > 0) {
      const nextBios = [...keptBios, ...newBios];
      artistBiosRef.current = nextBios;
      writeCachedArtistBios(nextBios);
      setArtistBios(nextBios);
    }

    const canPersist = isCurrentUserAdmin();
    if (
      canPersist &&
      (pendingDemoDeletesRef.current.size > 0 || pendingAutoUpsertsRef.current.size > 0)
    ) {
      isSyncingCatalogArtistsRef.current = true;
      try {
        const idsToDelete = Array.from(pendingDemoDeletesRef.current);
        if (idsToDelete.length > 0) {
          await Promise.all(
            idsToDelete.map(async (id) => {
              try {
                await MusicService.deleteArtistBio(id);
                pendingDemoDeletesRef.current.delete(id);
              } catch {}
            })
          );
        }

        const biosToSave = Array.from(pendingAutoUpsertsRef.current.values());
        if (biosToSave.length > 0) {
          await Promise.all(
            biosToSave.map(async (bio) => {
              const res = await MusicService.upsertArtistBio(bio);
              if (res.success) {
                pendingAutoUpsertsRef.current.delete(bio.id);
              }
            })
          );
        }
      } finally {
        isSyncingCatalogArtistsRef.current = false;
      }
    }

    return {
      created: newBios.length,
      removedDemos: demosToRemove.length,
    };
  };

  const canGoBack = Boolean(selectedAlbum) || Boolean(selectedArtistName) || Boolean(selectedPlaylist) || tabHistoryIndex > 0;
  const canGoForward = tabHistoryIndex < tabHistory.length - 1;

  const navigateBack = () => {
    if (selectedAlbum) {
      setSelectedAlbum(null);
      return;
    }
    if (selectedArtistName) {
      setSelectedArtistName(null);
      return;
    }
    if (selectedPlaylist) {
      setSelectedPlaylist(null);
      return;
    }
    if (tabHistoryIndex > 0) {
      const newIdx = tabHistoryIndex - 1;
      setTabHistoryIndex(newIdx);
      setActiveDesktopTabState(tabHistory[newIdx]);
    }
  };

  const navigateForward = () => {
    if (tabHistoryIndex < tabHistory.length - 1) {
      const newIdx = tabHistoryIndex + 1;
      setTabHistoryIndex(newIdx);
      setActiveDesktopTabState(tabHistory[newIdx]);
    }
  };

  const timerRef = useRef<number | null>(null);
  // Requirement 8: Nghe đủ 5 giây trở lên mới tính là 1 lượt nghe
  const hasCountedPlayRef = useRef<boolean>(false);
  const lastEndedTimestampRef = useRef<number>(0);
  // Requirement 4: Track recently played songs in random/shuffle mode to prevent ping-ponging (e.g. 1 -> 2 -> 1)
  const recentPlayedIdsRef = useRef<string[]>([]);

  // Synchronized refs to eliminate stale closure bugs during continuous audio playback
  const repeatModeRef = useRef<RepeatMode>(repeatMode);
  const isShuffleRef = useRef<boolean>(isShuffle);
  const currentSongRef = useRef<Song | null>(currentSong);
  const songsRef = useRef<Song[]>(songs);
  const queueRef = useRef<Song[]>(queue);
  const historyRef = useRef<Song[]>(history);
  const blockedSongIdsRef = useRef<string[]>(blockedSongIds);
  const purchasedSongIdsRef = useRef<string[]>(purchasedSongIds);
  const activePlaylistSongsRef = useRef<Song[]>(activePlaylistSongs);
  const activePoolModeRef = useRef<'catalog' | 'album' | 'playlist'>('catalog');
  const exclusiveAlbumsRef = useRef<ExclusiveAlbum[]>(exclusiveAlbums);
  const handleSongEndRef = useRef<() => void>(() => {});
  const nextSongRef = useRef<(isAutoAdvance?: boolean) => void>(() => {});
  const prevSongRef = useRef<() => void>(() => {});
  const seekToRef = useRef<(seconds: number) => void>(() => {});
  const consecutiveAudioErrorsRef = useRef<number>(0);
  const isManualSelectionRef = useRef<boolean>(true);
  const isAdminRef = useRef<boolean>(false);
  const preloadedUrlRef = useRef<string | null>(null);
  const sleepTimerEndAtRef = useRef<number | null>(null);

  const showPlaybackNotice = (title: string, message: string, type: 'error' | 'offline' | 'info' = 'error') => {
    if (playbackNoticeTimerRef.current !== null) {
      window.clearTimeout(playbackNoticeTimerRef.current);
      playbackNoticeTimerRef.current = null;
    }
    const id = Date.now();
    setPlaybackNotice({ id, title, message, type });
    playbackNoticeTimerRef.current = window.setTimeout(() => {
      setPlaybackNotice((cur) => (cur?.id === id ? null : cur));
      playbackNoticeTimerRef.current = null;
    }, 6500);
  };

  const dismissPlaybackNotice = () => {
    if (playbackNoticeTimerRef.current !== null) {
      window.clearTimeout(playbackNoticeTimerRef.current);
      playbackNoticeTimerRef.current = null;
    }
    setPlaybackNotice(null);
  };

  useEffect(() => { repeatModeRef.current = repeatMode; }, [repeatMode]);
  useEffect(() => { isShuffleRef.current = isShuffle; }, [isShuffle]);
  useEffect(() => { currentSongRef.current = currentSong; }, [currentSong]);
  useEffect(() => { songsRef.current = songs; }, [songs]);
  useEffect(() => { queueRef.current = queue; }, [queue]);
  useEffect(() => { historyRef.current = history; }, [history]);
  useEffect(() => { blockedSongIdsRef.current = blockedSongIds; }, [blockedSongIds]);
  useEffect(() => { purchasedSongIdsRef.current = purchasedSongIds; }, [purchasedSongIds]);
  useEffect(() => { activePlaylistSongsRef.current = activePlaylistSongs; }, [activePlaylistSongs]);
  useEffect(() => { exclusiveAlbumsRef.current = exclusiveAlbums; }, [exclusiveAlbums]);

  const updateSiteSettings = async (partial: Partial<SiteSettings>) => {
    const updated: SiteSettings = { ...siteSettings, ...partial };
    setSiteSettings(updated);
    writeCachedSiteSettings(updated);
    await MusicService.saveSiteSettings(updated);
    if (updated.siteName) {
      document.title = updated.siteSlogan
        ? `${updated.siteName} - ${updated.siteSlogan}`
        : updated.siteName;
    }
    if (updated.faviconUrl) {
      let link: HTMLLinkElement | null = document.querySelector("link[rel*='icon']");
      if (!link) {
        link = document.createElement('link');
        link.type = 'image/x-icon';
        link.rel = 'shortcut icon';
        document.head.appendChild(link);
      }
      link.href = updated.faviconUrl;
    }
  };

  // Resize listener
  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const effectiveIsMobile = viewMode === 'mobile' || (viewMode === 'auto' && windowWidth < 768);

  // Apply Theme
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Weekly Top Plays (Requirement 22)
  const [currentWeekKey] = useState<string>(() => {
    const d = new Date();
    const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
    return `${date.getUTCFullYear()}-W${weekNo}`;
  });

  const [weeklyPlays, setWeeklyPlays] = useState<Record<string, number>>({});

  // Fetch weekly plays one-shot on startup/week change (optimistic updates handle local increments)
  useEffect(() => {
    let cancelled = false;
    MusicService.fetchWeeklyPlays(currentWeekKey)
      .then((plays) => {
        if (!cancelled && plays) setWeeklyPlays(plays);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentWeekKey]);

  // Firebase Auth State Listener & Real-time Device Sync
  useEffect(() => {
    let unsubUserProfile: (() => void) | null = null;
    let unsubUserPlaylists: (() => void) | null = null;
    let unsubDailyCheckIn: (() => void) | null = null;

    const cleanupUserSubs = () => {
      if (unsubUserProfile) {
        unsubUserProfile();
        unsubUserProfile = null;
      }
      if (unsubUserPlaylists) {
        unsubUserPlaylists();
        unsubUserPlaylists = null;
      }
      if (unsubDailyCheckIn) {
        unsubDailyCheckIn();
        unsubDailyCheckIn = null;
      }
    };

    const unsubscribe = onAuthStateChanged(auth, async (fbUser: FirebaseUser | null) => {
      cleanupUserSubs();
      setIsAuthLoading(true);
      if (fbUser) {
        const [
          directMember,
          remoteLikedResult,
          remoteLikedAlbums,
          remoteFollowedArtists,
          remoteNotifState,
          audioSettings,
          loadedCheckIn,
        ] = await Promise.all([
          MusicService.fetchMemberByUid(fbUser.uid),
          MusicService.fetchLikedSongs(fbUser.uid),
          MusicService.fetchLikedAlbums(fbUser.uid),
          MusicService.fetchFollowedArtists(fbUser.uid),
          MusicService.fetchArtistNotifications(fbUser.uid),
          MusicService.fetchAudioSettings(fbUser.uid),
          MusicService.fetchDailyCheckIn(fbUser.uid),
        ]);

        let currentMember = directMember;

        const userEmailClean = (fbUser.email || '').toLowerCase().trim();
        const isPrimaryAdmin = isSuperAdminEmail(userEmailClean);

        if (!currentMember) {
          const determinedRole: 'admin' | 'user' = isPrimaryAdmin ? 'admin' : 'user';
          currentMember = {
            uid: fbUser.uid,
            email: fbUser.email || 'user@xuanken.vn',
            displayName: fbUser.displayName || fbUser.email?.split('@')[0] || (determinedRole === 'admin' ? 'Admin XuanKen' : 'Thành viên'),
            balance: siteSettings?.defaultStartingBalance ?? 500000,
            purchasedSongIds: [],
            likedSongIds: remoteLikedResult?.ids || [],
            likedAlbumIds: remoteLikedAlbums || [],
            blockedSongIds: [],
            role: determinedRole,
            createdAt: new Date().toLocaleDateString('vi-VN'),
          };
          await MusicService.upsertMember(currentMember);
        } else if (isPrimaryAdmin && currentMember.role !== 'admin') {
          currentMember = {
            ...currentMember,
            role: 'admin',
            email: fbUser.email || currentMember.email,
          };
          await MusicService.upsertMember(currentMember);
        }

        const mergedLikes = Array.from(
          new Set([
            ...(Array.isArray(currentMember.likedSongIds) ? currentMember.likedSongIds : []),
            ...(remoteLikedResult?.ids || []),
          ])
        );
        const mergedAlbumLikes = Array.from(
          new Set([
            ...(Array.isArray(currentMember.likedAlbumIds) ? currentMember.likedAlbumIds : []),
            ...(remoteLikedAlbums || []),
          ])
        );
        const localUserFollowed = readCachedFollowedArtists(fbUser.uid);
        const guestFollowed = readCachedFollowedArtists(undefined);
        const mergedFollowed = Array.from(
          new Set([
            ...(Array.isArray(currentMember.followedArtists) ? currentMember.followedArtists : []),
            ...(remoteFollowedArtists || []),
            ...localUserFollowed,
            ...guestFollowed,
          ].map((k) => normalizeArtistKey(k)).filter(Boolean))
        );

        const localNotifCache = readCachedArtistNotifs(fbUser.uid);
        const guestNotifCache = readCachedArtistNotifs(undefined);
        const mergedSeenMap: Record<string, string[]> = {
          ...(guestNotifCache.seenSongIdsByArtist || {}),
          ...(localNotifCache.seenSongIdsByArtist || {}),
          ...(remoteNotifState?.seenSongIdsByArtist || {}),
        };
        const notifMap = new Map<string, ArtistNewSongNotification>();
        [
          ...(remoteNotifState?.notifications || []),
          ...(localNotifCache.notifications || []),
          ...(guestNotifCache.notifications || []),
        ].forEach((n) => {
          if (n && n.id && !notifMap.has(n.id)) {
            notifMap.set(n.id, n);
          }
        });
        const mergedNotifs = Array.from(notifMap.values())
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
          .slice(0, 50);

        followedArtistsRef.current = mergedFollowed;
        setFollowedArtists(mergedFollowed);
        writeCachedFollowedArtists(fbUser.uid, mergedFollowed);

        seenArtistSongIdsRef.current = mergedSeenMap;
        artistNotificationsRef.current = mergedNotifs;
        setArtistNotifications(mergedNotifs);
        writeCachedArtistNotifs(fbUser.uid, mergedNotifs, mergedSeenMap);

        if (guestFollowed.length > 0 && mergedFollowed.length > (remoteFollowedArtists?.length || 0)) {
          MusicService.saveFollowedArtists(fbUser.uid, mergedFollowed);
        }

        currentMember = {
          ...currentMember,
          likedSongIds: mergedLikes,
          likedAlbumIds: mergedAlbumLikes,
          followedArtists: mergedFollowed,
        };

        const resolvedCheckIn: DailyCheckInState = mergeDailyCheckInStates(
          loadedCheckIn,
          null,
          {
            lastCheckInDate: currentMember.lastCheckInDate,
            checkInStreak: currentMember.checkInStreak,
          }
        );
        dailyCheckInRef.current = resolvedCheckIn;
        setDailyCheckInState(resolvedCheckIn);

        if (
          resolvedCheckIn.lastCheckInDate &&
          (!currentMember.lastCheckInDate || resolvedCheckIn.lastCheckInDate > currentMember.lastCheckInDate)
        ) {
          currentMember = {
            ...currentMember,
            lastCheckInDate: resolvedCheckIn.lastCheckInDate,
            checkInStreak: resolvedCheckIn.streak,
          };
        }

        memberBaseBalanceRef.current = currentMember.balance ?? 0;
        const effectiveBal = Math.max(0, memberBaseBalanceRef.current + (resolvedCheckIn.pendingWalletSyncAmount || 0));

        setCurrentUser(currentMember);
        setUserBalance(effectiveBal);
        setPurchasedSongIds(currentMember.purchasedSongIds || []);
        purchasedSongIdsRef.current = currentMember.purchasedSongIds || [];
        setBlockedSongIds(currentMember.blockedSongIds || []);
        setLikedSongIds(mergedLikes);
        setLikedAlbumIds(mergedAlbumLikes);

        const isResolvedAdmin = Boolean(
          isPrimaryAdmin ||
          currentMember.role === 'admin'
        );

        const loadedPlaylists = await MusicService.fetchPlaylists(fbUser.uid, isResolvedAdmin);
        const userFilteredPlaylists = (loadedPlaylists || []).filter(
          (p) => !p.userId || p.userId === fbUser.uid || p.isPublic
        );
        setPlaylists(userFilteredPlaylists);
        setSelectedPlaylist((prev) => (prev ? userFilteredPlaylists.find((p) => p.id === prev.id) || prev : null));

        if (currentMember.theme) {
          setThemeState(currentMember.theme);
        }
        const resolvedFormat = currentMember.preferredAudioFormat || audioSettings?.preferredFormat;
        if (resolvedFormat) {
          setPreferredAudioFormatState(normalizeAudioFormat(resolvedFormat));
        }
        setSongFormatMap(audioSettings?.formatMap || {});
        const resolvedCrossfade =
          currentMember.crossfadeDuration !== undefined
            ? currentMember.crossfadeDuration
            : audioSettings?.crossfadeDuration;
        if (resolvedCrossfade !== undefined) {
          setCrossfadeDurationState(resolvedCrossfade);
          audioEngine.setCrossfadeDuration(resolvedCrossfade);
        }

        // Real-time listener for user's own playlists across PC & Mobile
        unsubUserPlaylists = MusicService.subscribeToPlaylists((allPl) => {
          const filtered = (allPl || []).filter((p) => !p.userId || p.userId === fbUser.uid || p.isPublic);
          setPlaylists(filtered);
          setSelectedPlaylist((prev) => (prev ? filtered.find((p) => p.id === prev.id) || prev : null));
        }, fbUser.uid, isResolvedAdmin);

        // Real-time listener for user profile (balance, liked songs, liked albums, purchased songs, blocked songs, theme, audio prefs)
        unsubUserProfile = MusicService.subscribeToUserProfile(fbUser.uid, (remote) => {
          if (!remote) return;
          setCurrentUser((prev) => (prev ? { ...prev, ...remote } : prev));
          if (typeof remote.balance === 'number') {
            memberBaseBalanceRef.current = remote.balance;
            setUserBalance(Math.max(0, remote.balance + (dailyCheckInRef.current.pendingWalletSyncAmount || 0)));
          }
          if (Array.isArray(remote.purchasedSongIds)) {
            setPurchasedSongIds(remote.purchasedSongIds);
            purchasedSongIdsRef.current = remote.purchasedSongIds;
          }
          if (Array.isArray(remote.likedSongIds)) {
            setLikedSongIds(remote.likedSongIds);
          }
          if (Array.isArray(remote.likedAlbumIds)) {
            setLikedAlbumIds(remote.likedAlbumIds);
          }
          if (Array.isArray(remote.blockedSongIds)) {
            setBlockedSongIds(remote.blockedSongIds);
          }
          if (remote.theme) {
            setThemeState(remote.theme);
          }
          if (remote.preferredAudioFormat) {
            setPreferredAudioFormatState(normalizeAudioFormat(remote.preferredAudioFormat));
          }
          if (typeof remote.crossfadeDuration === 'number') {
            setCrossfadeDurationState(remote.crossfadeDuration);
            audioEngine.setCrossfadeDuration(remote.crossfadeDuration);
          }
          if (remote.lastCheckInDate) {
            const merged = mergeDailyCheckInStates(dailyCheckInRef.current, null, {
              lastCheckInDate: remote.lastCheckInDate,
              checkInStreak: remote.checkInStreak,
            });
            dailyCheckInRef.current = merged;
            setDailyCheckInState(merged);
          }
        });

        // Real-time listener for daily check-in state across devices & API
        unsubDailyCheckIn = MusicService.subscribeToDailyCheckIn(fbUser.uid, (remoteCheckIn) => {
          const merged = mergeDailyCheckInStates(dailyCheckInRef.current, remoteCheckIn);
          dailyCheckInRef.current = merged;
          setDailyCheckInState(merged);
          setUserBalance(Math.max(0, memberBaseBalanceRef.current + (merged.pendingWalletSyncAmount || 0)));
          if (merged.lastCheckInDate) {
            setCurrentUser((prev) =>
              prev
                ? {
                    ...prev,
                    lastCheckInDate: merged.lastCheckInDate,
                    checkInStreak: merged.streak,
                  }
                : prev
            );
          }
        });
      } else {
        memberBaseBalanceRef.current = 0;
        dailyCheckInRef.current = EMPTY_CHECKIN_STATE;
        setDailyCheckInState(EMPTY_CHECKIN_STATE);
        setCurrentUser(null);
        setUserBalance(0);
        setPurchasedSongIds([]);
        purchasedSongIdsRef.current = [];
        setBlockedSongIds([]);
        setLikedSongIds([]);
        setLikedAlbumIds([]);
        const guestFollow = readCachedFollowedArtists(undefined);
        followedArtistsRef.current = guestFollow;
        setFollowedArtists(guestFollow);
        const guestNotifs = readCachedArtistNotifs(undefined);
        seenArtistSongIdsRef.current = guestNotifs.seenSongIdsByArtist;
        artistNotificationsRef.current = guestNotifs.notifications;
        setArtistNotifications(guestNotifs.notifications);
        setPlaylists([]);
        setSelectedPlaylist(null);
        // Fetch guest shared audio settings lazily only when logged out
        MusicService.fetchAudioSettings(undefined).then((settings) => {
          if (settings) {
            if (settings.preferredFormat) setPreferredAudioFormatState(settings.preferredFormat);
            setSongFormatMap(settings.formatMap || {});
            if (settings.crossfadeDuration !== undefined) {
              setCrossfadeDurationState(settings.crossfadeDuration);
              audioEngine.setCrossfadeDuration(settings.crossfadeDuration);
            }
          }
        });
      }
      setIsAuthLoading(false);
    });

    return () => {
      cleanupUserSubs();
      unsubscribe();
    };
  }, []);

  // Keep global songs realtime via 1 RTDB listener; fetch slow-changing metadata in parallel one-shot calls + background refresh
  useEffect(() => {
    let cancelled = false;
    let lastMetaRefreshAt = Date.now();

    const mergeWithAuthorizedMasters = (list: Song[]) => {
      const masters = songMastersRef.current;
      return list.map((s) => {
        const m = masters[s.id];
        if (!m) return s;
        return {
          ...s,
          mp3_128Url: m.mp3_128Url || s.mp3_128Url || '',
          mp3Url: m.mp3Url || s.mp3Url || '',
        };
      });
    };

    const unsubscribeRealtime = MusicService.subscribeToSongs((updatedSongs) => {
      hasLoadedCatalogSongsRef.current = true;
      const raw = updatedSongs || [];
      writeCachedSongs(raw);
      const list = mergeWithAuthorizedMasters(raw);
      setSongs(list);
      setCurrentSong((cur) => {
        if (!cur) return null;
        if (cur.isAlbumTrack) return cur;
        const matched = list.find((s) => s.id === cur.id);
        return matched ? { ...cur, ...matched } : cur;
      });
    });

    const applySiteMeta = (merged: SiteSettings) => {
      if (merged.siteName) {
        document.title = merged.siteSlogan
          ? `${merged.siteName} - ${merged.siteSlogan}`
          : merged.siteName;
      }
      if (merged.faviconUrl) {
        let link: HTMLLinkElement | null = document.querySelector("link[rel*='icon']");
        if (!link) {
          link = document.createElement('link');
          link.type = 'image/x-icon';
          link.rel = 'shortcut icon';
          document.head.appendChild(link);
        }
        link.href = merged.faviconUrl;
      }
    };

    const initialCached = readCachedSiteSettings();
    applySiteMeta(initialCached);

    const loadSlowCatalogMetadata = async () => {
      const [loadedVouchers, loadedSite, loadedAlbums, loadedBios] = await Promise.all([
        MusicService.fetchVouchers().catch(() => null),
        MusicService.fetchSiteSettings().catch(() => null),
        MusicService.fetchExclusiveAlbums().catch(() => null),
        MusicService.fetchArtistBios().catch(() => null),
      ]);
      if (cancelled) return;
      lastMetaRefreshAt = Date.now();

      if (loadedVouchers) {
        setVouchers(loadedVouchers);
      }

      if (loadedSite) {
        const merged = { ...DEFAULT_SITE_SETTINGS, ...loadedSite };
        setSiteSettings(merged);
        writeCachedSiteSettings(merged);
        applySiteMeta(merged);
      }

      if (loadedAlbums) {
        writeCachedAlbums(loadedAlbums);
        setExclusiveAlbums(loadedAlbums);
        exclusiveAlbumsRef.current = loadedAlbums;
        setSelectedAlbum((prev) => {
          if (!prev) return null;
          const matched = loadedAlbums.find((a) => a.id === prev.id);
          return matched || prev;
        });
        setCurrentSong((cur) => {
          if (!cur || !cur.isAlbumTrack) return cur;
          const alb = loadedAlbums.find((a) => a.id === cur.albumId);
          if (alb && alb.songs) {
            const matchedSong = alb.songs.find((s) => s.id === cur.id);
            if (matchedSong) {
              return {
                ...cur,
                title: matchedSong.title || cur.title,
                artists: matchedSong.artists || cur.artists,
                playCount: matchedSong.playCount ?? cur.playCount,
                plays: `${(matchedSong.playCount || 0).toLocaleString('vi-VN')} lượt nghe`,
              };
            }
          }
          return cur;
        });
      }

      if (loadedBios) {
        hasLoadedArtistBiosRef.current = true;
        artistBiosRef.current = loadedBios;
        writeCachedArtistBios(loadedBios);
        setArtistBios(loadedBios);
      }
    };

    loadSlowCatalogMetadata();

    const handleVisibilityRefresh = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastMetaRefreshAt > 180_000) {
        loadSlowCatalogMetadata();
        MusicService.fetchWeeklyPlays(currentWeekKey)
          .then((plays) => {
            if (!cancelled && plays) setWeeklyPlays(plays);
          })
          .catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityRefresh);

    return () => {
      cancelled = true;
      unsubscribeRealtime();
      document.removeEventListener('visibilitychange', handleVisibilityRefresh);
    };
  }, [currentWeekKey]);
  const isSongPurchased = (songId: string): boolean => {
    // Current song is album track -> always full quality and free to play
    if (currentSongRef.current?.id === songId && currentSongRef.current?.isAlbumTrack) {
      return true;
    }
    // Album tracks inside exclusive albums are full quality and free to play for everyone
    const albumsPool = exclusiveAlbumsRef.current.length > 0 ? exclusiveAlbumsRef.current : exclusiveAlbums;
    if (albumsPool.some((a) => (a.songs || []).some((s) => s.id === songId || (s as any)._id === songId))) {
      return true;
    }
    return purchasedSongIdsRef.current.includes(songId) || purchasedSongIds.includes(songId);
  };

  // Auth Methods
  const loginWithEmail = async (email: string, pass: string): Promise<{ success: boolean; message: string }> => {
    try {
      await signInWithEmailAndPassword(auth, email, pass);
      return { success: true, message: 'Đăng nhập thành công!' };
    } catch (err: unknown) {
      const error = err as { code?: string; message?: string };
      let msg = 'Đăng nhập thất bại. Vui lòng kiểm tra email hoặc mật khẩu!';
      if (error.code === 'auth/user-not-found' || error.code === 'auth/wrong-password' || error.code === 'auth/invalid-credential') {
        msg = 'Sai tài khoản hoặc mật khẩu trên Firebase Auth.';
      } else if (error.code === 'auth/invalid-email') {
        msg = 'Định dạng email không hợp lệ.';
      }
      return { success: false, message: msg };
    }
  };

  const registerWithEmail = async (email: string, pass: string): Promise<{ success: boolean; message: string }> => {
    try {
      await createUserWithEmailAndPassword(auth, email, pass);
      return { success: true, message: 'Tạo tài khoản thành công!' };
    } catch (err: unknown) {
      const error = err as { code?: string; message?: string };
      let msg = 'Tạo tài khoản thất bại: ' + (error.message || '');
      if (error.code === 'auth/email-already-in-use') {
        msg = 'Email này đã tồn tại trên Firebase Auth, vui lòng chuyển sang Đăng nhập!';
      } else if (error.code === 'auth/weak-password') {
        msg = 'Mật khẩu quá yếu, cần ít nhất 6 ký tự!';
      } else if (error.code === 'auth/operation-not-allowed') {
        msg = 'Chưa bật Email/Password trên Firebase Auth (Hãy vào Firebase Console -> Authentication -> Sign-in method -> Bật Email/Password)!';
      }
      return { success: false, message: msg };
    }
  };

  const logout = async () => {
    await signOut(auth);
    memberBaseBalanceRef.current = 0;
    dailyCheckInRef.current = EMPTY_CHECKIN_STATE;
    setDailyCheckInState(EMPTY_CHECKIN_STATE);
    setIsDailyCheckInModalOpen(false);
    setCurrentUser(null);
    setUserBalance(0);
    setPurchasedSongIds([]);
    purchasedSongIdsRef.current = [];
    setBlockedSongIds([]);
    setLikedSongIds([]);
    setLikedAlbumIds([]);
    const guestFollow = readCachedFollowedArtists(undefined);
    followedArtistsRef.current = guestFollow;
    setFollowedArtists(guestFollow);
    const guestNotifs = readCachedArtistNotifs(undefined);
    seenArtistSongIdsRef.current = guestNotifs.seenSongIdsByArtist;
    artistNotificationsRef.current = guestNotifs.notifications;
    setArtistNotifications(guestNotifs.notifications);
    setPlaylists([]);
    setSelectedPlaylist(null);
    if (activeDesktopTab === 'admin') {
      setActiveDesktopTab('discover');
    }
    if (activeMobileTab === 'admin') {
      setActiveMobileTab('discover');
    }
  };

  const updateUserProfile = async (displayName: string, avatarUrl?: string) => {
    if (!currentUser) return;
    const updated: AppUser = {
      ...currentUser,
      displayName: displayName.trim() || currentUser.displayName,
      avatarUrl: avatarUrl !== undefined ? avatarUrl : currentUser.avatarUrl,
    };
    setCurrentUser(updated);
    setMembers((prev) => prev.map((m) => (m.uid === updated.uid ? updated : m)));
    await MusicService.upsertMember(updated);
  };

  const isAdmin = Boolean(
    currentUser?.role === 'admin' ||
    isSuperAdminEmail(currentUser?.email) ||
    (auth.currentUser?.email && isSuperAdminEmail(auth.currentUser.email))
  );
  isAdminRef.current = isAdmin;

  // Automatically remove untouched demo artists and auto-create real artist bios from website songs/albums
  useEffect(() => {
    if (!hasLoadedArtistBiosRef.current) return;
    if (
      songs.length === 0 &&
      exclusiveAlbums.length === 0 &&
      artistBios.length === 0 &&
      pendingDemoDeletesRef.current.size === 0 &&
      pendingAutoUpsertsRef.current.size === 0
    ) {
      return;
    }
    syncArtistsFromCatalog(false).catch(() => {});
  }, [songs, exclusiveAlbums, artistBios, isAdmin]);

  // Periodic check so scheduled free-listen windows activate/expire cleanly in UI without page reload
  const [scheduleTick, setScheduleTick] = useState(0);
  const hasAnyScheduledSongs = songs.some(
    (s) => Boolean(s.freeListenStartAt) || Boolean(s.freeListenEndAt)
  );
  useEffect(() => {
    if (!hasAnyScheduledSongs) return;
    const interval = window.setInterval(() => {
      setScheduleTick((t) => (t + 1) % 100000);
    }, 15000);
    return () => window.clearInterval(interval);
  }, [hasAnyScheduledSongs]);

  // Hydrate protected MP3 128kbps & 320kbps masters ONLY for authorized (purchased / free / scheduled free-listen / admin) songs
  const freeSongIdsKey = songs
    .filter((s) => (s.price ?? 0) <= 0 || isSongInScheduledFreeListen(s))
    .map((s) => s.id)
    .join(',');

  useEffect(() => {
    let cancelled = false;
    const freeIds = freeSongIdsKey ? freeSongIdsKey.split(',').filter(Boolean) : [];
    if (!currentUser?.uid && freeIds.length === 0) return;

    const applyMasters = (masters: Record<string, { mp3_128Url?: string; mp3Url?: string }>) => {
      if (cancelled || !masters || Object.keys(masters).length === 0) return;
      songMastersRef.current = { ...songMastersRef.current, ...masters };
      setSongs((prev) =>
        prev.map((s) => {
          const m = masters[s.id];
          if (!m) return s;
          return {
            ...s,
            mp3_128Url: m.mp3_128Url || s.mp3_128Url || '',
            mp3Url: m.mp3Url || s.mp3Url || '',
          };
        })
      );
      setCurrentSong((cur) => {
        if (!cur || cur.isAlbumTrack) return cur;
        const m = masters[cur.id];
        if (!m) return cur;
        return {
          ...cur,
          mp3_128Url: m.mp3_128Url || cur.mp3_128Url || '',
          mp3Url: m.mp3Url || cur.mp3Url || '',
        };
      });
    };

    MusicService.fetchAuthorizedSongMasters(
      currentUser?.uid,
      purchasedSongIds,
      isAdmin,
      freeIds
    ).then(applyMasters);

    let unsubMasters: (() => void) | null = null;
    if (isAdmin && currentUser?.uid) {
      unsubMasters = MusicService.subscribeToSongMasters(applyMasters);
    }

    return () => {
      cancelled = true;
      if (unsubMasters) unsubMasters();
    };
  }, [currentUser?.uid, isAdmin, purchasedSongIds.join(','), freeSongIdsKey]);

  const resolveAudioCandidates = (
    song: Song | null | undefined,
    format: AudioFormat,
    purchased?: boolean
  ): string[] => {
    if (!song) return [];
    const isFree = (song.price ?? 0) <= 0;
    const isScheduledFree = isSongInScheduledFreeListen(song);
    const isActuallyPurchased =
      isFree ||
      isScheduledFree ||
      Boolean(purchased) ||
      Boolean(song.isPurchased) ||
      isSongPurchased(song.id);
    const hasFullAccess = isActuallyPurchased || isAdminRef.current;
    const masterOverride = !song.isAlbumTrack ? songMastersRef.current[song.id] : undefined;

    return buildAudioCandidateUrls({
      song,
      preferredFormat: format,
      hasFullAccess,
      masterOverride,
    });
  };

  const resolveAudioUrl = (song: Song | null | undefined, format: AudioFormat, purchased?: boolean) => {
    const candidates = resolveAudioCandidates(song, format, purchased);
    return candidates[0] || '';
  };

  const setPreferredAudioFormat = (fmt: AudioFormat) => {
    const normalized = normalizeAudioFormat(fmt);
    const clearedFormatMap: Record<string, AudioFormat> = {};
    setPreferredAudioFormatState(normalized);
    setSongFormatMap(clearedFormatMap);
    MusicService.saveAudioSettings(normalized, clearedFormatMap, currentUser?.uid, crossfadeDuration);
    if (currentSong && isPlaying) {
      const activePurchased = isSongPurchased(currentSong.id);
      const activeCandidates = resolveAudioCandidates(currentSong, normalized, activePurchased);
      if (activeCandidates.length > 0) {
        audioEngine.playUrl(activeCandidates, (dur) => {
          if ((!currentSong.duration || currentSong.duration <= 0) && dur > 60) {
            setDuration(dur);
          }
        });
        audioEngine.seek(currentTime);
      }
    }
  };

  // All Searchable Songs across standard songs catalog and curated albums (Requirement 3)
  const allSearchableSongs: Song[] = [
    ...songs,
    ...exclusiveAlbums.flatMap((album) =>
      (album.songs || []).map((s, idx) => ({
        id: s.id,
        stt: s.stt || idx + 1,
        title: s.title,
        artists: s.artists,
        duration: s.duration || 210,
        audioFormat: normalizeAudioFormat(s.audioFormat),
        coverImage: s.coverImage || album.coverImage,
        coverGradient: 'from-purple-900 to-indigo-950',
        album: album.title,
        price: 0,
        isPurchased: true,
        demoUrl: s.demoUrl || s.mp3Url || s.wavUrl,
        mp3_128Url: s.mp3_128Url || s.mp3Url,
        mp3Url: s.mp3Url || s.wavUrl,
        lyrics: s.lyrics || [],
        lrcRaw: s.lrcRaw,
        plays: `${(s.playCount || 0).toLocaleString('vi-VN')} lượt nghe`,
        playCount: s.playCount || 0,
        isAlbumTrack: true,
        albumId: album.id,
      }))
    ),
  ];

  // Screen WakeLock, SleepTimer Wall-Clock Sync & Background Playback Recovery
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (sleepTimerEndAtRef.current !== null) {
          const rem = Math.ceil((sleepTimerEndAtRef.current - Date.now()) / 1000);
          if (rem <= 0) {
            sleepTimerEndAtRef.current = null;
            audioEngine.pause();
            setIsPlaying(false);
            setSleepTimerMinutes(null);
            setSleepTimerRemainingSeconds(null);
            return;
          }
          setSleepTimerRemainingSeconds(rem);
        }

        const realTime = audioEngine.getCurrentTime();
        if (realTime >= 0) {
          setCurrentTime(realTime);
        }
        if (isPlaying) {
          audioEngine.acquireWakeLock();
          if (audioEngine.isEnded()) {
            handleSongEndRef.current();
          } else if (audioEngine.isAudioPaused()) {
            audioEngine.resume().catch(() => {});
          }
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [isPlaying]);

  // Audio Playback & Duration resolution
  useEffect(() => {
    if (!isPlaying) {
      if (!audioEngine.isAudioPaused()) {
        audioEngine.pause();
      }
      return;
    }

    if (isPlaying && currentSong) {
      const activePurchased = isSongPurchased(currentSong.id);
      const songFormat = songFormatMap[currentSong.id] || preferredAudioFormat;
      const activeCandidates = resolveAudioCandidates(currentSong, songFormat, activePurchased);

      if (activeCandidates.length > 0 && !audioEngine.isPlayingAnyOf(activeCandidates)) {
        audioEngine.playUrl(activeCandidates, (dur) => {
          if (dur > 0) {
            setDuration(dur);
          }
        });
      } else if (audioEngine.isAudioPaused() && audioEngine.getCurrentUrl()) {
        audioEngine.resume().catch(() => {});
      }
    }
  }, [isPlaying, currentSong?.id, preferredAudioFormat, songFormatMap, purchasedSongIds, scheduleTick]);

  const preloadNextTrack = () => {
    const currentItem = currentSongRef.current;
    if (!currentItem) return;
    if (repeatModeRef.current === 'one') return;

    const blocked = blockedSongIdsRef.current;
    let candidate: Song | undefined;

    const unblockedQueue = queueRef.current.filter((s) => !blocked.includes(s.id));
    if (!isShuffleRef.current && unblockedQueue.length > 0) {
      candidate = unblockedQueue[0];
    } else {
      const poolSource =
        activePlaylistSongsRef.current.length > 0 ? activePlaylistSongsRef.current : songsRef.current;
      const activePool = poolSource.filter((s) => !blocked.includes(s.id));
      const idx = activePool.findIndex((s) => s.id === currentItem.id);
      if (idx !== -1 && idx + 1 < activePool.length) {
        candidate = activePool[idx + 1];
      } else if (repeatModeRef.current === 'all' && activePool.length > 0) {
        candidate = activePool[0];
      }
    }

    if (!candidate || candidate.id === currentItem.id) return;
    const activePurchased = isSongPurchased(candidate.id);
    const fmt = songFormatMap[candidate.id] || preferredAudioFormat;
    const nextUrl = resolveAudioUrl(candidate, fmt, activePurchased);
    if (nextUrl && preloadedUrlRef.current !== nextUrl) {
      preloadedUrlRef.current = nextUrl;
      audioEngine.preloadUrl(nextUrl);
    }
  };

  // Playback timer, SleepTimer wall-clock safety, Next-track preload & 60-second Demo cutoff
  useEffect(() => {
    if (isPlaying && currentSong) {
      let lastHiddenSyncAt = 0;

      timerRef.current = window.setInterval(() => {
        // Wall-clock safety check for Sleep Timer even if OS throttled timers
        if (sleepTimerEndAtRef.current !== null && Date.now() >= sleepTimerEndAtRef.current) {
          sleepTimerEndAtRef.current = null;
          audioEngine.pause();
          setIsPlaying(false);
          setSleepTimerMinutes(null);
          setSleepTimerRemainingSeconds(null);
          return;
        }

        if (audioEngine.isEnded()) {
          handleSongEndRef.current();
          return;
        }

        const audioEngineTime = audioEngine.getCurrentTime();
        const isAudioPaused = audioEngine.isAudioPaused();

        // If audio element is paused in background or locked screen, don't run timer ahead artificially
        if (isAudioPaused) {
          return;
        }

        const purchased = isSongPurchased(currentSong.id);
        const isFreeCurrent = !currentSong.isAlbumTrack && (currentSong.price ?? 0) <= 0;
        const isScheduledFreeCurrent = isSongInScheduledFreeListen(currentSong);
        const nextTime = audioEngineTime >= 0 ? audioEngineTime : 0;

        if (nextTime >= 3 && consecutiveAudioErrorsRef.current > 0) {
          consecutiveAudioErrorsRef.current = 0;
        }

        // Demo 60s limitation - only applies to paid songs not yet purchased and not in active scheduled free-listen window
        if (!currentSong.isAlbumTrack && !isFreeCurrent && !isScheduledFreeCurrent && !purchased && nextTime >= 60) {
          audioEngine.pause();
          setIsPlaying(false);
          setSongToBuy(currentSong);
          setIsBuyModalOpen(true);
          setIsDemoLimitModalOpen(true);
          setCurrentTime(60);
          return;
        }

        // Warm up next song HTTP cache ~18s before current track ends to avoid mobile transition stalls
        if (duration > 20 && duration - nextTime <= 18) {
          preloadNextTrack();
        }

        audioEngine.updatePositionState(nextTime, duration, playbackRate);

        // Phải nghe đủ 5 giây trở lên mới tính là 1 lượt nghe
        const minSeconds = siteSettings?.minListenDurationSeconds ?? 5;
        if (!hasCountedPlayRef.current && nextTime >= minSeconds && currentSong) {
          hasCountedPlayRef.current = true;

          if (currentSong.isAlbumTrack && currentSong.albumId) {
            setExclusiveAlbums((prevAlbums) => {
              const updated = prevAlbums.map((alb) => {
                if (alb.id !== currentSong.albumId) return alb;
                return {
                  ...alb,
                  songs: (alb.songs || []).map((s) =>
                    s.id === currentSong.id ? { ...s, playCount: (s.playCount || 0) + 1 } : s
                  ),
                };
              });
              exclusiveAlbumsRef.current = updated;
              MusicService.saveExclusiveAlbums(updated);
              return updated;
            });
            setCurrentSong((prev) => {
              if (!prev || prev.id !== currentSong.id) return prev;
              const nextPlayCount = (prev.playCount || 0) + 1;
              return {
                ...prev,
                playCount: nextPlayCount,
                plays: `${nextPlayCount.toLocaleString('vi-VN')} lượt nghe`,
              };
            });
          } else {
            // Increment playCount for #xuankenchart ranking and sync to Firebase
            setSongs((prevSongs) => {
              const target = prevSongs.find((s) => s.id === currentSong.id);
              const nextPlayCount = ((target?.playCount || currentSong.playCount || 0) + 1);
              MusicService.incrementPlayCount(currentSong.id, nextPlayCount);
              return prevSongs.map((s) =>
                s.id === currentSong.id
                  ? { ...s, playCount: nextPlayCount, plays: `${nextPlayCount.toLocaleString('vi-VN')} lượt nghe` }
                  : s
              );
            });
            setCurrentSong((prev) => {
              if (!prev || prev.id !== currentSong.id) return prev;
              const nextPlayCount = (prev.playCount || 0) + 1;
              return {
                ...prev,
                playCount: nextPlayCount,
                plays: `${nextPlayCount.toLocaleString('vi-VN')} lượt nghe`,
              };
            });

            // Update Weekly Plays
            setWeeklyPlays((prevWeekly) => {
              const updated = {
                ...prevWeekly,
                [currentSong.id]: (prevWeekly[currentSong.id] || 0) + 1,
              };
              MusicService.saveWeeklyPlays(currentWeekKey, updated);
              return updated;
            });
          }
        }

        // Lighten React re-renders when screen is locked / tab is hidden to prevent OS battery kill
        const now = Date.now();
        if (!document.hidden || now - lastHiddenSyncAt >= 1000) {
          lastHiddenSyncAt = now;
          setCurrentTime(nextTime);
        }
      }, 200);
    } else {
      audioEngine.pause();
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }

    return () => {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
      }
    };
  }, [isPlaying, currentSong?.id, duration, playbackRate, siteSettings, currentWeekKey]);

  useEffect(() => {
    handleSongEndRef.current = handleSongEnd;
    nextSongRef.current = nextSong;
    prevSongRef.current = prevSong;
    seekToRef.current = seekTo;
  });

  // Register AudioEngine ended & error listeners to seamlessly play next track or report dead links cleanly
  useEffect(() => {
    audioEngine.setOnEnded(() => {
      handleSongEndRef.current();
    });
    audioEngine.setOnAutoplayBlocked(() => {
      setIsPlaying(false);
      if (typeof window === 'undefined') return;
      const blockedSong = currentSongRef.current;
      if (blockedSong) {
        showPlaybackNotice(
          `Sẵn sàng phát "${blockedSong.title}"`,
          'Trình duyệt đang tạm chặn tự động phát âm thanh — chạm hoặc bấm bất kỳ đâu để phát ngay!',
          'info'
        );
      }
      const unlockOnFirstGesture = () => {
        window.removeEventListener('pointerdown', unlockOnFirstGesture, true);
        window.removeEventListener('keydown', unlockOnFirstGesture, true);
        dismissPlaybackNotice();
        if (currentSongRef.current) {
          setIsPlaying(true);
          audioEngine.resume().catch(() => {
            if (currentSongRef.current) {
              playSong(currentSongRef.current);
            }
          });
        }
      };
      window.addEventListener('pointerdown', unlockOnFirstGesture, { capture: true, once: true });
      window.addEventListener('keydown', unlockOnFirstGesture, { capture: true, once: true });
    });
    audioEngine.setOnError((errInfo) => {
      const songTitle = currentSongRef.current?.title || 'bài hát này';
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        showPlaybackNotice(
          'Mất kết nối mạng',
          `Không thể tải "${songTitle}". Vui lòng kiểm tra kết nối Internet — nhạc sẽ tự tiếp tục khi có mạng.`,
          'offline'
        );
        return;
      }

      const detailHint = errInfo?.isSourceDead
        ? 'Link file nhạc bị lỗi, bị khóa quyền truy cập hoặc không tồn tại (401/404).'
        : 'Không thể tải luồng âm thanh từ máy chủ lưu trữ.';

      // Nếu người dùng bấm chọn trực tiếp bài hát này -> KHÔNG tự động nhảy sang bài khác gây khó hiểu!
      if (isManualSelectionRef.current) {
        consecutiveAudioErrorsRef.current = 0;
        setIsPlaying(false);
        const adminTip = isAdminRef.current
          ? ' Hãy mở Admin -> Quản Lý Bài Hát -> Kiểm Tra & Sửa Link Nhạc để xử lý.'
          : '';
        showPlaybackNotice(
          `Không thể phát "${songTitle}"`,
          `${detailHint}${adminTip}`,
          'error'
        );
        return;
      }

      // Nếu đang tự động phát nối tiếp trong danh sách -> thử bỏ qua tối đa 4 bài lỗi liên tiếp
      consecutiveAudioErrorsRef.current += 1;
      if (consecutiveAudioErrorsRef.current < 5) {
        showPlaybackNotice(
          `Bỏ qua "${songTitle}"`,
          `${detailHint} Đang tự động chuyển sang bài kế tiếp...`,
          'error'
        );
        window.setTimeout(() => {
          if (audioEngine.isEnginePlaying()) {
            nextSongRef.current(true);
          }
        }, 650);
      } else {
        consecutiveAudioErrorsRef.current = 0;
        setIsPlaying(false);
        const adminTip = isAdminRef.current
          ? ' Vào Admin -> Kiểm Tra & Sửa Link Nhạc để kiểm tra toàn bộ kho link.'
          : '';
        showPlaybackNotice(
          'Tạm dừng phát nhạc',
          `Nhiều bài hát liên tiếp có link bị lỗi hoặc máy chủ lưu trữ không phản hồi.${adminTip}`,
          'error'
        );
      }
    });
    return () => {
      audioEngine.setOnEnded(null);
      audioEngine.setOnAutoplayBlocked(null);
      audioEngine.setOnError(null);
    };
  }, []);

  // Helper to pick a non-repeating random song from a candidate pool
  const pickNonRepeatingRandom = (pool: Song[], currentSongId?: string): Song | null => {
    if (!pool || pool.length === 0) return null;
    if (pool.length === 1) return pool[0];

    // Exclude current song
    let candidates = pool.filter((s) => s.id !== currentSongId);
    if (candidates.length === 0) candidates = pool;

    // Avoid recently played songs (up to 70% of pool size, max 20, min 1)
    const avoidCount = Math.min(candidates.length - 1, Math.max(1, Math.floor(pool.length * 0.7)));
    const recentToAvoid = new Set(recentPlayedIdsRef.current.slice(0, avoidCount));

    const filteredCandidates = candidates.filter((s) => !recentToAvoid.has(s.id));
    const finalPool = filteredCandidates.length > 0 ? filteredCandidates : candidates;

    const randomIndex = Math.floor(Math.random() * finalPool.length);
    return finalPool[randomIndex];
  };

  // Helper to pick random song from active pool (supports playlist and main library)
  const getRandomSong = (excludeCurrent: boolean = true): Song | null => {
    const blocked = blockedSongIdsRef.current;
    const poolSource = activePlaylistSongsRef.current.length > 0 ? activePlaylistSongsRef.current : songsRef.current;
    const activePool = poolSource.filter((s) => !blocked.includes(s.id));
    if (activePool.length === 0) return null;

    const current = currentSongRef.current;
    return pickNonRepeatingRandom(activePool, excludeCurrent && current ? current.id : undefined);
  };

  const handleSongEnd = () => {
    const now = Date.now();
    // Guard against duplicate triggers within 600ms
    if (now - lastEndedTimestampRef.current < 600) return;
    lastEndedTimestampRef.current = now;

    const currentRepMode = repeatModeRef.current;
    const currentSongItem = currentSongRef.current;
    const isShuffleActive = isShuffleRef.current;
    const blocked = blockedSongIdsRef.current;

    // 1: Lặp lại 1 bài (Repeat 1) -> Tự động phát lại chính bài này từ đầu (0:00)
    // Sửa lỗi: không bao giờ chạy bài khác và không bao giờ đứng yên
    if (currentRepMode === 'one' && currentSongItem) {
      setCurrentTime(0);
      seekTo(0);
      playSong(currentSongItem, undefined, true, true);
      return;
    }

    // Requirement 6: If current song is an album track AND we are NOT playing inside a personal playlist/custom pool,
    // stay strictly inside this album!
    if (activePoolModeRef.current !== 'playlist' && currentSongItem?.isAlbumTrack && currentSongItem.albumId) {
      const album = (exclusiveAlbumsRef.current.length > 0 ? exclusiveAlbumsRef.current : exclusiveAlbums).find((a) => a.id === currentSongItem.albumId);
      const isNhacTre =
        album?.title?.toLowerCase().includes('nhạc trẻ') ||
        (album?.genre && album?.genre?.toLowerCase().includes('nhạc trẻ')) ||
        album?.title?.toLowerCase().includes('tuyển tập');
      const rawSongs = album?.songs || [];
      const sortedSongs = isNhacTre
        ? [...rawSongs].sort((a, b) => a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' }))
        : rawSongs;
      const albumSongs = activePlaylistSongsRef.current.length > 0 && activePlaylistSongsRef.current.every((s) => s.albumId === currentSongItem.albumId)
        ? activePlaylistSongsRef.current
        : sortedSongs.map((s, idx) => ({ ...s, isAlbumTrack: true, albumId: album?.id, album: album?.title, price: 0, isPurchased: true, audioFormat: normalizeAudioFormat(s.audioFormat), coverImage: s.coverImage || album?.coverImage, duration: s.duration || 210, stt: idx + 1 } as Song));

      if (albumSongs.length > 0) {
        activePlaylistSongsRef.current = albumSongs;

        if (currentRepMode === 'one') {
          setCurrentTime(0);
          seekTo(0);
          playSong(currentSongItem, undefined, true, true);
          return;
        }

        if (isShuffleActive) {
          const chosen = pickNonRepeatingRandom(albumSongs, currentSongItem.id) || albumSongs[0];
          playSong(chosen, undefined, false, true);
          return;
        }

        const curIdx = albumSongs.findIndex((s) => s.id === currentSongItem.id);
        if (curIdx !== -1 && curIdx + 1 < albumSongs.length) {
          playSong(albumSongs[curIdx + 1], undefined, false, true);
          return;
        }

        if (currentRepMode === 'all') {
          playSong(albumSongs[0], undefined, false, true);
          return;
        }

        setIsPlaying(false);
        seekTo(0);
        return;
      }
    }

    const poolSource = activePlaylistSongsRef.current.length > 0 ? activePlaylistSongsRef.current : songsRef.current;
    const activePool = poolSource.filter((s) => !blocked.includes(s.id));

    if (activePool.length === 0) {
      setIsPlaying(false);
      return;
    }

    // 2: Phát ngẫu nhiên (Shuffle) -> Chọn ngẫu nhiên bài tiếp theo trong pool hiện tại (không dừng sau 1 bài)
    if (isShuffleActive) {
      const nextRandom = getRandomSong(true);
      if (nextRandom) {
        playSong(nextRandom, undefined, false, true);
        return;
      }
    }

    // 3: Phát từ hàng đợi (Queue) nếu có
    const unblockedQueue = queueRef.current.filter((s) => !blocked.includes(s.id));
    if (unblockedQueue.length > 0) {
      const next = unblockedQueue[0];
      setQueue((q) => q.filter((s) => s.id !== next.id));
      playSong(next, undefined, false, true);
      return;
    }

    // 4: Phát tiếp tục bài kế tiếp trong active pool
    const curIdx = currentSongItem ? activePool.findIndex((s) => s.id === currentSongItem.id) : -1;
    if (curIdx !== -1 && curIdx + 1 < activePool.length) {
      playSong(activePool[curIdx + 1], undefined, false, true);
      return;
    }

    // 5: Hết bài trong playlist/danh sách -> Nếu bật Lặp lại tất cả ('all') thì quay lại đầu
    if (currentRepMode === 'all') {
      playSong(activePool[0], undefined, false, true);
      return;
    }

    // 6: Tắt lặp lại ('off') và đã hết bài -> Dừng phát
    setIsPlaying(false);
    seekTo(0);
  };

  const playSong = (
    song: Song,
    formatOverride?: AudioFormat,
    forceRestart: boolean = false,
    isAutoAdvance: boolean = false
  ) => {
    isManualSelectionRef.current = !isAutoAdvance;
    if (!isAutoAdvance) {
      consecutiveAudioErrorsRef.current = 0;
      dismissPlaybackNotice();
    }

    if (formatOverride) {
      const normalizedOverride = normalizeAudioFormat(formatOverride);
      setSongFormatMap((prev) => ({ ...prev, [song.id]: normalizedOverride }));
    }

    // Always merge the latest hydrated catalog & protected master links for this songId
    const catalogSong = !song.isAlbumTrack
      ? songsRef.current.find((s) => s.id === song.id)
      : undefined;
    const cachedMaster = !song.isAlbumTrack ? songMastersRef.current[song.id] : undefined;
    const enrichedSong: Song = {
      ...(catalogSong || {}),
      ...song,
      demoUrl: song.demoUrl || catalogSong?.demoUrl || '',
      mp3_128Url: cachedMaster?.mp3_128Url || song.mp3_128Url || catalogSong?.mp3_128Url || '',
      mp3Url: cachedMaster?.mp3Url || song.mp3Url || catalogSong?.mp3Url || '',
    };

    const isStayingInPlaylistPool =
      activePoolModeRef.current === 'playlist' &&
      activePlaylistSongsRef.current.length > 0 &&
      activePlaylistSongsRef.current.some((s) => s.id === enrichedSong.id);

    // Ensure active playlist is properly set when playing an album track directly (unless playing inside a mixed personal playlist)
    if (!isStayingInPlaylistPool && enrichedSong.isAlbumTrack && enrichedSong.albumId) {
      activePoolModeRef.current = 'album';
      if (
        activePlaylistSongsRef.current.length === 0 ||
        !activePlaylistSongsRef.current.every((s) => s.albumId === enrichedSong.albumId) ||
        !activePlaylistSongsRef.current.some((s) => s.id === enrichedSong.id)
      ) {
        const matchedAlbum = (exclusiveAlbumsRef.current.length > 0 ? exclusiveAlbumsRef.current : exclusiveAlbums).find((a) => a.id === enrichedSong.albumId);
        if (matchedAlbum && Array.isArray(matchedAlbum.songs) && matchedAlbum.songs.length > 0) {
          const rawList = matchedAlbum.songs;
          const isNhacTre =
            matchedAlbum.title?.toLowerCase().includes('nhạc trẻ') ||
            (matchedAlbum.genre && matchedAlbum.genre?.toLowerCase().includes('nhạc trẻ')) ||
            matchedAlbum.title?.toLowerCase().includes('tuyển tập');
          const sortedList = isNhacTre
            ? [...rawList].sort((a, b) => a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' }))
            : rawList;
          const albumAsSongs: Song[] = sortedList.map((s, idx) => ({
            id: s.id,
            stt: s.stt || idx + 1,
            title: s.title,
            artists: s.artists || matchedAlbum.artist || 'XuanKen Official',
            duration: s.duration && s.duration > 0 ? s.duration : 210,
            audioFormat: normalizeAudioFormat(s.audioFormat),
            coverImage: s.coverImage || matchedAlbum.coverImage,
            coverGradient: 'from-purple-900 to-indigo-950',
            album: matchedAlbum.title,
            price: 0,
            isPurchased: true,
            demoUrl: s.demoUrl || s.mp3Url || s.wavUrl,
            mp3_128Url: s.mp3_128Url || s.mp3Url,
            mp3Url: s.mp3Url || s.wavUrl,
            lyrics: s.lyrics || [],
            lrcRaw: s.lrcRaw,
            plays: `${(s.playCount || 0).toLocaleString('vi-VN')} lượt nghe`,
            playCount: s.playCount || 0,
            isAlbumTrack: true,
            albumId: matchedAlbum.id,
          }));
          setActivePlaylistSongs(albumAsSongs);
          activePlaylistSongsRef.current = albumAsSongs;
        }
      }
    } else if (!isStayingInPlaylistPool && activePlaylistSongsRef.current.length > 0) {
      activePoolModeRef.current = 'catalog';
      setActivePlaylistSongs([]);
      activePlaylistSongsRef.current = [];
    } else if (!isStayingInPlaylistPool) {
      activePoolModeRef.current = 'catalog';
    }

    // Reset 5s playback counter for this play session
    hasCountedPlayRef.current = false;

    if (currentSong?.id !== enrichedSong.id || forceRestart) {
      if (currentSong && currentSong.id !== enrichedSong.id) {
        setHistory((prev) => [currentSong, ...prev.filter((s) => s.id !== currentSong.id)]);
      }
      setCurrentSong(enrichedSong);
      currentSongRef.current = enrichedSong;
      setCurrentTime(0);
      setDuration(enrichedSong.duration && enrichedSong.duration > 0 ? enrichedSong.duration : 210);
    } else {
      setCurrentSong(enrichedSong);
      currentSongRef.current = enrichedSong;
    }
    setIsPlaying(true);

    // Track recently played song ID for non-repeating shuffle
    recentPlayedIdsRef.current = [enrichedSong.id, ...recentPlayedIdsRef.current.filter((id) => id !== enrichedSong.id)].slice(0, 50);

    const activePurchased = isSongPurchased(enrichedSong.id);
    const isFreeTrack = !enrichedSong.isAlbumTrack && (enrichedSong.price ?? 0) <= 0;
    const isScheduledFree = isSongInScheduledFreeListen(enrichedSong);
    const hasFullAccess = isFreeTrack || isScheduledFree || activePurchased || isAdminRef.current;
    const chosenFormat = formatOverride ? normalizeAudioFormat(formatOverride) : (songFormatMap[enrichedSong.id] || preferredAudioFormat);
    const candidates = resolveAudioCandidates(enrichedSong, chosenFormat, activePurchased);

    // If user (or guest in scheduled free-listen window) is authorized for full master links but they haven't hydrated yet, fetch on-demand right away
    if (
      hasFullAccess &&
      !enrichedSong.isAlbumTrack &&
      !enrichedSong.mp3_128Url &&
      !enrichedSong.mp3Url &&
      !(isScheduledFree && (enrichedSong.freeListenMp3_128Url || enrichedSong.freeListenMp3Url)) &&
      (currentUser?.uid || isScheduledFree)
    ) {
      MusicService.fetchSongMasterById(enrichedSong.id)
        .then((master) => {
          if (!master || (!master.mp3_128Url && !master.mp3Url)) return;
          songMastersRef.current[enrichedSong.id] = master;
          const updated: Song = {
            ...enrichedSong,
            mp3_128Url: master.mp3_128Url || enrichedSong.mp3_128Url || '',
            mp3Url: master.mp3Url || enrichedSong.mp3Url || '',
          };
          setSongs((prev) =>
            prev.map((s) =>
              s.id === updated.id ? { ...s, mp3_128Url: updated.mp3_128Url, mp3Url: updated.mp3Url } : s
            )
          );
          if (currentSongRef.current?.id === updated.id) {
            setCurrentSong((cur) =>
              cur && cur.id === updated.id
                ? { ...cur, mp3_128Url: updated.mp3_128Url, mp3Url: updated.mp3Url }
                : cur
            );
            const nextCandidates = resolveAudioCandidates(updated, chosenFormat, activePurchased);
            if (candidates.length === 0 && nextCandidates.length > 0) {
              audioEngine.playUrl(nextCandidates, (dur) => {
                if (dur > 0) setDuration(dur);
              });
            } else if (nextCandidates.length > 0) {
              audioEngine.appendFallbackUrls(nextCandidates);
            }
          }
        })
        .catch(() => {});
    }

    audioEngine.playUrl(
      candidates,
      (dur) => {
        if (dur > 0) {
          setDuration(dur);
        }
      },
      forceRestart
    );
  };

  const togglePlay = () => {
    if (!currentSong && songs.length > 0) {
      const unblocked = songs.filter((s) => !blockedSongIds.includes(s.id));
      if (unblocked.length > 0) {
        playSong(unblocked[0]);
      }
      return;
    }
    if (isPlaying) {
      setIsPlaying(false);
      audioEngine.pause();
    } else {
      setIsPlaying(true);
      if (audioEngine.isAudioPaused() && audioEngine.getCurrentUrl()) {
        audioEngine.resume().catch(() => {});
      } else if (currentSong) {
        playSong(currentSong);
      }
    }
  };

  const seekTo = (seconds: number) => {
    if (!currentSong) return;
    const purchased = isSongPurchased(currentSong.id);
    const isFreeTrack = !currentSong.isAlbumTrack && (currentSong.price ?? 0) <= 0;
    const isScheduledFree = isSongInScheduledFreeListen(currentSong);
    const hasFullListenAccess = isFreeTrack || isScheduledFree || purchased || isAdminRef.current;
    if (!currentSong.isAlbumTrack && !hasFullListenAccess && seconds >= 60) {
      setCurrentTime(60);
      audioEngine.seek(60);
      audioEngine.pause();
      setIsPlaying(false);
      setSongToBuy(currentSong);
      setIsBuyModalOpen(true);
      setIsDemoLimitModalOpen(true);
      return;
    }
    const target = Math.min(duration, Math.max(0, seconds));
    setCurrentTime(target);
    audioEngine.seek(target);
    audioEngine.updatePositionState(target, duration, playbackRate);
  };

  const nextSong = (isAutoAdvance: boolean = false) => {
    const isShuffleActive = isShuffleRef.current;
    const blocked = blockedSongIdsRef.current;
    const currentSongItem = currentSongRef.current;

    // Requirement 6: If current song is an album track AND NOT inside a personal playlist/custom pool, stay strictly inside this album!
    if (activePoolModeRef.current !== 'playlist' && currentSongItem?.isAlbumTrack && currentSongItem.albumId) {
      const album = (exclusiveAlbumsRef.current.length > 0 ? exclusiveAlbumsRef.current : exclusiveAlbums).find((a) => a.id === currentSongItem.albumId);
      const isNhacTre =
        album?.title?.toLowerCase().includes('nhạc trẻ') ||
        (album?.genre && album?.genre?.toLowerCase().includes('nhạc trẻ')) ||
        album?.title?.toLowerCase().includes('tuyển tập');
      const rawSongs = album?.songs || [];
      const sortedSongs = isNhacTre
        ? [...rawSongs].sort((a, b) => a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' }))
        : rawSongs;
      const albumSongs = activePlaylistSongsRef.current.length > 0 && activePlaylistSongsRef.current.every((s) => s.albumId === currentSongItem.albumId)
        ? activePlaylistSongsRef.current
        : sortedSongs.map((s, idx) => ({ ...s, isAlbumTrack: true, albumId: album?.id, album: album?.title, price: 0, isPurchased: true, audioFormat: normalizeAudioFormat(s.audioFormat), demoUrl: s.demoUrl || s.mp3Url || s.wavUrl, mp3_128Url: s.mp3_128Url || s.mp3Url, mp3Url: s.mp3Url || s.wavUrl, coverImage: s.coverImage || album?.coverImage, duration: s.duration || 210, stt: idx + 1 } as Song));

      if (albumSongs.length > 0) {
        activePlaylistSongsRef.current = albumSongs;

        if (isShuffleActive) {
          const chosen = pickNonRepeatingRandom(albumSongs, currentSongItem.id) || albumSongs[0];
          playSong(chosen, undefined, false, isAutoAdvance);
          return;
        }

        const curIdx = albumSongs.findIndex((s) => s.id === currentSongItem.id);
        const nextIdx = curIdx !== -1 && curIdx + 1 < albumSongs.length ? curIdx + 1 : 0;
        playSong(albumSongs[nextIdx], undefined, false, isAutoAdvance);
        return;
      }
    }

    const poolSource = activePlaylistSongsRef.current.length > 0 ? activePlaylistSongsRef.current : songsRef.current;
    const activePool = poolSource.filter((s) => !blocked.includes(s.id));

    if (activePool.length === 0) {
      setIsPlaying(false);
      return;
    }

    // 1: Bật ngẫu nhiên -> Random bài tiếp theo trong active pool
    if (isShuffleActive) {
      const nextRandom = getRandomSong(true);
      if (nextRandom) {
        playSong(nextRandom, undefined, false, isAutoAdvance);
        return;
      }
    }

    // 2: Có bài trong hàng đợi
    const unblockedQueue = queueRef.current.filter((s) => !blocked.includes(s.id));
    if (unblockedQueue.length > 0) {
      const next = unblockedQueue[0];
      setQueue((q) => q.filter((s) => s.id !== next.id));
      playSong(next, undefined, false, isAutoAdvance);
      return;
    }

    // 3: Tiếp tục bài kế tiếp trong active pool
    const curIdx = currentSongItem ? activePool.findIndex((s) => s.id === currentSongItem.id) : -1;
    if (curIdx !== -1 && curIdx + 1 < activePool.length) {
      playSong(activePool[curIdx + 1], undefined, false, isAutoAdvance);
      return;
    }

    // 4: Đã ở cuối danh sách -> Quay lại bài đầu tiên
    playSong(activePool[0], undefined, false, isAutoAdvance);
  };

  const prevSong = () => {
    // Sửa lại cho logic lùi bài bình thường và lùi bài khi bật ngẫu nhiên (KHÔNG tua về đầu bài hiện tại)
    const isShuffleActive = isShuffleRef.current;
    const blocked = blockedSongIdsRef.current;
    const currentSongItem = currentSongRef.current;

    // Requirement 6: If current song is an album track AND NOT inside a personal playlist/custom pool, stay strictly inside this album!
    if (activePoolModeRef.current !== 'playlist' && currentSongItem?.isAlbumTrack && currentSongItem.albumId) {
      const album = (exclusiveAlbumsRef.current.length > 0 ? exclusiveAlbumsRef.current : exclusiveAlbums).find((a) => a.id === currentSongItem.albumId);
      const isNhacTre =
        album?.title?.toLowerCase().includes('nhạc trẻ') ||
        (album?.genre && album?.genre?.toLowerCase().includes('nhạc trẻ')) ||
        album?.title?.toLowerCase().includes('tuyển tập');
      const rawSongs = album?.songs || [];
      const sortedSongs = isNhacTre
        ? [...rawSongs].sort((a, b) => a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' }))
        : rawSongs;
      const albumSongs = activePlaylistSongsRef.current.length > 0 && activePlaylistSongsRef.current.every((s) => s.albumId === currentSongItem.albumId)
        ? activePlaylistSongsRef.current
        : sortedSongs.map((s, idx) => ({ ...s, isAlbumTrack: true, albumId: album?.id, album: album?.title, price: 0, isPurchased: true, audioFormat: normalizeAudioFormat(s.audioFormat), coverImage: s.coverImage || album?.coverImage, duration: s.duration || 210, stt: idx + 1 } as Song));

      if (albumSongs.length > 0) {
        activePlaylistSongsRef.current = albumSongs;

        if (isShuffleActive) {
          const unblockedHistory = historyRef.current.filter((s) => !blocked.includes(s.id) && s.albumId === currentSongItem.albumId);
          if (unblockedHistory.length > 0) {
            playSong(unblockedHistory[0]);
            return;
          }
          const chosen = pickNonRepeatingRandom(albumSongs, currentSongItem.id) || albumSongs[0];
          playSong(chosen);
          return;
        }

        const curIdx = albumSongs.findIndex((s) => s.id === currentSongItem.id);
        const prevIdx = curIdx > 0 ? curIdx - 1 : albumSongs.length - 1;
        playSong(albumSongs[prevIdx]);
        return;
      }
    }
    const poolSource = activePlaylistSongsRef.current.length > 0 ? activePlaylistSongsRef.current : songsRef.current;
    const activePool = poolSource.filter((s) => !blocked.includes(s.id));

    if (activePool.length === 0) return;

    // 1: Khi bật Random -> Lùi về bài vừa nghe gần nhất trong lịch sử, nếu lịch sử trống thì random bài khác
    if (isShuffleActive) {
      const unblockedHistory = historyRef.current.filter((s) => !blocked.includes(s.id));
      if (unblockedHistory.length > 0) {
        const prev = unblockedHistory[0];
        setHistory((h) => h.filter((s) => s.id !== prev.id));
        if (currentSongItem) setQueue((q) => [currentSongItem, ...q.filter((s) => s.id !== currentSongItem.id)]);
        playSong(prev);
        return;
      }
      const prevRandom = getRandomSong(true);
      if (prevRandom) {
        playSong(prevRandom);
        return;
      }
    }

    // 2: Lùi bình thường: Nếu có bài vừa nghe trong lịch sử
    const unblockedHistory = historyRef.current.filter((s) => !blocked.includes(s.id));
    if (unblockedHistory.length > 0) {
      const prev = unblockedHistory[0];
      setHistory((h) => h.filter((s) => s.id !== prev.id));
      if (currentSongItem) setQueue((q) => [currentSongItem, ...q.filter((s) => s.id !== currentSongItem.id)]);
      playSong(prev);
      return;
    }

    // 3: Lùi bài trong danh sách hiện tại (danh sách bài hát hoặc playlist cá nhân)
    const curIdx = currentSongItem ? activePool.findIndex((s) => s.id === currentSongItem.id) : -1;
    if (curIdx > 0) {
      playSong(activePool[curIdx - 1]);
      return;
    } else if (curIdx <= 0) {
      // Đang ở bài đầu tiên: lùi sẽ quay về bài cuối cùng của danh sách
      playSong(activePool[activePool.length - 1]);
      return;
    }

    seekTo(0);
  };

  const toggleLike = (songId: string) => {
    const isCurrentlyLiked = likedSongIds.includes(songId);
    const next = isCurrentlyLiked
      ? likedSongIds.filter((id) => id !== songId)
      : [...likedSongIds, songId];

    setLikedSongIds(next);

    if (currentUser?.uid) {
      setCurrentUser((cur) => (cur ? { ...cur, likedSongIds: next } : cur));
      setMembers((prevMembers) =>
        prevMembers.map((m) => (m.uid === currentUser.uid ? { ...m, likedSongIds: next } : m))
      );
      MusicService.saveUserSettings(currentUser.uid, { likedSongIds: next });
    }

    const delta: 1 | -1 = isCurrentlyLiked ? -1 : 1;
    const matchedSong = songs.find((s) => s.id === songId);
    const isAlbumTrack =
      !matchedSong &&
      exclusiveAlbums.some((alb) => (alb.songs || []).some((t) => t.id === songId));
    const currentBase =
      matchedSong?.likesCount ??
      (currentSong?.id === songId ? currentSong.likesCount : 0) ??
      0;
    const optimisticLikes = isCurrentlyLiked
      ? Math.max(0, currentBase - 1)
      : Math.max(1, currentBase + 1);

    // Cập nhật lượt tim theo thời gian thực trên cả danh sách songs và currentSong
    setSongs((prevSongs) =>
      prevSongs.map((s) => (s.id === songId ? { ...s, likesCount: optimisticLikes } : s))
    );

    setCurrentSong((cur) =>
      cur && cur.id === songId ? { ...cur, likesCount: optimisticLikes } : cur
    );

    void MusicService.updateSongLikesCount(songId, delta, isAlbumTrack, optimisticLikes).then(
      (committed) => {
        if (typeof committed === 'number' && !isNaN(committed)) {
          setSongs((prevSongs) =>
            prevSongs.map((s) => (s.id === songId ? { ...s, likesCount: committed } : s))
          );
          setCurrentSong((cur) =>
            cur && cur.id === songId ? { ...cur, likesCount: committed } : cur
          );
        }
      }
    );
  };

  const toggleLikeAlbum = (albumId: string) => {
    setLikedAlbumIds((prev) => {
      const isCurrentlyLiked = prev.includes(albumId);
      const next = isCurrentlyLiked ? prev.filter((id) => id !== albumId) : [...prev, albumId];
      if (currentUser?.uid) {
        setCurrentUser((cur) => (cur ? { ...cur, likedAlbumIds: next } : cur));
        setMembers((prevMembers) =>
          prevMembers.map((m) => (m.uid === currentUser.uid ? { ...m, likedAlbumIds: next } : m))
        );
        MusicService.saveUserSettings(currentUser.uid, { likedAlbumIds: next });
      }
      return next;
    });
  };

  // -------------------------------------------------------------
  // Artist Follow & New Song Notifications
  // -------------------------------------------------------------
  const collectCatalogItemsForArtist = (artistKey: string) => {
    const items: Array<{
      id: string;
      title: string;
      artists: string;
      coverImage?: string;
      isAlbumTrack?: boolean;
      albumId?: string;
      albumTitle?: string;
    }> = [];
    const seen = new Set<string>();

    for (const s of songsRef.current) {
      if (songHasArtist(s.artists, artistKey) && !seen.has(s.id)) {
        seen.add(s.id);
        items.push({
          id: s.id,
          title: s.title,
          artists: s.artists,
          coverImage: s.coverImage,
          isAlbumTrack: false,
        });
      }
    }

    for (const alb of exclusiveAlbumsRef.current) {
      for (const track of alb.songs || []) {
        if (songHasArtist(track.artists, artistKey) && !seen.has(track.id)) {
          seen.add(track.id);
          items.push({
            id: track.id,
            title: track.title,
            artists: track.artists,
            coverImage: track.coverImage || alb.coverImage,
            isAlbumTrack: true,
            albumId: alb.id,
            albumTitle: alb.title,
          });
        }
      }
    }

    return items;
  };

  const isFollowingArtist = (artistName?: string | null): boolean => {
    const key = normalizeArtistKey(artistName);
    if (!key) return false;
    return followedArtists.includes(key);
  };

  const toggleFollowArtist = (artistName: string) => {
    const key = normalizeArtistKey(artistName);
    if (!key) return;

    const uid = currentUser?.uid || null;
    const isCurrentlyFollowed = followedArtistsRef.current.includes(key);
    const nextFollowed = isCurrentlyFollowed
      ? followedArtistsRef.current.filter((k) => k !== key)
      : [...followedArtistsRef.current, key];

    followedArtistsRef.current = nextFollowed;
    setFollowedArtists(nextFollowed);
    writeCachedFollowedArtists(uid, nextFollowed);

    const nextSeen = { ...seenArtistSongIdsRef.current };
    if (isCurrentlyFollowed) {
      delete nextSeen[key];
    } else {
      nextSeen[key] = collectCatalogItemsForArtist(key).map((item) => item.id);
    }
    seenArtistSongIdsRef.current = nextSeen;
    writeCachedArtistNotifs(uid, artistNotificationsRef.current, nextSeen);

    if (uid) {
      setCurrentUser((cur) => (cur ? { ...cur, followedArtists: nextFollowed } : cur));
      MusicService.saveFollowedArtists(uid, nextFollowed);
      MusicService.saveArtistNotifications(uid, artistNotificationsRef.current, nextSeen);
    }
  };

  const showNewSongToast = (notif: ArtistNewSongNotification) => {
    setActiveNewSongToast(notif);
    if (newSongToastTimerRef.current !== null) {
      window.clearTimeout(newSongToastTimerRef.current);
    }
    newSongToastTimerRef.current = window.setTimeout(() => {
      setActiveNewSongToast(null);
      newSongToastTimerRef.current = null;
    }, 8500);
  };

  const dismissNewSongToast = () => {
    if (newSongToastTimerRef.current !== null) {
      window.clearTimeout(newSongToastTimerRef.current);
      newSongToastTimerRef.current = null;
    }
    setActiveNewSongToast(null);
  };

  const persistNotifUpdate = (nextNotifs: ArtistNewSongNotification[]) => {
    const uid = currentUser?.uid || null;
    artistNotificationsRef.current = nextNotifs;
    setArtistNotifications(nextNotifs);
    writeCachedArtistNotifs(uid, nextNotifs, seenArtistSongIdsRef.current);
    if (uid) {
      MusicService.saveArtistNotifications(uid, nextNotifs, seenArtistSongIdsRef.current);
    }
  };

  const markNotificationRead = (notificationId: string) => {
    const next = artistNotificationsRef.current.map((n) =>
      n.id === notificationId ? { ...n, read: true } : n
    );
    persistNotifUpdate(next);
  };

  const markAllNotificationsRead = () => {
    const next = artistNotificationsRef.current.map((n) => ({ ...n, read: true }));
    persistNotifUpdate(next);
  };

  const markArtistNotificationsRead = (artistName: string) => {
    const key = normalizeArtistKey(artistName);
    if (!key) return;
    const next = artistNotificationsRef.current.map((n) =>
      n.artistKey === key ? { ...n, read: true } : n
    );
    persistNotifUpdate(next);
  };

  const clearArtistNotifications = () => {
    persistNotifUpdate([]);
  };

  const playNotificationSong = (notification: ArtistNewSongNotification) => {
    markNotificationRead(notification.id);
    if (activeNewSongToast?.id === notification.id) {
      dismissNewSongToast();
    }
    if (notification.isAlbumTrack && notification.albumId) {
      const alb = exclusiveAlbumsRef.current.find((a) => a.id === notification.albumId);
      const track = alb?.songs?.find((s) => s.id === notification.songId);
      if (alb && track) {
        playAlbumTrack(track, alb);
        return;
      }
    }
    const foundSong = songsRef.current.find((s) => s.id === notification.songId);
    if (foundSong) {
      playSong(foundSong);
      return;
    }
    navigateToArtist(notification.artistName);
  };

  // Detect newly added songs / album tracks for followed artists
  useEffect(() => {
    if (!hasLoadedCatalogSongsRef.current && songs.length === 0) return;
    if (followedArtists.length === 0) return;

    const uid = currentUser?.uid || null;
    const nextSeen = { ...seenArtistSongIdsRef.current };
    let seenChanged = false;
    const existingNotifIds = new Set(artistNotificationsRef.current.map((n) => n.id));
    const newlyGenerated: ArtistNewSongNotification[] = [];

    for (const artistKey of followedArtists) {
      const currentItems = collectCatalogItemsForArtist(artistKey);
      const knownIds = nextSeen[artistKey];

      if (!Array.isArray(knownIds)) {
        nextSeen[artistKey] = currentItems.map((i) => i.id);
        seenChanged = true;
        continue;
      }

      const knownSet = new Set(knownIds);
      const addedItems = currentItems.filter((item) => !knownSet.has(item.id));
      if (addedItems.length > 0) {
        nextSeen[artistKey] = Array.from(new Set([...knownIds, ...addedItems.map((i) => i.id)]));
        seenChanged = true;

        const bioMatch = artistBiosRef.current.find(
          (b) => normalizeArtistKey(b.name) === artistKey
        );

        for (const item of addedItems) {
          const notifId = `${artistKey}__${item.id}`;
          if (existingNotifIds.has(notifId)) continue;
          existingNotifIds.add(notifId);

          const matchedToken =
            parseArtistNames(item.artists).find((tok) => normalizeArtistKey(tok) === artistKey) ||
            bioMatch?.name ||
            artistKey;

          newlyGenerated.push({
            id: notifId,
            artistKey,
            artistName: formatArtistName(bioMatch?.name || matchedToken),
            songId: item.id,
            songTitle: item.title,
            coverImage: item.coverImage || bioMatch?.avatarUrl || '',
            isAlbumTrack: item.isAlbumTrack,
            albumId: item.albumId,
            albumTitle: item.albumTitle,
            createdAt: new Date().toISOString(),
            read: false,
          });
        }
      }
    }

    if (newlyGenerated.length > 0) {
      seenArtistSongIdsRef.current = nextSeen;
      const nextNotifs = [...newlyGenerated.reverse(), ...artistNotificationsRef.current].slice(0, 50);
      artistNotificationsRef.current = nextNotifs;
      setArtistNotifications(nextNotifs);
      writeCachedArtistNotifs(uid, nextNotifs, nextSeen);
      if (uid) {
        MusicService.saveArtistNotifications(uid, nextNotifs, nextSeen);
      }
      showNewSongToast(newlyGenerated[newlyGenerated.length - 1]);
    } else if (seenChanged) {
      seenArtistSongIdsRef.current = nextSeen;
      writeCachedArtistNotifs(uid, artistNotificationsRef.current, nextSeen);
      if (uid) {
        MusicService.saveArtistNotifications(uid, artistNotificationsRef.current, nextSeen);
      }
    }
  }, [songs, exclusiveAlbums, followedArtists, currentUser?.uid]);

  const unreadNotificationCount = artistNotifications.filter((n) => !n.read).length;

  const blockSong = (songId: string) => {
    setBlockedSongIds((prev) => {
      const next = prev.includes(songId) ? prev : [...prev, songId];
      if (currentUser?.uid) {
        MusicService.saveUserSettings(currentUser.uid, { blockedSongIds: next });
      }
      return next;
    });
    if (currentSong?.id === songId) {
      nextSong();
    }
  };

  const unblockSong = (songId: string) => {
    setBlockedSongIds((prev) => {
      const next = prev.filter((id) => id !== songId);
      if (currentUser?.uid) {
        MusicService.saveUserSettings(currentUser.uid, { blockedSongIds: next });
      }
      return next;
    });
  };

  const isSongBlocked = (songId: string): boolean => {
    return blockedSongIds.includes(songId);
  };

  const reportSongIssue = async (songId: string, issue: string): Promise<{ success: boolean; message: string }> => {
    await MusicService.saveSongReport(songId, issue, currentUser?.email || 'Khách vãng lai');
    return { success: true, message: 'Đã gửi báo cáo lỗi thành công!' };
  };

  const toggleShuffle = () => {
    setIsShuffle((prev) => {
      const next = !prev;
      isShuffleRef.current = next;
      const poolSource = activePlaylistSongsRef.current.length > 0 ? activePlaylistSongsRef.current : songsRef.current;
      const blocked = blockedSongIdsRef.current;
      const unblocked = poolSource.filter((s) => !blocked.includes(s.id));

      if (next && unblocked.length > 0) {
        const remaining = unblocked.filter((s) => s.id !== currentSongRef.current?.id);
        const shuffled = [...remaining].sort(() => Math.random() - 0.5);
        setQueue(shuffled);
      } else if (!next && unblocked.length > 0) {
        const currentItem = currentSongRef.current;
        const curIdx = currentItem ? unblocked.findIndex((s) => s.id === currentItem.id) : -1;
        if (curIdx !== -1) {
          const ordered = [...unblocked.slice(curIdx + 1), ...unblocked.slice(0, curIdx)];
          setQueue(ordered);
        } else {
          setQueue(unblocked.slice(1));
        }
      }
      return next;
    });
  };

  const toggleRepeat = () => {
    setRepeatMode((prev) => {
      if (prev === 'off') return 'all';
      if (prev === 'all') return 'one';
      return 'off';
    });
  };

  const setVolume = (val: number) => {
    setVolumeState(val);
    audioEngine.setVolume(val);
    if (isMuted && val > 0) {
      setIsMuted(false);
      audioEngine.setMuted(false);
    }
  };

  const toggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    audioEngine.setMuted(nextMuted);
  };

  const setTheme = (t: ThemeId) => {
    setThemeState(t);
    try {
      document.documentElement.setAttribute('data-theme', t);
      document.body.setAttribute('data-theme', t);
      const rootEl = document.getElementById('root');
      if (rootEl) rootEl.setAttribute('data-theme', t);
    } catch (e) {}
    if (currentUser?.uid) {
      MusicService.saveUserSettings(currentUser.uid, { theme: t });
    }
  };

  useEffect(() => {
    try {
      document.documentElement.setAttribute('data-theme', theme);
      document.body.setAttribute('data-theme', theme);
      const rootEl = document.getElementById('root');
      if (rootEl) rootEl.setAttribute('data-theme', theme);
    } catch (e) {}
  }, [theme]);

  const setIsSnowEnabled = (enabled: boolean) => {
    setIsSnowEnabledState(enabled);
    try {
      localStorage.setItem('xuanken_snow_enabled', String(enabled));
    } catch (e) {}
  };

  const setSleepTimer = (minutes: number | null) => {
    if (minutes === null || minutes <= 0) {
      sleepTimerEndAtRef.current = null;
      setSleepTimerMinutes(null);
      setSleepTimerRemainingSeconds(null);
    } else {
      const totalSecs = minutes * 60;
      sleepTimerEndAtRef.current = Date.now() + totalSecs * 1000;
      setSleepTimerMinutes(minutes);
      setSleepTimerRemainingSeconds(totalSecs);
    }
  };

  const setSleepTimerSeconds = (seconds: number | null) => {
    if (seconds === null || seconds <= 0) {
      sleepTimerEndAtRef.current = null;
      setSleepTimerMinutes(null);
      setSleepTimerRemainingSeconds(null);
    } else {
      sleepTimerEndAtRef.current = Date.now() + seconds * 1000;
      setSleepTimerMinutes(Math.ceil(seconds / 60));
      setSleepTimerRemainingSeconds(seconds);
    }
  };

  // Active wall-clock countdown timer effect for Sleep Timer (immune to mobile OS timer throttling)
  const isSleepTimerActive = sleepTimerRemainingSeconds !== null && sleepTimerRemainingSeconds > 0;
  useEffect(() => {
    if (!isSleepTimerActive) return;

    const tick = () => {
      const endAt = sleepTimerEndAtRef.current;
      if (endAt === null) return;
      const remaining = Math.ceil((endAt - Date.now()) / 1000);
      if (remaining <= 0) {
        sleepTimerEndAtRef.current = null;
        audioEngine.pause();
        setIsPlaying(false);
        setSleepTimerMinutes(null);
        setSleepTimerRemainingSeconds(null);
      } else {
        setSleepTimerRemainingSeconds(remaining);
      }
    };

    const interval = window.setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [isSleepTimerActive]);

  const addToQueue = (song: Song) => {
    setQueue((prev) => (prev.some((s) => s.id === song.id) ? prev : [...prev, song]));
  };

  const removeFromQueue = (songId: string) => {
    setQueue((prev) => prev.filter((s) => s.id !== songId));
  };

  const clearQueue = () => setQueue([]);

  // Store Buy Song
  const buySong = (song: Song, priceOverride?: number, voucherCodeApplied?: string): { success: boolean; message: string } => {
    if (purchasedSongIds.includes(song.id)) {
      return { success: true, message: 'Bạn đã sở hữu bài hát này!' };
    }

    const priceToPay = priceOverride !== undefined ? priceOverride : (song.price ?? 20000);

    if (userBalance < priceToPay) {
      setIsTopUpModalOpen(true);
      return { success: false, message: 'Số dư không đủ. Vui lòng nạp thêm tiền!' };
    }

    const pendingBefore = dailyCheckInRef.current.pendingWalletSyncAmount || 0;
    const usedFromPending = Math.min(pendingBefore, priceToPay);
    const remainingFromMember = priceToPay - usedFromPending;
    const nextPending = Math.max(0, pendingBefore - usedFromPending);
    const nextMemberBalance = Math.max(0, memberBaseBalanceRef.current - remainingFromMember);
    memberBaseBalanceRef.current = nextMemberBalance;

    const newBalance = nextMemberBalance + nextPending;
    const newPurchased = [...purchasedSongIds, song.id];
    setUserBalance(newBalance);
    setPurchasedSongIds(newPurchased);

    if (currentUser) {
      if (usedFromPending > 0) {
        const updatedCheckIn: DailyCheckInState = {
          ...dailyCheckInRef.current,
          pendingWalletSyncAmount: nextPending,
        };
        dailyCheckInRef.current = updatedCheckIn;
        setDailyCheckInState(updatedCheckIn);
        MusicService.saveDailyCheckIn(currentUser.uid, updatedCheckIn);
      }

      const updatedUsedCodes = voucherCodeApplied
        ? Array.from(new Set([...(currentUser.usedVoucherCodes || []), voucherCodeApplied.trim().toUpperCase()]))
        : (currentUser.usedVoucherCodes || []);

      const updatedUser: AppUser = {
        ...currentUser,
        balance: nextMemberBalance,
        purchasedSongIds: newPurchased,
        usedVoucherCodes: updatedUsedCodes,
      };
      setCurrentUser(updatedUser);
      MusicService.upsertMember(updatedUser);

      // Record audit purchase log & entitlement, then unlock protected 128/320 master immediately
      const purchaseId = `pur-${Date.now()}`;
      MusicService.recordPurchase({
        id: purchaseId,
        userId: currentUser.uid,
        userEmail: currentUser.email,
        songId: song.id,
        songTitle: song.title,
        price: priceToPay,
        timestamp: new Date().toISOString(),
      }).then(() => {
        MusicService.fetchSongMasterById(song.id).then((master) => {
          if (master && (master.mp3_128Url || master.mp3Url)) {
            songMastersRef.current[song.id] = master;
            setSongs((prev) =>
              prev.map((s) =>
                s.id === song.id
                  ? {
                      ...s,
                      mp3_128Url: master.mp3_128Url || s.mp3_128Url || '',
                      mp3Url: master.mp3Url || s.mp3Url || '',
                    }
                  : s
              )
            );
            setCurrentSong((cur) =>
              cur && cur.id === song.id
                ? {
                    ...cur,
                    mp3_128Url: master.mp3_128Url || cur.mp3_128Url || '',
                    mp3Url: master.mp3Url || cur.mp3Url || '',
                  }
                : cur
            );
          }
        });
      });
    }

    setIsDemoLimitModalOpen(false);
    setIsBuyModalOpen(false);

    return {
      success: true,
      message: `Mua bài hát "${song.title}" thành công! Bây giờ bạn có thể nghe full và tải về chất lượng ${normalizeAudioFormat(song.audioFormat)}kbps.`,
    };
  };

  const topUpBalance = (amount: number) => {
    const nextMemberBal = memberBaseBalanceRef.current + amount;
    memberBaseBalanceRef.current = nextMemberBal;
    const newBal = nextMemberBal + (dailyCheckInRef.current.pendingWalletSyncAmount || 0);
    setUserBalance(newBal);
    if (currentUser) {
      const updatedUser: AppUser = {
        ...currentUser,
        balance: nextMemberBal,
      };
      setCurrentUser(updatedUser);
      MusicService.upsertMember(updatedUser);
    }
  };

  // Daily Check-In computation & claim action
  const todayVnKey = getVietnamDateParts(new Date()).dateKey;
  const yesterdayVnKey = getYesterdayVietnamKey(new Date());
  const hasCheckedInToday = Boolean(
    currentUser &&
      (dailyCheckInState.lastCheckInDate === todayVnKey ||
        dailyCheckInState.claimedDates.includes(todayVnKey))
  );
  const nextStreakIfClaimToday = hasCheckedInToday
    ? Math.max(1, dailyCheckInState.streak)
    : dailyCheckInState.lastCheckInDate === yesterdayVnKey
    ? dailyCheckInState.streak + 1
    : 1;

  const todayCheckInPreview = calculateDailyCheckInReward(new Date(), nextStreakIfClaimToday, {
    baseReward: siteSettings?.dailyCheckInReward ?? 10000,
    holidayBonus: siteSettings?.holidayCheckInBonus ?? 10000,
  });

  const claimDailyCheckIn = async (): Promise<{
    success: boolean;
    message: string;
    reward?: CheckInRewardBreakdown;
  }> => {
    if (!currentUser) {
      setIsLoginModalOpen(true);
      return { success: false, message: 'Vui lòng đăng nhập để điểm danh nhận tiền!' };
    }
    if (isClaimingCheckIn) {
      return { success: false, message: 'Đang xử lý điểm danh...' };
    }

    const now = new Date();
    const vnToday = getVietnamDateParts(now);
    const vnYesterdayKey = getYesterdayVietnamKey(now);

    setIsClaimingCheckIn(true);
    try {
      // Pull latest check-in snapshot from Firebase first to avoid cross-device overwrite or duplicate claim
      let latestRemote: DailyCheckInState | null = null;
      try {
        latestRemote = await MusicService.fetchDailyCheckIn(currentUser.uid);
      } catch {
        latestRemote = null;
      }

      const currentCheckIn = mergeDailyCheckInStates(dailyCheckInRef.current, latestRemote, {
        lastCheckInDate: currentUser.lastCheckInDate,
        checkInStreak: currentUser.checkInStreak,
      });
      dailyCheckInRef.current = currentCheckIn;
      setDailyCheckInState(currentCheckIn);

      if (
        currentCheckIn.lastCheckInDate === vnToday.dateKey ||
        currentCheckIn.claimedDates.includes(vnToday.dateKey)
      ) {
        return {
          success: false,
          message: 'Hôm nay bạn đã điểm danh trên Firebase rồi. Hãy quay lại vào ngày mai nhé!',
        };
      }

      const nextStreak =
        currentCheckIn.lastCheckInDate === vnYesterdayKey ? currentCheckIn.streak + 1 : 1;
      const breakdown = calculateDailyCheckInReward(now, nextStreak, {
        baseReward: siteSettings?.dailyCheckInReward ?? 10000,
        holidayBonus: siteSettings?.holidayCheckInBonus ?? 10000,
      });

      const record: DailyCheckInRecord = {
        dateKey: vnToday.dateKey,
        lunarLabel: breakdown.holiday.lunarLabel,
        holidayName: breakdown.holiday.name,
        isHoliday: breakdown.holiday.isHoliday,
        isMajorHoliday: breakdown.holiday.isMajorHoliday,
        streak: nextStreak,
        baseAmount: breakdown.baseAmount,
        streakBonus: breakdown.streakBonus,
        holidayBonus: breakdown.holidayBonus,
        totalAmount: breakdown.totalAmount,
        claimedAt: now.toISOString(),
      };

      const pendingBefore = currentCheckIn.pendingWalletSyncAmount || 0;
      const targetMemberBalance = memberBaseBalanceRef.current + pendingBefore + breakdown.totalAmount;

      const syncedToMemberWallet = await MusicService.tryUpdateMemberCheckInWallet(currentUser.uid, {
        balance: targetMemberBalance,
        lastCheckInDate: vnToday.dateKey,
        checkInStreak: nextStreak,
      });

      const nextPendingAmount = syncedToMemberWallet ? 0 : pendingBefore + breakdown.totalAmount;
      const nextClaimedDates = Array.from(
        new Set([...(currentCheckIn.claimedDates || []), vnToday.dateKey])
      )
        .sort()
        .slice(-45);
      const nextHistory = [
        record,
        ...(currentCheckIn.history || []).filter((h) => h.dateKey !== vnToday.dateKey),
      ].slice(0, 45);

      const nextCheckInState: DailyCheckInState = {
        lastCheckInDate: vnToday.dateKey,
        streak: nextStreak,
        totalCheckIns: Math.max((currentCheckIn.totalCheckIns || 0) + 1, nextClaimedDates.length),
        totalEarned: (currentCheckIn.totalEarned || 0) + breakdown.totalAmount,
        pendingWalletSyncAmount: nextPendingAmount,
        claimedDates: nextClaimedDates,
        history: nextHistory,
        updatedAt: Date.now(),
      };

      const saveRes = await MusicService.saveDailyCheckIn(currentUser.uid, nextCheckInState);
      if (!saveRes.success && !syncedToMemberWallet) {
        return {
          success: false,
          message:
            'Chưa thể đồng bộ ngày điểm danh lên Firebase. Vui lòng kiểm tra kết nối mạng rồi thử lại!',
        };
      }

      if (syncedToMemberWallet) {
        memberBaseBalanceRef.current = targetMemberBalance;
      }

      dailyCheckInRef.current = nextCheckInState;
      setDailyCheckInState(nextCheckInState);
      setUserBalance(memberBaseBalanceRef.current + nextPendingAmount);
      setCurrentUser((prev) =>
        prev
          ? {
              ...prev,
              balance: memberBaseBalanceRef.current,
              lastCheckInDate: vnToday.dateKey,
              checkInStreak: nextStreak,
            }
          : prev
      );

      const holidayText = breakdown.holiday.isHoliday && breakdown.holiday.name
        ? ` (Bao gồm thưởng ${breakdown.holiday.name}: +${breakdown.holidayBonus.toLocaleString('vi-VN')}đ)`
        : '';

      return {
        success: true,
        message: `Điểm danh ngày ${vnToday.displayDate} thành công & đã đồng bộ Firebase! Nhận +${breakdown.totalAmount.toLocaleString('vi-VN')}đ vào ví${holidayText}.`,
        reward: breakdown,
      };
    } finally {
      setIsClaimingCheckIn(false);
    }
  };

  // Song CRUD (update songMastersRef immediately & upsert per-song so links are never wiped)
  const addNewSong = async (newSong: Song) => {
    songMastersRef.current = {
      ...songMastersRef.current,
      [newSong.id]: {
        mp3_128Url: newSong.mp3_128Url || '',
        mp3Url: newSong.mp3Url || '',
      },
    };
    const updated = [newSong, ...songs];
    songsRef.current = updated;
    setSongs(updated);
    if (!currentSong) {
      setCurrentSong(newSong);
    }
    const result = await MusicService.upsertSong(newSong);
    await ensureArtistsFromStrings(newSong.artists, newSong.coverImage);
    return result;
  };

  const editSong = async (updatedSong: Song) => {
    songMastersRef.current = {
      ...songMastersRef.current,
      [updatedSong.id]: {
        mp3_128Url: updatedSong.mp3_128Url || '',
        mp3Url: updatedSong.mp3Url || '',
      },
    };
    const updated = songs.map((s) => (s.id === updatedSong.id ? updatedSong : s));
    songsRef.current = updated;
    setSongs(updated);
    if (currentSong?.id === updatedSong.id) {
      setCurrentSong(updatedSong);
    }
    const result = await MusicService.upsertSong(updatedSong);
    await ensureArtistsFromStrings(updatedSong.artists, updatedSong.coverImage);
    return result;
  };

  const batchUpdateSongsDuration = async (
    songUpdates: Array<{ id: string; duration: number }>,
    albumTrackUpdates: Array<{ albumId: string; songId: string; duration: number }>
  ): Promise<{ success: boolean; updatedSongs: number; updatedAlbumTracks: number; error?: string }> => {
    const cleanSongUpdates = (songUpdates || []).filter(
      (u) => u.id && typeof u.duration === 'number' && isFinite(u.duration) && u.duration > 0
    );
    const cleanAlbumUpdates = (albumTrackUpdates || []).filter(
      (u) => u.albumId && u.songId && typeof u.duration === 'number' && isFinite(u.duration) && u.duration > 0
    );

    const songDurMap = new Map<string, number>();
    cleanSongUpdates.forEach((u) => songDurMap.set(u.id, Math.round(u.duration)));

    const albumTrackDurMap = new Map<string, number>();
    cleanAlbumUpdates.forEach((u) =>
      albumTrackDurMap.set(`${u.albumId}::${u.songId}`, Math.round(u.duration))
    );

    if (songDurMap.size > 0) {
      const nextSongs = songsRef.current.map((s) =>
        songDurMap.has(s.id) ? { ...s, duration: songDurMap.get(s.id)! } : s
      );
      songsRef.current = nextSongs;
      setSongs(nextSongs);

      setQueue((prev) =>
        prev.map((q) => (songDurMap.has(q.id) ? { ...q, duration: songDurMap.get(q.id)! } : q))
      );

      setCurrentSong((prev) => {
        if (!prev) return prev;
        if (!prev.isAlbumTrack && songDurMap.has(prev.id)) {
          return { ...prev, duration: songDurMap.get(prev.id)! };
        }
        return prev;
      });
    }

    let nextAlbums = exclusiveAlbumsRef.current;
    if (albumTrackDurMap.size > 0) {
      nextAlbums = exclusiveAlbumsRef.current.map((alb) => {
        const curSongs = Array.isArray(alb.songs) ? alb.songs : [];
        let changed = false;
        const mappedSongs = curSongs.map((trk) => {
          const key = `${alb.id}::${trk.id}`;
          if (albumTrackDurMap.has(key)) {
            changed = true;
            return { ...trk, duration: albumTrackDurMap.get(key)! };
          }
          return trk;
        });
        return changed ? { ...alb, songs: mappedSongs } : alb;
      });
      exclusiveAlbumsRef.current = nextAlbums;
      setExclusiveAlbums(nextAlbums);

      setSelectedAlbum((prev) => {
        if (!prev) return null;
        return nextAlbums.find((a) => a.id === prev.id) || prev;
      });

      setCurrentSong((prev) => {
        if (!prev || !prev.isAlbumTrack || !prev.albumId) return prev;
        const key = `${prev.albumId}::${prev.id}`;
        if (albumTrackDurMap.has(key)) {
          return { ...prev, duration: albumTrackDurMap.get(key)! };
        }
        return prev;
      });
    }

    let overallSuccess = true;
    let errorMsg: string | undefined;

    if (songDurMap.size > 0) {
      const res = await MusicService.updateSongsDurationBatch(
        Array.from(songDurMap.entries()).map(([id, duration]) => ({ id, duration }))
      );
      if (!res.success) {
        overallSuccess = false;
        errorMsg = res.error;
      }
    }

    if (albumTrackDurMap.size > 0) {
      const albRes = await MusicService.saveExclusiveAlbums(nextAlbums);
      if (!albRes.success) {
        overallSuccess = false;
        errorMsg = errorMsg || albRes.error;
      }
    }

    return {
      success: overallSuccess,
      updatedSongs: songDurMap.size,
      updatedAlbumTracks: albumTrackDurMap.size,
      error: errorMsg,
    };
  };

  const batchUpdateSongsPrice = async (
    updates: Array<{ id: string; price: number }>
  ): Promise<{ success: boolean; updatedSongs: number; error?: string }> => {
    const cleanUpdates = (updates || []).filter(
      (u) => u.id && typeof u.price === 'number' && isFinite(u.price) && u.price >= 0
    );

    const priceMap = new Map<string, number>();
    cleanUpdates.forEach((u) => priceMap.set(u.id, Math.max(0, Math.round(u.price))));

    if (priceMap.size === 0) {
      return { success: true, updatedSongs: 0 };
    }

    const applyPricePatch = <T extends Song>(item: T): T => {
      if (!priceMap.has(item.id)) return item;
      const newPrice = priceMap.get(item.id)!;
      const isFree = newPrice <= 0;
      return {
        ...item,
        price: newPrice,
        isFree,
        pricingType: isFree ? 'free' : 'paid',
      };
    };

    const nextSongs = songsRef.current.map((s) => applyPricePatch(s));
    songsRef.current = nextSongs;
    setSongs(nextSongs);

    setQueue((prev) => prev.map((q) => (q.isAlbumTrack ? q : applyPricePatch(q))));

    setCurrentSong((prev) => {
      if (!prev || prev.isAlbumTrack) return prev;
      return applyPricePatch(prev);
    });

    const res = await MusicService.updateSongsPriceBatch(
      Array.from(priceMap.entries()).map(([id, price]) => ({ id, price }))
    );

    return {
      success: res.success,
      updatedSongs: priceMap.size,
      error: res.error,
    };
  };

  const batchUpdateSongsFreeListen = async (
    updates: Array<{
      id: string;
      freeListenStartAt: number | null;
      freeListenEndAt: number | null;
    }>
  ): Promise<{ success: boolean; updatedSongs: number; error?: string }> => {
    const cleanUpdates = (updates || []).filter((u) => typeof u?.id === 'string' && u.id.trim());
    if (cleanUpdates.length === 0) {
      return { success: true, updatedSongs: 0 };
    }

    const scheduleMap = new Map<
      string,
      { freeListenStartAt: number | null; freeListenEndAt: number | null }
    >();
    cleanUpdates.forEach((u) => {
      const startAt = normalizeTimestampMs(u.freeListenStartAt) || null;
      const endAt = normalizeTimestampMs(u.freeListenEndAt) || null;
      scheduleMap.set(u.id.trim(), {
        freeListenStartAt: endAt ? startAt : null,
        freeListenEndAt: endAt,
      });
    });

    const servicePayloads = Array.from(scheduleMap.entries()).map(([id, sched]) => {
      const songObj = songsRef.current.find((s) => s.id === id);
      const cachedMaster = songMastersRef.current[id];
      return {
        id,
        freeListenStartAt: sched.freeListenStartAt,
        freeListenEndAt: sched.freeListenEndAt,
        mp3_128Url: cachedMaster?.mp3_128Url || songObj?.mp3_128Url || '',
        mp3Url: cachedMaster?.mp3Url || songObj?.mp3Url || songObj?.wavUrl || '',
      };
    });

    const applySchedulePatch = <T extends Song>(item: T): T => {
      if (!scheduleMap.has(item.id)) return item;
      const sched = scheduleMap.get(item.id)!;
      const cachedMaster = songMastersRef.current[item.id];
      const active = isSongInScheduledFreeListen({
        isAlbumTrack: item.isAlbumTrack,
        freeListenStartAt: sched.freeListenStartAt,
        freeListenEndAt: sched.freeListenEndAt,
      });
      return {
        ...item,
        freeListenStartAt: sched.freeListenStartAt,
        freeListenEndAt: sched.freeListenEndAt,
        isScheduledFree: active,
        freeListenMp3_128Url: active
          ? cachedMaster?.mp3_128Url || item.mp3_128Url || item.freeListenMp3_128Url || ''
          : '',
        freeListenMp3Url: active
          ? cachedMaster?.mp3Url || item.mp3Url || item.freeListenMp3Url || ''
          : '',
      };
    };

    const nextSongs = songsRef.current.map((s) => applySchedulePatch(s));
    songsRef.current = nextSongs;
    setSongs(nextSongs);

    setQueue((prev) => prev.map((q) => (q.isAlbumTrack ? q : applySchedulePatch(q))));
    setCurrentSong((prev) => {
      if (!prev || prev.isAlbumTrack) return prev;
      return applySchedulePatch(prev);
    });

    const res = await MusicService.updateSongsFreeListenBatch(servicePayloads);
    setScheduleTick((t) => (t + 1) % 100000);

    return {
      success: res.success,
      updatedSongs: scheduleMap.size,
      error: res.error,
    };
  };

  const removeSong = async (songId: string) => {
    const nextMasters = { ...songMastersRef.current };
    delete nextMasters[songId];
    songMastersRef.current = nextMasters;

    const updated = songs.filter((s) => s.id !== songId);
    songsRef.current = updated;
    setSongs(updated);
    if (currentSong?.id === songId) {
      if (updated.length > 0) {
        playSong(updated[0]);
      } else {
        setCurrentSong(null);
        setIsPlaying(false);
      }
    }
    const ok = await MusicService.deleteSong(songId);
    return { success: ok, rtdb: ok, firestore: ok };
  };

  // Sync all state to Firebase in 1 click
  const syncAllToFirebase = async () => {
    return await MusicService.syncAllToFirebase(songs, members, playlists, vouchers, exclusiveAlbums);
  };

  // Seed sample songs to Firebase if empty
  const seedDefaultSongs = async () => {
    const sampleSongs: Song[] = [
      {
        id: 'song-xk-01',
        stt: 1,
        title: 'Cơn Mưa Ngang Qua',
        artists: 'Sơn Tùng M-TP',
        album: 'XuanKen Official',
        duration: 215,
        audioFormat: '128',
        price: 20000,
        playCount: 1420,
        coverImage: 'https://res.cloudinary.com/karaokenbpro-ga/image/upload/v1795941777/IMAGE/LOGOOFFICIAL.webp',
        coverGradient: 'from-purple-600 via-pink-600 to-indigo-800',
        demoUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/BANTINHCADAUTIEN-XUANKEN.mp3',
        mp3_128Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/BANTINHCADAUTIEN-XUANKEN.mp3',
        mp3Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/BANTINHCADAUTIEN-XUANKEN.mp3',
        lrcRaw: '[00:00.00] Cơn Mưa Ngang Qua - Sơn Tùng M-TP\n[00:15.00] Cơn mưa ngang qua, mang em đi xa...\n[00:30.00] Nụ cười ngày nào giờ đã phai nhoà...\n[00:45.00] Anh đứng đây một mình trong bóng tối...',
        lyrics: [
          { time: 0, text: 'Cơn Mưa Ngang Qua - Sơn Tùng M-TP' },
          { time: 15, text: 'Cơn mưa ngang qua, mang em đi xa...' },
          { time: 30, text: 'Nụ cười ngày nào giờ đã phai nhoà...' },
          { time: 45, text: 'Anh đứng đây một mình trong bóng tối...' },
        ],
        releaseDate: '2026',
        plays: '1.4K lượt nghe',
      },
      {
        id: 'song-xk-02',
        stt: 2,
        title: 'Nơi Này Có Anh',
        artists: 'Sơn Tùng M-TP',
        album: 'XuanKen Master Studio',
        duration: 250,
        audioFormat: '320',
        price: 35000,
        playCount: 2850,
        coverImage: 'https://res.cloudinary.com/karaokenbpro-ga/image/upload/v1795941777/IMAGE/LOGOOFFICIAL.webp',
        coverGradient: 'from-amber-500 via-red-600 to-purple-800',
        demoUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/ANHYEUEMSAITHOIDIEM-XUANKEN.mp3',
        mp3_128Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/ANHYEUEMSAITHOIDIEM-XUANKEN.mp3',
        mp3Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/ANHYEUEMSAITHOIDIEM-XUANKEN.mp3',
        lrcRaw: '[00:00.00] Nơi Này Có Anh - Sơn Tùng M-TP\n[00:18.00] Em là ai từ đâu bước đến nơi đây dịu dàng chói chang...\n[00:35.00] Nụ cười ba mươi giây làm anh ngây ngất...\n[00:50.00] Cầm tay anh dựa vai anh kề bên anh mãi thôi...',
        lyrics: [
          { time: 0, text: 'Nơi Này Có Anh - Sơn Tùng M-TP' },
          { time: 18, text: 'Em là ai từ đâu bước đến nơi đây dịu dàng chói chang...' },
          { time: 35, text: 'Nụ cười ba mươi giây làm anh ngây ngất...' },
          { time: 50, text: 'Cầm tay anh dựa vai anh kề bên anh mãi thôi...' },
        ],
        releaseDate: '2026',
        plays: '2.8K lượt nghe',
      },
      {
        id: 'song-xk-03',
        stt: 3,
        title: 'Chúng Ta Của Hiện Tại',
        artists: 'Sơn Tùng M-TP',
        album: 'XuanKen Studio 2026',
        duration: 300,
        audioFormat: '320',
        price: 50000,
        playCount: 3900,
        coverImage: 'https://res.cloudinary.com/karaokenbpro-ga/image/upload/v1795941777/IMAGE/LOGOOFFICIAL.webp',
        coverGradient: 'from-blue-600 via-cyan-600 to-indigo-900',
        demoUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/CAUVONGKHUYET-XUANKEN.mp3',
        mp3_128Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/CAUVONGKHUYET-XUANKEN.mp3',
        mp3Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/CAUVONGKHUYET-XUANKEN.mp3',
        lrcRaw: '[00:00.00] Chúng Ta Của Hiện Tại - Sơn Tùng M-TP\n[00:20.00] Mùa thu mang giấc mơ quay về...\n[00:40.00] Vẫn nguyên vẹn như hôm nào...\n[00:58.00] Điều anh luôn giữ kín trong tim...',
        lyrics: [
          { time: 0, text: 'Chúng Ta Của Hiện Tại - Sơn Tùng M-TP' },
          { time: 20, text: 'Mùa thu mang giấc mơ quay về...' },
          { time: 40, text: 'Vẫn nguyên vẹn như hôm nào...' },
          { time: 58, text: 'Điều anh luôn giữ kín trong tim...' },
        ],
        releaseDate: '2026',
        plays: '3.9K lượt nghe',
      },
    ];

    setSongs(sampleSongs);
    return await MusicService.saveSongsToFirebase(sampleSongs);
  };

  const updateMemberBalance = async (uid: string, newBalance: number) => {
    const updated = members.map((m) => (m.uid === uid ? { ...m, balance: newBalance } : m));
    setMembers(updated);
    if (currentUser?.uid === uid) {
      setCurrentUser({ ...currentUser, balance: newBalance });
      setUserBalance(newBalance);
    }
    const targetMember = updated.find((m) => m.uid === uid);
    if (targetMember) {
      await MusicService.upsertMember(targetMember);
    }
    await MusicService.saveMembers(updated);
  };

  const updateMember = async (uid: string, data: { displayName?: string; role?: 'admin' | 'user'; balance?: number }) => {
    const updated = members.map((m) => {
      if (m.uid === uid) {
        return {
          ...m,
          displayName: data.displayName !== undefined ? data.displayName : m.displayName,
          role: data.role !== undefined ? data.role : m.role,
          balance: data.balance !== undefined ? data.balance : m.balance,
        };
      }
      return m;
    });
    setMembers(updated);
    if (currentUser?.uid === uid) {
      const updatedCurrent = updated.find((m) => m.uid === uid);
      if (updatedCurrent) {
        setCurrentUser(updatedCurrent);
        if (data.balance !== undefined) {
          setUserBalance(data.balance);
        }
      }
    }
    const targetMember = updated.find((m) => m.uid === uid);
    if (targetMember) {
      await MusicService.upsertMember(targetMember);
    }
    await MusicService.saveMembers(updated);
  };

  const removeMember = async (uid: string) => {
    const updated = members.filter((m) => m.uid !== uid);
    setMembers(updated);
    await MusicService.deleteMember(uid);
  };

  const toggleMemberRole = async (uid: string) => {
    const updated = members.map((m) => {
      if (m.uid === uid) {
        const nextRole: 'admin' | 'user' = m.role === 'admin' ? 'user' : 'admin';
        return { ...m, role: nextRole };
      }
      return m;
    });
    setMembers(updated);
    if (currentUser?.uid === uid) {
      const updatedCurrent = updated.find((m) => m.uid === uid);
      if (updatedCurrent) setCurrentUser(updatedCurrent);
    }
    await MusicService.saveMembers(updated);
  };

  const addAdminByEmail = async (email: string): Promise<{ success: boolean; message: string }> => {
    const cleanEmail = email.toLowerCase().trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { success: false, message: 'Vui lòng nhập địa chỉ email hợp lệ!' };
    }

    // Check if member already exists in members list
    const existingMember = members.find((m) => m.email.toLowerCase().trim() === cleanEmail);
    if (existingMember) {
      if (existingMember.role === 'admin') {
        return { success: true, message: `Thành viên "${cleanEmail}" hiện đã có quyền Admin toàn quyền!` };
      }
      const updated: AppUser = { ...existingMember, role: 'admin' };
      setMembers((prev) => prev.map((m) => (m.uid === updated.uid ? updated : m)));
      await MusicService.upsertMember(updated);
      return { success: true, message: `Đã cấp quyền Admin toàn quyền cho "${cleanEmail}" thành công!` };
    }

    // Create new admin member entry
    const newAdminUid = `admin_${Date.now()}`;
    const newAdmin: AppUser = {
      uid: newAdminUid,
      email: cleanEmail,
      displayName: cleanEmail.split('@')[0] || 'Admin',
      balance: siteSettings?.defaultStartingBalance ?? 500000,
      purchasedSongIds: [],
      blockedSongIds: [],
      role: 'admin',
      createdAt: new Date().toLocaleDateString('vi-VN'),
    };

    const updatedMembers = [...members, newAdmin];
    setMembers(updatedMembers);
    await MusicService.saveMembers(updatedMembers);
    return {
      success: true,
      message: `Đã tạo quyền Admin toàn quyền cho "${cleanEmail}". Khi tài khoản này đăng nhập sẽ nhận toàn bộ quyền quản trị.`,
    };
  };


  // 1. Media Session API for Lockscreen and System Controls (always bound to fresh refs)
  useEffect(() => {
    audioEngine.updateMediaSession(currentSong, isPlaying, {
      onPlay: () => {
        setIsPlaying(true);
        audioEngine.resume().catch(() => {});
      },
      onPause: () => {
        setIsPlaying(false);
        audioEngine.pause();
      },
      onPrev: () => prevSongRef.current(),
      onNext: () => nextSongRef.current(),
      onSeek: (secs: number) => seekToRef.current(secs),
    });
  }, [currentSong, isPlaying]);

  // 2. Deep Linking (/:slug/:code.html, /bai-hat/:slug/:code.html, ?song=song-id, ?album=, ?playlist=)
  const hasProcessedDeepLinkRef = useRef(false);
  useEffect(() => {
    if (hasProcessedDeepLinkRef.current) return;
    try {
      let songParam: string | null = null;
      let slugHint: string | null = null;
      let albumParam: string | null = null;
      let playlistParam: string | null = null;

      if (typeof window !== 'undefined') {
        const ssrPayload = (window as unknown as { __XUANKEN_SHARED_SONG__?: { songId?: string; shareId?: string; slug?: string } }).__XUANKEN_SHARED_SONG__;
        const metaSongId = document.querySelector('meta[name="xuanken:song-id"]')?.getAttribute('content');
        const parsedPath = parseSongPermalinkPath(window.location.pathname);

        if (ssrPayload?.songId) {
          songParam = ssrPayload.songId;
          slugHint = ssrPayload.slug || parsedPath?.slug || null;
        } else if (metaSongId) {
          songParam = metaSongId;
          slugHint = parsedPath?.slug || null;
        } else if (parsedPath) {
          songParam = parsedPath.code;
          slugHint = parsedPath.slug;
        }

        const urlObj = new URL(window.location.href);
        if (!songParam) {
          songParam = urlObj.searchParams.get('song');
        }
        albumParam = urlObj.searchParams.get('album');
        playlistParam = urlObj.searchParams.get('playlist');

        // Support hash params as fallback (e.g. #/?song=...)
        if (!songParam && window.location.hash.includes('?')) {
          const hashParams = new URLSearchParams(window.location.hash.split('?')[1]);
          songParam = hashParams.get('song') || songParam;
          albumParam = hashParams.get('album') || albumParam;
          playlistParam = hashParams.get('playlist') || playlistParam;
        }
      }

      if (songParam) {
        const decodedParam = decodeURIComponent(songParam).trim();

        // Check if library/albums have loaded yet; if not, wait for next render
        const hasSongsLoaded = (songs && songs.length > 0) || (exclusiveAlbums && exclusiveAlbums.length > 0);
        if (!hasSongsLoaded) return;

        const isMobileClient =
          viewMode === 'mobile' ||
          (viewMode === 'auto' && typeof window !== 'undefined' && window.innerWidth < 768);

        // Search in standard songs (matches song.id, shareId, or deterministic shareCode)
        const standardSong =
          (songs || []).find((s) => matchesSongPermalinkIdentifier(s, decodedParam)) ||
          (slugHint
            ? (songs || []).find((s) => buildSongSlug(s.title, s.artists) === slugHint.toLowerCase())
            : undefined);
        if (standardSong) {
          hasProcessedDeepLinkRef.current = true;
          setSelectedArtistName(null);
          setSelectedPlaylist(null);
          setSelectedAlbum(null);
          setActiveDesktopTab('discover');
          setActiveMobileTab('discover');
          setOpenedViaPermalinkSong(standardSong);
          if (isMobileClient) {
            setIsMobileFullPlayerOpen(true);
          }
          playSong(standardSong);
          return;
        }

        // Search in allSearchableSongs
        const searchableSong =
          (allSearchableSongs || []).find((s) => matchesSongPermalinkIdentifier(s, decodedParam)) ||
          (slugHint
            ? (allSearchableSongs || []).find((s) => buildSongSlug(s.title, s.artists) === slugHint.toLowerCase())
            : undefined);
        if (searchableSong) {
          hasProcessedDeepLinkRef.current = true;
          setSelectedArtistName(null);
          setSelectedPlaylist(null);
          if (searchableSong.isAlbumTrack && searchableSong.albumId) {
            const matchedAlb = (exclusiveAlbums || []).find((a) => a.id === searchableSong.albumId);
            if (matchedAlb) setSelectedAlbum(matchedAlb);
            setActiveDesktopTab('albums');
            setActiveMobileTab('albums');
          } else {
            setSelectedAlbum(null);
            setActiveDesktopTab('discover');
            setActiveMobileTab('discover');
          }
          setOpenedViaPermalinkSong(searchableSong);
          if (isMobileClient) {
            setIsMobileFullPlayerOpen(true);
          }
          playSong(searchableSong);
          return;
        }

        // Search in curated albums
        for (const alb of (exclusiveAlbums || [])) {
          const track =
            (alb.songs || []).find((s) => matchesSongPermalinkIdentifier(s, decodedParam)) ||
            (slugHint
              ? (alb.songs || []).find((s) => buildSongSlug(s.title, s.artists || alb.artist) === slugHint.toLowerCase())
              : undefined);
          if (track) {
            hasProcessedDeepLinkRef.current = true;
            setSelectedArtistName(null);
            setSelectedPlaylist(null);
            setSelectedAlbum(alb);
            setActiveDesktopTab('albums');
            setActiveMobileTab('albums');
            setOpenedViaPermalinkSong({
              ...track,
              albumId: alb.id,
              album: alb.title,
              artists: track.artists || alb.artist,
              coverImage: track.coverImage || alb.coverImage,
              price: 0,
              lyrics: track.lyrics || [],
              isAlbumTrack: true,
            });
            if (isMobileClient) {
              setIsMobileFullPlayerOpen(true);
            }
            playAlbumTrack(track, alb);
            return;
          }
        }
      } else if (albumParam) {
        const decodedAlbum = decodeURIComponent(albumParam).trim().toLowerCase();
        const foundAlb = (exclusiveAlbums || []).find((a) => a.id.toLowerCase() === decodedAlbum);
        if (foundAlb) {
          hasProcessedDeepLinkRef.current = true;
          setSelectedAlbum(foundAlb);
          setActiveDesktopTab('albums');
          setActiveMobileTab('albums');
        }
      } else if (playlistParam) {
        const decodedPl = decodeURIComponent(playlistParam).trim().toLowerCase();
        const foundPl = (playlists || []).find((p) => p.id.toLowerCase() === decodedPl);
        if (foundPl) {
          hasProcessedDeepLinkRef.current = true;
          setSelectedPlaylist(foundPl);
          setActiveDesktopTab('library');
          setActiveMobileTab('library');
        }
      }
    } catch (e) {}
  }, [songs, exclusiveAlbums, playlists, allSearchableSongs]);

  // 2b. Sync browser address bar to ZingMP3-style /:slug/:code.html when playing a song
  useEffect(() => {
    if (typeof window === 'undefined' || !currentSong) return;
    try {
      const nextPath = buildSongPermalinkPath(currentSong);
      const isWebForced = /[?&]web=1(?:&|$)/i.test(window.location.search);
      const nextUrl = isWebForced ? `${nextPath}?web=1` : nextPath;
      if (window.location.pathname !== nextPath || (window.location.search && !isWebForced)) {
        window.history.replaceState(null, '', nextUrl);
      }
      const brand = siteSettings?.siteName?.trim() || 'XuanKen Music';
      document.title = `${currentSong.title} - ${currentSong.artists} | ${brand}`;
    } catch {}
  }, [currentSong?.id, currentSong?.title, currentSong?.artists, siteSettings?.siteName]);

  // 3. Playback Rate & Crossfade setters
  const setPlaybackRate = (rate: number) => {
    setPlaybackRateState(rate);
    audioEngine.setPlaybackRate(rate);
  };

  const setCrossfadeDuration = (sec: number) => {
    setCrossfadeDurationState(sec);
    audioEngine.setCrossfadeDuration(sec);
    MusicService.saveAudioSettings(preferredAudioFormat, songFormatMap, currentUser?.uid, sec);
  };

  // 4. Custom Playlists Handlers (100% Firebase Synced)
  const createPlaylist = async (name: string, description?: string): Promise<Playlist> => {
    const newPlaylist: Playlist = {
      id: `pl-${Date.now()}`,
      name: name.trim() || 'Playlist Mới',
      description: description?.trim() || '',
      coverImage: 'https://res.cloudinary.com/karaokenbpro-ga/image/upload/v1795941777/IMAGE/LOGOOFFICIAL.webp',
      songIds: [],
      userId: currentUser?.uid,
      createdAt: new Date().toISOString(),
    };
    const updated = [newPlaylist, ...playlists];
    setPlaylists(updated);
    await MusicService.upsertPlaylist(newPlaylist);
    return newPlaylist;
  };

  const deletePlaylist = async (id: string) => {
    const updated = playlists.filter((p) => p.id !== id);
    setPlaylists(updated);
    if (selectedPlaylist?.id === id) {
      setSelectedPlaylist(null);
    }
    await MusicService.deletePlaylist(id);
  };

  const addSongToPlaylist = async (playlistId: string, songId: string) => {
    const target = playlists.find((p) => p.id === playlistId);
    if (!target) return;
    if (target.songIds.includes(songId)) return;
    const updated: Playlist = {
      ...target,
      songIds: [...target.songIds, songId],
    };
    const nextList = playlists.map((p) => (p.id === playlistId ? updated : p));
    setPlaylists(nextList);
    if (selectedPlaylist?.id === playlistId) {
      setSelectedPlaylist(updated);
    }
    await MusicService.upsertPlaylist(updated);
  };

  const removeSongFromPlaylist = async (playlistId: string, songId: string) => {
    const target = playlists.find((p) => p.id === playlistId);
    if (!target) return;
    const updated: Playlist = {
      ...target,
      songIds: target.songIds.filter((id) => id !== songId),
    };
    const nextList = playlists.map((p) => (p.id === playlistId ? updated : p));
    setPlaylists(nextList);
    if (selectedPlaylist?.id === playlistId) {
      setSelectedPlaylist(updated);
    }
    await MusicService.upsertPlaylist(updated);
  };

  const handleSetPlaybackSource = (source: string) => {
    setPlaybackSource(source);
  };

  const playCustomPool = (poolList: Song[], sourceName: string, shuffleMode: boolean = false, startSong?: Song) => {
    const blocked = blockedSongIdsRef.current;
    const unblocked = poolList.filter((s) => !blocked.includes(s.id));
    if (unblocked.length === 0) return;

    setPlaybackSource(sourceName);
    activePoolModeRef.current = 'playlist';
    recentPlayedIdsRef.current = [];
    setActivePlaylistSongs(unblocked);
    activePlaylistSongsRef.current = unblocked;

    let target: Song;
    if (startSong && unblocked.some((s) => s.id === startSong.id)) {
      target = startSong;
    } else if (shuffleMode) {
      const randIdx = Math.floor(Math.random() * unblocked.length);
      target = unblocked[randIdx];
    } else {
      target = unblocked[0];
    }

    if (shuffleMode) {
      setIsShuffle(true);
      isShuffleRef.current = true;
      const remaining = unblocked.filter((s) => s.id !== target.id);
      const shuffled = [...remaining].sort(() => Math.random() - 0.5);
      setQueue(shuffled);
    } else {
      setIsShuffle(false);
      isShuffleRef.current = false;
      const idx = unblocked.findIndex((s) => s.id === target.id);
      const inOrderQueue = idx !== -1 ? [...unblocked.slice(idx + 1), ...unblocked.slice(0, idx)] : unblocked.slice(1);
      setQueue(inOrderQueue);
    }

    playSong(target);
  };

  const playSongFromPool = (song: Song, poolList: Song[], sourceName: string) => {
    const blocked = blockedSongIdsRef.current;
    const unblocked = poolList.filter((s) => !blocked.includes(s.id));
    if (unblocked.length === 0) {
      playSong(song);
      return;
    }

    setPlaybackSource(sourceName);
    activePoolModeRef.current = 'playlist';
    recentPlayedIdsRef.current = [];
    setActivePlaylistSongs(unblocked);
    activePlaylistSongsRef.current = unblocked;

    if (isShuffleRef.current) {
      const remaining = unblocked.filter((s) => s.id !== song.id);
      setQueue([...remaining].sort(() => Math.random() - 0.5));
    } else {
      const idx = unblocked.findIndex((s) => s.id === song.id);
      const inOrderQueue =
        idx !== -1 ? [...unblocked.slice(idx + 1), ...unblocked.slice(0, idx)] : unblocked.slice(1);
      setQueue(inOrderQueue);
    }

    playSong(song);
  };

  const playPlaylist = (playlist: Playlist, mode: 'order' | 'shuffle' = 'order') => {
    const targetIds = Array.isArray(playlist?.songIds) ? playlist.songIds : [];
    const pool = (allSearchableSongs && allSearchableSongs.length > 0) ? allSearchableSongs : songsRef.current;
    const blocked = blockedSongIdsRef.current;
    const uniqueMap = new Map<string, Song>();
    targetIds.forEach((id) => {
      const found = pool.find((s) => s.id === id);
      if (found && !blocked.includes(found.id) && !uniqueMap.has(found.id)) {
        uniqueMap.set(found.id, found);
      }
    });
    const pSongs = Array.from(uniqueMap.values()).sort((a, b) =>
      a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' })
    );
    if (pSongs.length > 0) {
      if (mode === 'shuffle') {
        const randIdx = Math.floor(Math.random() * pSongs.length);
        playCustomPool(pSongs, playlist.name, true, pSongs[randIdx]);
      } else {
        playCustomPool(pSongs, playlist.name, false, pSongs[0]);
      }
    }
  };

  const openAddToPlaylistModal = (song: Song) => {
    setSongForPlaylistModal(song);
    setIsPlaylistModalOpen(true);
  };

  // 5. Deep Linking & Share Modal
  const openShareModal = (song: Song) => {
    setSongToShare(song);
    setIsShareModalOpen(true);
  };

  // 6. Vouchers Handlers
  const applyVoucher = (code: string, currentPrice: number) => {
    const cleanCode = code.trim().toUpperCase();
    const usedVouchers: string[] = currentUser?.usedVoucherCodes || [];
    if (usedVouchers.includes(cleanCode)) {
      return {
        success: false,
        discountAmount: 0,
        finalPrice: currentPrice,
        message: 'Bạn đã dùng voucher này rồi',
      };
    }

    const found = vouchers.find((v) => v.code.toUpperCase() === cleanCode && v.isActive);
    if (!found) {
      return {
        success: false,
        discountAmount: 0,
        finalPrice: currentPrice,
        message: 'Mã giảm giá không hợp lệ hoặc đã hết hạn.',
      };
    }

    let discount = 0;
    if (found.discountType === 'percent') {
      discount = Math.round(currentPrice * (found.discountValue / 100));
    } else {
      discount = found.discountValue;
    }

    discount = Math.min(discount, currentPrice);
    const finalPrice = Math.max(0, currentPrice - discount);

    return {
      success: true,
      discountAmount: discount,
      finalPrice,
      message: `Áp dụng thành công: ${found.description}`,
      voucher: found,
    };
  };

  const addVoucher = async (voucher: Voucher) => {
    const updated = [voucher, ...vouchers.filter((v) => v.id !== voucher.id)];
    setVouchers(updated);
    await MusicService.upsertVoucher(voucher);
  };

  const removeVoucher = async (id: string) => {
    const updated = vouchers.filter((v) => v.id !== id);
    setVouchers(updated);
    await MusicService.deleteVoucher(id);
  };

  // 7. Download Song (Protected for paid songs; free songs & album tracks downloadable by everyone)
  const downloadSong = async (song: Song, format: AudioFormat = '320') => {
    const isFreeTrack = !song.isAlbumTrack && (song.price ?? 0) <= 0;
    if (!isFreeTrack && !isSongPurchased(song.id) && !isAdmin) {
      return {
        success: false,
        message: 'Bạn chưa mua bản quyền bài hát này. Vui lòng thanh toán trước khi tải về!',
      };
    }
    return MusicService.downloadSongAudio(song, normalizeAudioFormat(format));
  };

  // -------------------------------------------------------------
  // Exclusive / Curated Albums (Album Nhạc Hay - Strict Isolation)
  // -------------------------------------------------------------
  const addExclusiveAlbum = async (albumData: Omit<ExclusiveAlbum, 'id' | 'createdAt' | 'songs'>): Promise<ExclusiveAlbum> => {
    const id = 'alb-' + Date.now();
    const newAlbum: ExclusiveAlbum = {
      ...albumData,
      id,
      songs: [],
      createdAt: new Date().toISOString(),
    };
    const updated = [newAlbum, ...exclusiveAlbums];
    setExclusiveAlbums(updated);
    writeCachedAlbums(updated);
    await MusicService.saveExclusiveAlbums(updated);
    return newAlbum;
  };

  const updateExclusiveAlbum = async (id: string, albumData: Partial<ExclusiveAlbum>) => {
    const updated = exclusiveAlbums.map((a) => {
      if (a.id === id) {
        return {
          ...a,
          ...albumData,
          songs: Array.isArray(albumData.songs) ? albumData.songs : (a.songs || []),
        };
      }
      return a;
    });
    setExclusiveAlbums(updated);
    writeCachedAlbums(updated);
    if (selectedAlbum?.id === id) {
      setSelectedAlbum((prev) => (prev ? {
        ...prev,
        ...albumData,
        songs: Array.isArray(albumData.songs) ? albumData.songs : (prev.songs || []),
      } : null));
    }
    await MusicService.saveExclusiveAlbums(updated);
  };

  const deleteExclusiveAlbum = async (id: string) => {
    const updated = exclusiveAlbums.filter((a) => a.id !== id);
    setExclusiveAlbums(updated);
    writeCachedAlbums(updated);
    if (selectedAlbum?.id === id) {
      setSelectedAlbum(null);
    }
    await MusicService.deleteExclusiveAlbum(id);
    await MusicService.saveExclusiveAlbums(updated);
  };

  const addSongToAlbum = async (albumId: string, songData: Omit<AlbumSong, 'id' | 'albumId' | 'createdAt'>): Promise<AlbumSong> => {
    const songId = 'albsong-' + Date.now();
    const existingAlbum = exclusiveAlbums.find((a) => a.id === albumId);
    const existingSongs = Array.isArray(existingAlbum?.songs) ? existingAlbum.songs : [];
    const newSong: AlbumSong = {
      ...songData,
      id: songId,
      albumId,
      stt: existingSongs.length + 1,
      createdAt: new Date().toISOString(),
    };
    const updated = exclusiveAlbums.map((a) => {
      if (a.id === albumId) {
        const curSongs = Array.isArray(a.songs) ? a.songs : [];
        const nextSongs = [...curSongs, newSong].map((s, idx) => ({ ...s, stt: idx + 1 }));
        return {
          ...a,
          songs: nextSongs,
        };
      }
      return a;
    });
    setExclusiveAlbums(updated);
    if (selectedAlbum?.id === albumId) {
      setSelectedAlbum((prev) => {
        if (!prev) return null;
        const curSongs = Array.isArray(prev.songs) ? prev.songs : [];
        const nextSongs = [...curSongs, newSong].map((s, idx) => ({ ...s, stt: idx + 1 }));
        return {
          ...prev,
          songs: nextSongs,
        };
      });
    }
    exclusiveAlbumsRef.current = updated;
    await MusicService.saveExclusiveAlbums(updated);
    await ensureArtistsFromStrings(newSong.artists, newSong.coverImage || existingAlbum?.coverImage);
    return newSong;
  };

  const updateSongInAlbum = async (albumId: string, songId: string, songData: Partial<AlbumSong>) => {
    const targetAlbum = exclusiveAlbums.find((a) => a.id === albumId);
    const targetSong = targetAlbum?.songs?.find((s) => s.id === songId);
    const updated = exclusiveAlbums.map((a) => {
      if (a.id === albumId) {
        const curSongs = Array.isArray(a.songs) ? a.songs : [];
        return {
          ...a,
          songs: curSongs.map((s) => (s.id === songId ? { ...s, ...songData } : s)),
        };
      }
      return a;
    });
    setExclusiveAlbums(updated);
    exclusiveAlbumsRef.current = updated;
    if (selectedAlbum?.id === albumId) {
      setSelectedAlbum((prev) => {
        if (!prev) return null;
        const curSongs = Array.isArray(prev.songs) ? prev.songs : [];
        return {
          ...prev,
          songs: curSongs.map((s) => (s.id === songId ? { ...s, ...songData } : s)),
        };
      });
    }
    await MusicService.saveExclusiveAlbums(updated);
    if (songData.artists) {
      await ensureArtistsFromStrings(
        songData.artists,
        songData.coverImage || targetSong?.coverImage || targetAlbum?.coverImage
      );
    }
  };

  const removeSongFromAlbum = async (albumId: string, songId: string) => {
    const updated = exclusiveAlbums.map((a) => {
      if (a.id === albumId) {
        const curSongs = Array.isArray(a.songs) ? a.songs : [];
        const filtered = curSongs.filter((s) => s.id !== songId).map((s, idx) => ({ ...s, stt: idx + 1 }));
        return {
          ...a,
          songs: filtered,
        };
      }
      return a;
    });
    setExclusiveAlbums(updated);
    if (selectedAlbum?.id === albumId) {
      setSelectedAlbum((prev) => {
        if (!prev) return null;
        const curSongs = Array.isArray(prev.songs) ? prev.songs : [];
        const filtered = curSongs.filter((s) => s.id !== songId).map((s, idx) => ({ ...s, stt: idx + 1 }));
        return {
          ...prev,
          songs: filtered,
        };
      });
    }
    await MusicService.saveExclusiveAlbums(updated);
  };

  const reorderSongInAlbum = async (albumId: string, songId: string, direction: 'up' | 'down') => {
    const album = exclusiveAlbums.find((a) => a.id === albumId);
    if (!album) return;
    const curSongs = Array.isArray(album.songs) ? [...album.songs] : [];
    const idx = curSongs.findIndex((s) => s.id === songId);
    if (idx === -1) return;
    if (direction === 'up' && idx === 0) return;
    if (direction === 'down' && idx === curSongs.length - 1) return;

    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    const temp = curSongs[idx];
    curSongs[idx] = curSongs[targetIdx];
    curSongs[targetIdx] = temp;

    const reindexed = curSongs.map((s, i) => ({ ...s, stt: i + 1 }));
    const updated = exclusiveAlbums.map((a) => (a.id === albumId ? { ...a, songs: reindexed } : a));
    setExclusiveAlbums(updated);
    if (selectedAlbum?.id === albumId) {
      setSelectedAlbum((prev) => (prev ? { ...prev, songs: reindexed } : null));
    }
    await MusicService.saveExclusiveAlbums(updated);
  };

  const moveSongBetweenAlbums = async (sourceAlbumId: string, targetAlbumId: string, songId: string) => {
    if (!sourceAlbumId || !targetAlbumId || sourceAlbumId === targetAlbumId) return;
    const currentAlbums = exclusiveAlbumsRef.current || exclusiveAlbums;
    const sourceAlbum = currentAlbums.find((a) => a.id === sourceAlbumId);
    const targetAlbum = currentAlbums.find((a) => a.id === targetAlbumId);
    if (!sourceAlbum || !targetAlbum) {
      throw new Error('Không tìm thấy album nguồn hoặc album đích.');
    }

    const sourceSongs = Array.isArray(sourceAlbum.songs) ? sourceAlbum.songs : [];
    const songToMove = sourceSongs.find((s) => s.id === songId);
    if (!songToMove) {
      throw new Error('Không tìm thấy bài hát cần chuyển trong album này.');
    }

    const targetSongs = Array.isArray(targetAlbum.songs) ? targetAlbum.songs : [];
    const movedSong: AlbumSong = {
      ...songToMove,
      albumId: targetAlbumId,
      coverImage: songToMove.coverImage || targetAlbum.coverImage || sourceAlbum.coverImage,
      stt: targetSongs.length + 1,
    };

    const updated = currentAlbums.map((a) => {
      if (a.id === sourceAlbumId) {
        const remaining = (Array.isArray(a.songs) ? a.songs : [])
          .filter((s) => s.id !== songId)
          .map((s, idx) => ({ ...s, stt: idx + 1 }));
        return { ...a, songs: remaining };
      }
      if (a.id === targetAlbumId) {
        const nextTargetSongs = [...(Array.isArray(a.songs) ? a.songs : []), movedSong].map((s, idx) => ({
          ...s,
          stt: idx + 1,
        }));
        return { ...a, songs: nextTargetSongs };
      }
      return a;
    });

    const res = await MusicService.saveExclusiveAlbums(updated);
    if (!res.success) {
      throw new Error(res.error || 'Không thể lưu thay đổi sang album đích lên Firebase.');
    }

    setExclusiveAlbums(updated);
    exclusiveAlbumsRef.current = updated;

    if (selectedAlbum?.id === sourceAlbumId || selectedAlbum?.id === targetAlbumId) {
      const updatedSelected = updated.find((a) => a.id === selectedAlbum.id) || null;
      setSelectedAlbum(updatedSelected);
    }

    setCurrentSong((cur) => {
      if (!cur || cur.id !== songId) return cur;
      return {
        ...cur,
        albumId: targetAlbumId,
        album: targetAlbum.title,
      };
    });
  };

  const seedDefaultAlbums = async (): Promise<{ success: boolean; error?: string }> => {
    const res = await MusicService.seedDefaultAlbums();
    if (res.success) {
      const refreshed = await MusicService.fetchExclusiveAlbums();
      setExclusiveAlbums(refreshed);
      writeCachedAlbums(refreshed);
    }
    return res;
  };

  const syncExclusiveAlbumsToFirebase = async (): Promise<{ success: boolean; rtdb: boolean; firestore: boolean; error?: string }> => {
    return await MusicService.saveExclusiveAlbums(exclusiveAlbums);
  };

  const playAlbumTrack = (track: AlbumSong, album: ExclusiveAlbum, shuffle: boolean = false) => {
    // Strictly convert album tracks for isolated playback without altering the global songs catalog
    const rawList = Array.isArray(album?.songs) ? album.songs : [];
    const isNhacTre =
      album?.title?.toLowerCase().includes('nhạc trẻ') ||
      (album?.genre && album?.genre?.toLowerCase().includes('nhạc trẻ')) ||
      album?.title?.toLowerCase().includes('tuyển tập');
    const albumSongsList = isNhacTre
      ? [...rawList].sort((a, b) => a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' }))
      : rawList;

    const albumAsSongs: Song[] = albumSongsList.map((s, idx) => ({
      id: s.id,
      stt: s.stt || idx + 1,
      title: s.title,
      artists: s.artists || album.artist || 'XuanKen Official',
      duration: s.duration && s.duration > 0 ? s.duration : 210,
      audioFormat: normalizeAudioFormat(s.audioFormat),
      coverImage: s.coverImage || album.coverImage,
      coverGradient: 'from-purple-900 to-indigo-950',
      album: album.title,
      price: 0,
      isPurchased: true,
      demoUrl: s.demoUrl || s.mp3Url || s.wavUrl,
      mp3_128Url: s.mp3_128Url || s.mp3Url,
      mp3Url: s.mp3Url || s.wavUrl,
      lyrics: s.lyrics || [],
      lrcRaw: s.lrcRaw,
      plays: `${(s.playCount || 0).toLocaleString('vi-VN')} lượt nghe`,
      playCount: s.playCount || 0,
      isAlbumTrack: true,
      albumId: album.id,
    }));

    handleSetPlaybackSource(`Album: ${album.title}`);
    activePoolModeRef.current = 'album';
    recentPlayedIdsRef.current = [];
    setActivePlaylistSongs(albumAsSongs);
    activePlaylistSongsRef.current = albumAsSongs;

    const target = albumAsSongs.find((s) => s.id === track.id) || albumAsSongs[0];
    if (target) {
      if (shuffle) {
        setIsShuffle(true);
        isShuffleRef.current = true;
        const remaining = albumAsSongs.filter((s) => s.id !== target.id);
        const shuffled = [...remaining].sort(() => Math.random() - 0.5);
        setQueue(shuffled);
        playSong(target);
      } else {
        setIsShuffle(false);
        isShuffleRef.current = false;
        const idx = albumAsSongs.findIndex((s) => s.id === target.id);
        const customQueue = idx !== -1 ? [...albumAsSongs.slice(idx + 1), ...albumAsSongs.slice(0, idx)] : albumAsSongs.slice(1);
        setQueue(customQueue);
        playSong(target);
      }
    }
  };

  // Permanently migrate legacy GitHub logo URLs stored in Firebase once per admin session (deferred so login/render never stalls)
  useEffect(() => {
    if (isAdmin && !hasMigratedLegacyLogosRef.current) {
      hasMigratedLegacyLogosRef.current = true;
      const timerId = window.setTimeout(() => {
        MusicService.migrateLegacyLogoUrlsInFirebase().catch(() => {});
      }, 4000);
      return () => window.clearTimeout(timerId);
    }
  }, [isAdmin]);

  // Fetch full members list ONLY when Admin actually opens the Admin panel (saves 2 roundtrips on startup)
  useEffect(() => {
    const isAdminTabActive = activeDesktopTab === 'admin' || activeMobileTab === 'admin';
    if (isAdmin && isAdminTabActive) {
      MusicService.fetchMembers().then((loadedMembers) => {
        if (loadedMembers && loadedMembers.length > 0) {
          setMembers(loadedMembers);
        } else if (currentUser) {
          setMembers([currentUser]);
        }
      });
    }
  }, [isAdmin, activeDesktopTab, activeMobileTab, currentUser?.uid]);

  return (
    <MusicContext.Provider
      value={{
        songs,
        currentSong,
        isPlaying,
        currentTime,
        duration,
        volume,
        isMuted,
        isShuffle,
        repeatMode,
        queue,
        history,
        likedSongIds,
        likedAlbumIds,
        purchasedSongIds,
        theme,
        isSnowEnabled,
        setIsSnowEnabled,
        activeDesktopTab,
        activeMobileTab,
        isLyricsOpen,
        isQueueDrawerOpen,
        isThemeModalOpen,
        isSleepTimerModalOpen,
        isMobileFullPlayerOpen,
        isDemoLimitModalOpen,
        isBuyModalOpen,
        isTopUpModalOpen,
        isLoginModalOpen,
        songToBuy,
        selectedLrcSong,
        sleepTimerMinutes,
        sleepTimerRemainingSeconds,
        searchQuery,
        allSearchableSongs,
        viewMode,
        effectiveIsMobile,
        currentUser,
        isAdmin,
        isAuthLoading,
        members,
        userBalance,
        playSong,
        playSongFromPool,
        togglePlay,
        seekTo,
        nextSong,
        prevSong,
        toggleLike,
        toggleLikeAlbum,
        toggleShuffle,
        toggleRepeat,
        setVolume,
        toggleMute,
        setTheme,
        setViewMode,
        setSleepTimer,
        setSleepTimerSeconds,
        addToQueue,
        removeFromQueue,
        clearQueue,
        setSearchQuery,
        setIsLyricsOpen,
        setIsQueueDrawerOpen,
        setIsThemeModalOpen,
        setIsSleepTimerModalOpen,
        setIsMobileFullPlayerOpen,
        setIsDemoLimitModalOpen,
        setIsBuyModalOpen,
        setIsTopUpModalOpen,
        setIsLoginModalOpen,
        isProfileModalOpen,
        setIsProfileModalOpen,
        setSongToBuy,
        setSelectedLrcSong,
        setActiveDesktopTab,
        canGoBack,
        canGoForward,
        navigateBack,
        navigateForward,
        setActiveMobileTab,
        loginWithEmail,
        registerWithEmail,
        logout,
        updateUserProfile,
        isSongPurchased,
        buySong,
        topUpBalance,
        addNewSong,
        editSong,
        batchUpdateSongsPrice,
        batchUpdateSongsFreeListen,
        removeSong,
        syncAllToFirebase,
        seedDefaultSongs,
        updateMemberBalance,
        updateMember,
        removeMember,
        toggleMemberRole,
        addAdminByEmail,
        preferredAudioFormat,
        setPreferredAudioFormat,
        crossfadeDuration,
        setCrossfadeDuration,
        playbackRate,
        setPlaybackRate,
        isAudioSettingsModalOpen,
        setIsAudioSettingsModalOpen,
        playlists,
        selectedPlaylist,
        setSelectedPlaylist,
        createPlaylist,
        deletePlaylist,
        addSongToPlaylist,
        removeSongFromPlaylist,
        playPlaylist,
        isPlaylistModalOpen,
        setIsPlaylistModalOpen,
        songForPlaylistModal,
        openAddToPlaylistModal,
        isShareModalOpen,
        setIsShareModalOpen,
        songToShare,
        openShareModal,
        openedViaPermalinkSong,
        dismissDeepLinkBanner,
        vouchers,
        applyVoucher,
        addVoucher,
        removeVoucher,
        downloadSong,
        songFormatMap,
        setSongAudioFormat,
        isDownloadModalOpen,
        setIsDownloadModalOpen,
        songToDownload,
        openDownloadModal,
        weeklyPlays,
        currentWeekKey,
        blockedSongIds,
        blockSong,
        unblockSong,
        isSongBlocked,
        reportSongIssue,
        siteSettings,
        updateSiteSettings,
        playbackSource,
        setPlaybackSource: handleSetPlaybackSource,

        // Exclusive Albums
        exclusiveAlbums,
        selectedAlbum,
        setSelectedAlbum,
        addExclusiveAlbum,
        updateExclusiveAlbum,
        deleteExclusiveAlbum,
        addSongToAlbum,
        updateSongInAlbum,
        removeSongFromAlbum,
        reorderSongInAlbum,
        moveSongBetweenAlbums,
        seedDefaultAlbums,
        syncExclusiveAlbumsToFirebase,
        batchUpdateSongsDuration,
        playAlbumTrack,
        playCustomPool,

        // Artist Biographies (Tiểu Sử Ca Sĩ)
        artistBios,
        selectedArtistName,
        setSelectedArtistName,
        navigateToArtist,
        upsertArtistBio,
        deleteArtistBio,
        syncArtistsFromCatalog,
        adminArtistJumpTarget,
        openArtistEditInAdmin,
        clearAdminArtistJumpTarget,

        // Artist Follow & New Song Notifications
        followedArtists,
        isFollowingArtist,
        toggleFollowArtist,
        artistNotifications,
        unreadNotificationCount,
        activeNewSongToast,
        dismissNewSongToast,
        markNotificationRead,
        markAllNotificationsRead,
        markArtistNotificationsRead,
        clearArtistNotifications,
        playNotificationSong,

        // Daily Check-In
        dailyCheckInState,
        hasCheckedInToday,
        isDailyCheckInModalOpen,
        setIsDailyCheckInModalOpen,
        isClaimingCheckIn,
        todayCheckInPreview,
        nextStreakIfClaimToday,
        claimDailyCheckIn,

        // Playback Notice
        playbackNotice,
        dismissPlaybackNotice,
      }}
    >
      {children}
    </MusicContext.Provider>
  );
};

export const useMusic = () => {
  const context = useContext(MusicContext);
  if (!context) {
    throw new Error('useMusic must be used within a MusicProvider');
  }
  return context;
};

export const formatSleepTimerFull = (seconds: number | null | undefined): string => {
  if (seconds === null || seconds === undefined || seconds <= 0) return '';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return `${hrs.toString().padStart(2, '0')} giờ ${mins.toString().padStart(2, '0')} phút ${secs.toString().padStart(2, '0')} giây`;
};

export const formatSleepTimerDigital = (seconds: number | null | undefined): string => {
  if (seconds === null || seconds === undefined || seconds <= 0) return '';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
};
