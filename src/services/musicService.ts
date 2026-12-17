import { ref, set, get, child, update, onValue, query as rtdbQuery, orderByChild, equalTo, runTransaction } from 'firebase/database';
import { rtdb, auth, getLazyFirestore } from './firebase';
import { Song, AppUser, Playlist, Voucher, SiteSettings, ExclusiveAlbum, AlbumSong, ArtistBio, DailyCheckInState, DailyCheckInRecord, ArtistNewSongNotification, AudioFormat } from '../types/music';
import { normalizeAudioUrl, normalizeAudioFormat } from '../utils/audioUrlUtils';
import { isSongInScheduledFreeListen, normalizeTimestampMs } from '../utils/freeListenUtils';

// Recursively strips all undefined properties from objects/arrays so Firebase never throws "value argument contains undefined"
export function cleanForFirebase<T = any>(obj: any): T {
  if (obj === undefined) return null as any;
  if (obj === null) return null as any;
  if (typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) {
    return obj
      .filter((x) => x !== undefined)
      .map((x) => cleanForFirebase(x)) as any;
  }
  const cleaned: Record<string, any> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) {
      cleaned[key] = cleanForFirebase(val);
    }
  }
  return cleaned as any;
}

// Compress oversized data:image/... base64 URLs in browser so they stay fast & safely under Firestore's 1MB field limit
export async function compressImageDataUrl(
  dataUrl: string,
  maxDim = 320,
  quality = 0.8
): Promise<string> {
  if (
    typeof document === 'undefined' ||
    !dataUrl ||
    typeof dataUrl !== 'string' ||
    !dataUrl.startsWith('data:image/')
  ) {
    return dataUrl;
  }
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.onload = () => {
        try {
          const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
          const targetW = Math.max(1, Math.round((img.width || maxDim) * scale));
          const targetH = Math.max(1, Math.round((img.height || maxDim) * scale));
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(dataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const compressed = canvas.toDataURL('image/jpeg', quality);
          resolve(compressed && compressed.length < dataUrl.length ? compressed : dataUrl);
        } catch {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    } catch {
      resolve(dataUrl);
    }
  });
}

// Ensures no string property exceeds Firestore's 1,048,487 byte limit
export function sanitizeForFirestore<T = any>(obj: T, maxBytes = 850000): T {
  const getByteLength = (str: string): number => {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(str).length;
    }
    return str.length * 2;
  };

  if (obj === null || obj === undefined) return obj;
  if (typeof obj === 'string') {
    return (getByteLength(obj) > maxBytes ? '' : obj) as unknown as T;
  }
  if (typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) {
    return obj.map((item) => sanitizeForFirestore(item, maxBytes)) as unknown as T;
  }
  const out: Record<string, any> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (typeof val === 'string') {
      out[key] = getByteLength(val) > maxBytes ? '' : val;
    } else if (val !== undefined) {
      out[key] = sanitizeForFirestore(val, maxBytes);
    }
  }
  return out as T;
}

export const LEGACY_GITHUB_LOGO_URL = 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/logoofficial.png';
export const OFFICIAL_LOGO_URL = 'https://res.cloudinary.com/karaokenbpro-ga/image/upload/v1795941777/IMAGE/LOGOOFFICIAL.webp';

export function normalizeLegacyLogoUrl(url?: unknown): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  const legacyLower = LEGACY_GITHUB_LOGO_URL.toLowerCase();
  if (
    lower === legacyLower ||
    lower.startsWith(`${legacyLower}?`) ||
    lower.startsWith(`${legacyLower}#`)
  ) {
    return OFFICIAL_LOGO_URL;
  }
  return trimmed;
}

function isLegacyGithubLogoUrl(url?: unknown): boolean {
  if (typeof url !== 'string') return false;
  const normalized = normalizeLegacyLogoUrl(url);
  return normalized === OFFICIAL_LOGO_URL && url.trim().toLowerCase() !== OFFICIAL_LOGO_URL.toLowerCase();
}

function normalizeSiteSettingsUrls(raw: any): SiteSettings {
  if (!raw || typeof raw !== 'object') return raw;
  return {
    ...raw,
    ...(typeof raw.logoUrl === 'string' && raw.logoUrl ? { logoUrl: normalizeLegacyLogoUrl(raw.logoUrl) } : {}),
    ...(typeof raw.faviconUrl === 'string' && raw.faviconUrl ? { faviconUrl: normalizeLegacyLogoUrl(raw.faviconUrl) } : {}),
  } as SiteSettings;
}

export function normalizeDailyCheckInState(raw: any): DailyCheckInState | null {
  if (!raw || typeof raw !== 'object') return null;

  const rawHistory = Array.isArray(raw.history) ? raw.history : [];
  const historyMap = new Map<string, DailyCheckInRecord>();

  for (const entry of rawHistory) {
    if (!entry || typeof entry !== 'object') continue;
    const dateKey =
      typeof entry.dateKey === 'string' && entry.dateKey
        ? entry.dateKey
        : typeof entry.date === 'string' && entry.date
        ? entry.date
        : '';
    if (!dateKey) continue;

    const holidayName =
      typeof entry.holidayName === 'string' && entry.holidayName.trim()
        ? entry.holidayName.trim()
        : null;
    const holidayBonus = Number(entry.holidayBonus ?? 0) || 0;
    historyMap.set(dateKey, {
      dateKey,
      lunarLabel: typeof entry.lunarLabel === 'string' ? entry.lunarLabel : '',
      holidayName,
      isHoliday: Boolean(entry.isHoliday || holidayName || holidayBonus > 0),
      isMajorHoliday: Boolean(entry.isMajorHoliday),
      streak: Math.max(1, Number(entry.streak ?? entry.streakDay ?? 1) || 1),
      baseAmount: Number(entry.baseAmount ?? 0) || 0,
      streakBonus: Number(entry.streakBonus ?? 0) || 0,
      holidayBonus,
      totalAmount: Number(entry.totalAmount ?? 0) || 0,
      claimedAt: typeof entry.claimedAt === 'string' ? entry.claimedAt : new Date().toISOString(),
    });
  }

  const history = Array.from(historyMap.values()).sort((x, y) =>
    y.dateKey.localeCompare(x.dateKey)
  );

  const dateSet = new Set<string>();
  if (Array.isArray(raw.claimedDates)) {
    for (const d of raw.claimedDates) {
      if (typeof d === 'string' && d.trim()) dateSet.add(d.trim());
    }
  }
  for (const h of history) {
    dateSet.add(h.dateKey);
  }
  const rawLastDate = typeof raw.lastCheckInDate === 'string' ? raw.lastCheckInDate.trim() : '';
  if (rawLastDate) {
    dateSet.add(rawLastDate);
  }

  const claimedDates = Array.from(dateSet).sort().slice(-45);
  const latestClaimed = claimedDates.length > 0 ? claimedDates[claimedDates.length - 1] : '';
  const lastCheckInDate =
    rawLastDate && rawLastDate >= latestClaimed ? rawLastDate : latestClaimed;

  let parsedUpdatedAt = 0;
  if (typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)) {
    parsedUpdatedAt = raw.updatedAt;
  } else if (typeof raw.updatedAt === 'string') {
    const t = Date.parse(raw.updatedAt);
    parsedUpdatedAt = Number.isFinite(t) ? t : Date.now();
  }

  const streakFromHistory = history.find((h) => h.dateKey === lastCheckInDate)?.streak ?? 0;
  const streak = Math.max(Number(raw.streak ?? 0) || 0, streakFromHistory);

  return {
    lastCheckInDate,
    streak,
    totalCheckIns: Math.max(Number(raw.totalCheckIns ?? 0) || 0, history.length, claimedDates.length > 0 ? 1 : 0),
    totalEarned: Math.max(
      Number(raw.totalEarned ?? 0) || 0,
      history.reduce((sum, h) => sum + (h.totalAmount || 0), 0)
    ),
    pendingWalletSyncAmount: Math.max(0, Number(raw.pendingWalletSyncAmount ?? 0) || 0),
    claimedDates,
    history: history.slice(0, 45),
    updatedAt: parsedUpdatedAt,
  };
}

export function mergeDailyCheckInStates(
  a: DailyCheckInState | null,
  b: DailyCheckInState | null,
  memberFallback?: { lastCheckInDate?: string; checkInStreak?: number }
): DailyCheckInState {
  const normA = a ? normalizeDailyCheckInState(a) : null;
  const normB = b ? normalizeDailyCheckInState(b) : null;
  const memberDate =
    typeof memberFallback?.lastCheckInDate === 'string' ? memberFallback.lastCheckInDate.trim() : '';
  const memberStreak = Math.max(0, Number(memberFallback?.checkInStreak ?? 0) || 0);

  const historyMap = new Map<string, DailyCheckInRecord>();
  for (const h of normA?.history || []) historyMap.set(h.dateKey, h);
  for (const h of normB?.history || []) {
    if (!historyMap.has(h.dateKey)) historyMap.set(h.dateKey, h);
  }
  const mergedHistory = Array.from(historyMap.values())
    .sort((x, y) => y.dateKey.localeCompare(x.dateKey))
    .slice(0, 45);

  const dateSet = new Set<string>([
    ...(normA?.claimedDates || []),
    ...(normB?.claimedDates || []),
    ...(normA?.lastCheckInDate ? [normA.lastCheckInDate] : []),
    ...(normB?.lastCheckInDate ? [normB.lastCheckInDate] : []),
    ...(memberDate ? [memberDate] : []),
    ...mergedHistory.map((h) => h.dateKey),
  ]);
  const claimedDates = Array.from(dateSet).filter(Boolean).sort().slice(-45);
  const lastCheckInDate = claimedDates.length > 0 ? claimedDates[claimedDates.length - 1] : '';

  // Choose primary source with newer lastCheckInDate (or newer updatedAt on tie)
  const aDate = normA?.lastCheckInDate || '';
  const bDate = normB?.lastCheckInDate || '';
  const primary =
    aDate !== bDate
      ? aDate > bDate
        ? normA
        : normB
      : (normA?.updatedAt || 0) >= (normB?.updatedAt || 0)
      ? normA
      : normB;

  const historyStreakForLast =
    mergedHistory.find((h) => h.dateKey === lastCheckInDate)?.streak || 0;
  let streak = primary?.streak || 0;
  if (lastCheckInDate && memberDate === lastCheckInDate) {
    streak = Math.max(streak, memberStreak);
  } else if (lastCheckInDate && memberDate > aDate && memberDate > bDate) {
    streak = memberStreak;
  }
  streak = Math.max(streak, historyStreakForLast);

  const totalCheckIns = Math.max(
    normA?.totalCheckIns || 0,
    normB?.totalCheckIns || 0,
    mergedHistory.length,
    claimedDates.length
  );
  const totalEarned = Math.max(
    normA?.totalEarned || 0,
    normB?.totalEarned || 0,
    mergedHistory.reduce((sum, h) => sum + (h.totalAmount || 0), 0)
  );

  return {
    lastCheckInDate,
    streak,
    totalCheckIns,
    totalEarned,
    pendingWalletSyncAmount: primary?.pendingWalletSyncAmount || 0,
    claimedDates,
    history: mergedHistory,
    updatedAt: Math.max(normA?.updatedAt || 0, normB?.updatedAt || 0),
  };
}

export function isSongFree(song?: Pick<Song, 'price' | 'isAlbumTrack'> | null): boolean {
  if (!song || song.isAlbumTrack) return false;
  const price = typeof song.price === 'number' ? song.price : Number(song.price);
  return Number.isFinite(price) ? price <= 0 : false;
}

export function sanitizeSong(raw: any, idFallback: string): Song {
  const safePlayCount =
    typeof raw?.playCount === 'number'
      ? raw.playCount
      : Number(raw?.playCount) || 0;

  const parsedPrice = Number(raw?.price);
  const safePrice =
    typeof raw?.price === 'number' && Number.isFinite(raw.price)
      ? Math.max(0, raw.price)
      : raw?.price !== undefined &&
        raw?.price !== null &&
        String(raw?.price).trim() !== '' &&
        Number.isFinite(parsedPrice)
      ? Math.max(0, parsedPrice)
      : 20000;

  const freeListenStartAt = normalizeTimestampMs(raw?.freeListenStartAt) || null;
  const freeListenEndAt = normalizeTimestampMs(raw?.freeListenEndAt) || null;
  const isScheduledFree = isSongInScheduledFreeListen({
    isAlbumTrack: false,
    freeListenStartAt,
    freeListenEndAt,
  });

  return {
    id: raw?.id || idFallback,
    stt: typeof raw?.stt === 'number' ? raw.stt : undefined,
    title: raw?.title || 'Bài Hát Chưa Đặt Tên',
    artists: raw?.artists || 'XuanKen',
    album: raw?.album || 'XuanKen Official',
    duration: typeof raw?.duration === 'number' && raw.duration > 0 ? raw.duration : 210,
    price: safePrice,
    isFree: safePrice <= 0,
    pricingType: safePrice <= 0 ? 'free' : 'paid',
    freeListenStartAt,
    freeListenEndAt,
    isScheduledFree,
    freeListenMp3_128Url: isScheduledFree ? normalizeAudioUrl(raw?.freeListenMp3_128Url) || '' : '',
    freeListenMp3Url: isScheduledFree ? normalizeAudioUrl(raw?.freeListenMp3Url) || '' : '',
    audioFormat: normalizeAudioFormat(raw?.audioFormat),
    lyrics: Array.isArray(raw?.lyrics) ? raw.lyrics : [],
    lrcRaw: raw?.lrcRaw || '',
    lrcUrl: raw?.lrcUrl || '',
    coverImage: normalizeLegacyLogoUrl(raw?.coverImage),
    coverGradient: raw?.coverGradient || 'from-purple-600 to-indigo-800',
    demoUrl: normalizeAudioUrl(raw?.demoUrl) || '',
    mp3_128Url: normalizeAudioUrl(raw?.mp3_128Url) || '',
    mp3Url: normalizeAudioUrl(raw?.mp3Url || raw?.wavUrl) || '',
    playCount: safePlayCount,
    likesCount: typeof raw?.likesCount === 'number' ? raw.likesCount : (raw?.likesCount ? Number(raw?.likesCount) : 0),
    releaseDate: raw?.releaseDate || '2026',
    composer: raw?.composer || raw?.artists || 'XuanKen',
    genre: raw?.genre || 'Việt Nam, V-Pop',
    provider: raw?.provider || 'XuanKen Official',
    plays: `${safePlayCount.toLocaleString('vi-VN')} lượt nghe`,
  };
}

export function sanitizeAlbum(raw: any, idFallback: string): ExclusiveAlbum {
  let songsList: any[] = [];
  if (Array.isArray(raw?.songs)) {
    songsList = raw.songs.filter(Boolean);
  } else if (raw?.songs && typeof raw.songs === 'object' && raw?.songs !== null) {
    songsList = Object.values(raw.songs).filter(Boolean);
  }

  const albumId = raw?.id || idFallback;
  const albumArtist = raw?.artist || 'XuanKen Official';
  const albumCover =
    normalizeLegacyLogoUrl(raw?.coverImage) ||
    'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=600&auto=format&fit=crop&q=80';

  const fallbackAudioTracks = [
    'BANTINHCADAUTIEN-XUANKEN.mp3',
    'ANHYEUEMSAITHOIDIEM-XUANKEN.mp3',
    'CAUVONGKHUYET-XUANKEN.mp3',
    'CHICONNOINHO-XUANKEN.mp3',
    'COCHUTNGOTNGAONAM-XUANKEN.mp3',
    'DENCUOIVANLAANH-XUANKEN.mp3',
    'DONGIANANHYEUEM-XUANKEN.mp3',
    'GIOTLETINH-XUANKEN.mp3',
    'NGOIBENEM-XUANKEN.mp3',
    'NGUOITANOI-XUANKEN.mp3',
    'TUNGLATHANHXUANCUANHAU-XUANKEN.mp3',
    'XINLOIEMNGUOIANHTUNGTHUONG-XUANKEN.mp3',
    'YEULAPHAIZUI-XUANKEN.mp3',
  ];

  const fixAudioUrl = (url: any, idx: number) => {
    const normalized = normalizeAudioUrl(url);
    if (!normalized || normalized.includes('/demo1.mp3') || normalized.includes('/demo2.mp3') || normalized.includes('/demo3.mp3')) {
      const track = fallbackAudioTracks[idx % fallbackAudioTracks.length];
      return `https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/${track}`;
    }
    return normalized;
  };

  const sanitizedSongs: AlbumSong[] = songsList.map((s: any, idx: number) => {
    const validUrl = fixAudioUrl(s?.mp3Url || s?.mp3_128Url || s?.demoUrl || s?.wavUrl, idx);
    return {
      id: s?.id || `albsong-${albumId}-${idx + 1}`,
      albumId: s?.albumId || albumId,
      stt: typeof s?.stt === 'number' ? s.stt : idx + 1,
      title: s?.title || `Bài hát ${idx + 1}`,
      artists: s?.artists || albumArtist,
      duration: typeof s?.duration === 'number' && s.duration > 0 ? s.duration : 210,
      audioFormat: normalizeAudioFormat(s?.audioFormat),
      coverImage: normalizeLegacyLogoUrl(s?.coverImage) || albumCover,
      mp3_128Url: fixAudioUrl(s?.mp3_128Url || s?.mp3Url, idx),
      mp3Url: fixAudioUrl(s?.mp3Url || s?.wavUrl, idx),
      demoUrl: validUrl,
      lrcRaw: s?.lrcRaw || '',
      lyrics: Array.isArray(s?.lyrics) ? s.lyrics : [],
      playCount: typeof s?.playCount === 'number' ? s.playCount : 0,
      createdAt: s?.createdAt || new Date().toISOString(),
    };
  });

  sanitizedSongs.forEach((s, idx) => {
    s.stt = idx + 1;
  });

  return {
    id: albumId,
    title: raw?.title || 'Album Mới',
    artist: albumArtist,
    coverImage: albumCover,
    description: raw?.description || '',
    releaseYear: raw?.releaseYear || new Date().getFullYear().toString(),
    genre: raw?.genre || 'V-Pop / Ballad',
    songs: sanitizedSongs,
    createdAt: raw?.createdAt || new Date().toISOString(),
  };
}

export const MusicService = {
  // Subscribe to real-time song updates from Firebase RTDB (falls back to Firestore if RTDB empty)
  subscribeToSongs(onUpdate: (songs: Song[]) => void): () => void {
    try {
      let didFallback = false;
      const songsRef = ref(rtdb, 'songs');
      return onValue(
        songsRef,
        (snapshot: any) => {
          if (snapshot.exists()) {
            const data = snapshot.val() || {};
            const songsArray: Song[] = Object.entries(data)
              .filter(([_, val]: [string, any]) => val && (val.title || val.demoUrl || val.mp3_128Url || val.mp3Url || val.wavUrl))
              .map(([key, val]: [string, any]) => sanitizeSong(val, key));
            songsArray.sort((a, b) => (a.stt || 0) - (b.stt || 0));
            onUpdate(songsArray);
          } else if (!didFallback) {
            didFallback = true;
            this.fetchSongs().then(onUpdate).catch(() => {});
          }
        },
        (err: any) => {
          console.warn('Realtime sync warning:', err);
        }
      );
    } catch (e) {
      console.warn('Error attaching RTDB listener:', e);
      return () => {};
    }
  },

  // Subscribe to real-time protected song_masters updates (Admin only)
  subscribeToSongMasters(
    onUpdate: (masters: Record<string, { mp3_128Url?: string; mp3Url?: string }>) => void
  ): () => void {
    try {
      const mastersRef = ref(rtdb, 'song_masters');
      return onValue(
        mastersRef,
        (snapshot: any) => {
          if (snapshot.exists() && snapshot.val()) {
            const val = snapshot.val() || {};
            const result: Record<string, { mp3_128Url?: string; mp3Url?: string }> = {};
            Object.entries(val).forEach(([id, item]: [string, any]) => {
              if (item && (item.mp3_128Url || item.mp3Url || item.wavUrl)) {
                result[id] = {
                  mp3_128Url: normalizeAudioUrl(item.mp3_128Url) || '',
                  mp3Url: normalizeAudioUrl(item.mp3Url || item.wavUrl) || '',
                };
              }
            });
            onUpdate(result);
          }
        },
        (err: any) => {
          console.warn('Song masters sync notice:', err);
        }
      );
    } catch (e) {
      return () => {};
    }
  },

  // Load songs from Firebase Realtime Database or Firestore
  async fetchSongs(): Promise<Song[]> {
    try {
      const dbRef = ref(rtdb);
      const snapshot = await get(child(dbRef, 'songs'));
      if (snapshot.exists()) {
        const data = snapshot.val() || {};
        const songsArray: Song[] = Object.entries(data)
          .filter(([_, val]: [string, any]) => val && (val.title || val.demoUrl || val.mp3_128Url || val.mp3Url || val.wavUrl))
          .map(([key, val]: [string, any]) => sanitizeSong(val, key));
        songsArray.sort((a, b) => (a.stt || 0) - (b.stt || 0));
        return songsArray;
      }
    } catch (err) {
      console.warn('Firebase RTDB read notice:', err);
    }

    // Attempt Firestore fallback
    try {
      const { db, collection, getDocs } = await getLazyFirestore();
      const colRef = collection(db, 'songs');
      const docsSnap = await getDocs(colRef);
      if (!docsSnap.empty) {
        const songsArray: Song[] = [];
        docsSnap.forEach((d: any) => {
          const val = d.data();
          if (val && (val.title || val.demoUrl || val.mp3_128Url || val.mp3Url || val.wavUrl)) {
            songsArray.push(sanitizeSong(val, d.id));
          }
        });
        songsArray.sort((a, b) => (a.stt || 0) - (b.stt || 0));
        return songsArray;
      }
    } catch (err) {
      console.warn('Firestore fallback read notice:', err);
    }

    return [];
  },

  // Helper: strip paid 128kbps & 320kbps URLs from public `songs` collection
  toPublicSongPayload(song: Song): Record<string, any> {
    const clean = cleanForFirebase(song);
    const price = typeof clean.price === 'number' ? clean.price : Number(clean.price) || 0;
    clean.price = Math.max(0, price);
    clean.isFree = clean.price <= 0;
    clean.pricingType = clean.price <= 0 ? 'free' : 'paid';
    clean.audioFormat = normalizeAudioFormat(clean.audioFormat);
    delete clean.wavUrl;
    delete clean.isScheduledFree;

    const endAt = normalizeTimestampMs(clean.freeListenEndAt);
    const startAt = normalizeTimestampMs(clean.freeListenStartAt);
    if (endAt && endAt > Date.now() && (!startAt || endAt >= startAt)) {
      clean.freeListenStartAt = startAt || null;
      clean.freeListenEndAt = endAt;
      clean.freeListenMp3_128Url = normalizeAudioUrl(song.mp3_128Url || song.freeListenMp3_128Url) || '';
      clean.freeListenMp3Url = normalizeAudioUrl(song.mp3Url || song.wavUrl || song.freeListenMp3Url) || '';
    } else {
      delete clean.freeListenStartAt;
      delete clean.freeListenEndAt;
      delete clean.freeListenMp3_128Url;
      delete clean.freeListenMp3Url;
    }

    if (clean.price > 0) {
      clean.mp3_128Url = '';
      clean.mp3Url = '';
    }
    return clean;
  },

  // Helper: extract protected master URLs for `song_masters` node
  toSongMasterPayload(song: Song): Record<string, any> {
    const numPrice = typeof song.price === 'number' ? song.price : Number(song.price) || 0;
    return cleanForFirebase({
      id: song.id,
      price: Math.max(0, numPrice),
      isFree: numPrice <= 0,
      pricingType: numPrice <= 0 ? 'free' : 'paid',
      mp3_128Url: song.mp3_128Url || '',
      mp3Url: song.mp3Url || song.wavUrl || '',
      updatedAt: new Date().toISOString(),
    });
  },

  // Fetch protected 128kbps & 320kbps links only for authorized songs (purchased / free / admin)
  async fetchAuthorizedSongMasters(
    uid?: string,
    purchasedIds: string[] = [],
    isAdmin = false,
    freeSongIds: string[] = []
  ): Promise<Record<string, { mp3_128Url?: string; mp3Url?: string }>> {
    const result: Record<string, { mp3_128Url?: string; mp3Url?: string }> = {};
    if (!uid && freeSongIds.length === 0) return result;

    if (isAdmin && uid) {
      let loadedAll = false;
      try {
        const snap = await get(ref(rtdb, 'song_masters'));
        if (snap.exists() && snap.val()) {
          const val = snap.val();
          Object.entries(val).forEach(([id, item]: [string, any]) => {
            if (item && (item.mp3_128Url || item.mp3Url || item.wavUrl)) {
              result[id] = {
                mp3_128Url: normalizeAudioUrl(item.mp3_128Url) || '',
                mp3Url: normalizeAudioUrl(item.mp3Url || item.wavUrl) || '',
              };
            }
          });
          loadedAll = true;
        }
      } catch (e) {}

      if (!loadedAll) {
        try {
          const { db, collection, getDocs } = await getLazyFirestore();
          const docsSnap = await getDocs(collection(db, 'song_masters'));
          docsSnap.forEach((d: any) => {
            const val = d.data();
            if (val && (val.mp3_128Url || val.mp3Url || val.wavUrl)) {
              result[d.id] = {
                mp3_128Url: normalizeAudioUrl(val.mp3_128Url) || '',
                mp3Url: normalizeAudioUrl(val.mp3Url || val.wavUrl) || '',
              };
            }
          });
        } catch (e) {}
      }
      return result;
    }

    const targetIds = Array.from(new Set([...(purchasedIds || []), ...(freeSongIds || [])])).filter(Boolean);
    if (targetIds.length === 0) return result;

    const missingIds: string[] = [];
    await Promise.all(
      targetIds.map(async (songId) => {
        try {
          const snap = await get(ref(rtdb, `song_masters/${songId}`));
          if (snap.exists() && snap.val()) {
            const val = snap.val();
            result[songId] = {
              mp3_128Url: normalizeAudioUrl(val.mp3_128Url) || '',
              mp3Url: normalizeAudioUrl(val.mp3Url || val.wavUrl) || '',
            };
            return;
          }
        } catch (e) {}
        missingIds.push(songId);
      })
    );

    if (missingIds.length > 0) {
      try {
        const { db, doc, getDoc } = await getLazyFirestore();
        await Promise.all(
          missingIds.map(async (songId) => {
            try {
              const fsSnap = await getDoc(doc(db, 'song_masters', songId));
              if (fsSnap.exists()) {
                const val = fsSnap.data();
                result[songId] = {
                  mp3_128Url: normalizeAudioUrl(val.mp3_128Url) || '',
                  mp3Url: normalizeAudioUrl(val.mp3Url || val.wavUrl) || '',
                };
              }
            } catch (e) {}
          })
        );
      } catch (e) {}
    }

    return result;
  },

  async fetchSongMasterById(songId: string): Promise<{ mp3_128Url?: string; mp3Url?: string } | null> {
    if (!songId) return null;
    try {
      const snap = await get(ref(rtdb, `song_masters/${songId}`));
      if (snap.exists() && snap.val()) {
        const val = snap.val();
        return {
          mp3_128Url: normalizeAudioUrl(val.mp3_128Url) || '',
          mp3Url: normalizeAudioUrl(val.mp3Url || val.wavUrl) || '',
        };
      }
    } catch (e) {}
    try {
      const { db, doc, getDoc } = await getLazyFirestore();
      const fsSnap = await getDoc(doc(db, 'song_masters', songId));
      if (fsSnap.exists()) {
        const val = fsSnap.data();
        return {
          mp3_128Url: normalizeAudioUrl(val.mp3_128Url) || '',
          mp3Url: normalizeAudioUrl(val.mp3Url || val.wavUrl) || '',
        };
      }
    } catch (e) {}
    return null;
  },

  // Save all songs to Firebase (separates 128/320 masters from public catalog)
  async saveSongsToFirebase(songs: Song[]): Promise<{
    success: boolean;
    rtdb: boolean;
    firestore: boolean;
    error?: string;
  }> {
    const cleanSongs = cleanForFirebase(songs) || [];
    let rtdbSuccess = false;
    let firestoreSuccess = false;
    let rtdbError = '';
    let fsError = '';

    // 1. Sync to Firebase Realtime Database (`song_masters` FIRST so `subscribeToSongs` never sees un-hydrated state)
    try {
      // Preserve existing masters in RTDB if a song in memory hasn't hydrated its master links yet
      let existingMasters: Record<string, any> = {};
      try {
        const existingSnap = await get(ref(rtdb, 'song_masters'));
        if (existingSnap.exists() && existingSnap.val()) {
          existingMasters = existingSnap.val() || {};
        }
      } catch {}

      const songsMap: Record<string, any> = {};
      const mastersMap: Record<string, any> = {};
      cleanSongs.forEach((s: Song) => {
        if (s && s.id) {
          songsMap[s.id] = this.toPublicSongPayload(s);
          const payload = this.toSongMasterPayload(s);
          const prevMaster = existingMasters[s.id];
          if (!payload.mp3_128Url && prevMaster?.mp3_128Url) payload.mp3_128Url = prevMaster.mp3_128Url;
          if (!payload.mp3Url && (prevMaster?.mp3Url || prevMaster?.wavUrl)) {
            payload.mp3Url = prevMaster.mp3Url || prevMaster.wavUrl;
          }
          mastersMap[s.id] = payload;
        }
      });
      await set(ref(rtdb, 'song_masters'), mastersMap);
      await set(ref(rtdb, 'songs'), songsMap);
      rtdbSuccess = true;
    } catch (err: any) {
      rtdbError = err?.message || String(err);
      console.error('Firebase RTDB saveSongs error:', err);
    }

    // 2. Also sync to Cloud Firestore (public `songs` + protected `song_masters`)
    try {
      const { db, doc, setDoc } = await getLazyFirestore();
      for (const song of cleanSongs) {
        if (song && song.id) {
          await setDoc(doc(db, 'song_masters', song.id), sanitizeForFirestore(this.toSongMasterPayload(song)), { merge: true });
          await setDoc(doc(db, 'songs', song.id), sanitizeForFirestore(this.toPublicSongPayload(song)), { merge: true });
        }
      }
      firestoreSuccess = true;
    } catch (err: any) {
      fsError = err?.message || String(err);
      console.error('Firebase Firestore saveSongs error:', err);
    }

    // Primary database for live playback/UI is RTDB; if RTDB fails, report failure instead of masking it
    const overallSuccess = rtdbSuccess;
    return {
      success: overallSuccess,
      rtdb: rtdbSuccess,
      firestore: firestoreSuccess,
      error: overallSuccess ? undefined : (rtdbError || fsError || 'PERMISSION_DENIED'),
    };
  },

  // Add or update single song (atomic per songId — never overwrites other songs' links)
  async upsertSong(song: Song): Promise<{ success: boolean; rtdb: boolean; firestore: boolean; error?: string }> {
    const publicPayload = this.toPublicSongPayload(song);
    const masterPayload = this.toSongMasterPayload(song);
    let rtdbSuccess = false;
    let firestoreSuccess = false;
    let rtdbError = '';
    let fsError = '';

    try {
      // Write protected master FIRST so subscribeToSongs on `songs/${song.id}` never clears links
      await set(ref(rtdb, `song_masters/${song.id}`), masterPayload);
      await set(ref(rtdb, `songs/${song.id}`), publicPayload);
      rtdbSuccess = true;
    } catch (err: any) {
      rtdbError = err?.message || String(err);
      console.error('Firebase RTDB upsert error:', err);
    }

    try {
      const { db, doc, setDoc } = await getLazyFirestore();
      await setDoc(doc(db, 'song_masters', song.id), sanitizeForFirestore(masterPayload), { merge: true });
      await setDoc(doc(db, 'songs', song.id), sanitizeForFirestore(publicPayload), { merge: true });
      firestoreSuccess = true;
    } catch (err: any) {
      fsError = err?.message || String(err);
      console.error('Firestore upsert error:', err);
    }

    const overallSuccess = rtdbSuccess;
    return {
      success: overallSuccess,
      rtdb: rtdbSuccess,
      firestore: firestoreSuccess,
      error: overallSuccess ? undefined : (rtdbError || fsError || 'PERMISSION_DENIED'),
    };
  },

  // Increment playCount for a song in Firebase and sync live
  async incrementPlayCount(songId: string, newCount: number): Promise<boolean> {
    try {
      const songRef = ref(rtdb, `songs/${songId}`);
      await update(songRef, { playCount: newCount });
    } catch (err) {
      console.warn('Firebase RTDB playCount update warning:', err);
    }

    try {
      const { db, doc, setDoc } = await getLazyFirestore();
      await setDoc(doc(db, 'songs', songId), { playCount: newCount }, { merge: true });
    } catch (err) {
      console.warn('Firestore playCount update warning:', err);
    }

    return true;
  },

  // Atomically update likesCount (+1 or -1) for a song in Firebase RTDB & Firestore
  async updateSongLikesCount(
    songId: string,
    delta: 1 | -1,
    isAlbumTrack = false,
    fallbackCount?: number
  ): Promise<number | null> {
    if (!songId || isAlbumTrack) return fallbackCount ?? null;

    let committedCount: number | null = fallbackCount ?? null;

    try {
      const likesRef = ref(rtdb, `songs/${songId}/likesCount`);
      const txResult = await runTransaction(likesRef, (currentVal) => {
        const current = typeof currentVal === 'number' && !isNaN(currentVal) ? currentVal : 0;
        if (delta > 0) return current + 1;
        return Math.max(0, current - 1);
      });
      if (txResult.committed) {
        const val = txResult.snapshot.val();
        if (typeof val === 'number' && !isNaN(val)) {
          committedCount = val;
        }
      }
    } catch (err) {
      console.warn('Firebase RTDB likesCount update warning:', err);
    }

    try {
      const { db, doc, runTransaction: runFirestoreTransaction } = await getLazyFirestore();
      const songDocRef = doc(db, 'songs', songId);
      await runFirestoreTransaction(db, async (tx) => {
        const snap = await tx.get(songDocRef);
        if (!snap.exists()) return;
        const data = snap.data() as Record<string, any>;
        const current = typeof data?.likesCount === 'number' && !isNaN(data.likesCount) ? data.likesCount : 0;
        const nextVal = delta > 0 ? current + 1 : Math.max(0, current - 1);
        tx.update(songDocRef, { likesCount: nextVal });
      });
    } catch (err) {
      console.warn('Firestore likesCount update warning:', err);
    }

    return committedCount;
  },

  // Update only coverImage for multiple songs safely (never overwrites protected song_masters)
  async updateSongsCoverImage(
    songIds: string[],
    coverImage: string
  ): Promise<{ success: boolean; rtdb: boolean; firestore: boolean; error?: string }> {
    const uniqueIds = Array.from(new Set((songIds || []).filter((id) => typeof id === 'string' && id.trim())));
    let resolvedCover = normalizeLegacyLogoUrl(coverImage) || (coverImage || '').trim();
    if (uniqueIds.length === 0 || !resolvedCover) {
      return { success: true, rtdb: true, firestore: true };
    }

    if (resolvedCover.startsWith('data:image/') && resolvedCover.length > 150000) {
      resolvedCover = await compressImageDataUrl(resolvedCover, 512, 0.85);
    }

    let rtdbSuccess = false;
    let firestoreSuccess = false;
    let rtdbError = '';
    let fsError = '';

    try {
      const rtdbPatch: Record<string, any> = {};
      uniqueIds.forEach((id) => {
        rtdbPatch[`songs/${id}/coverImage`] = resolvedCover;
      });
      await update(ref(rtdb), rtdbPatch);
      rtdbSuccess = true;
    } catch (err: any) {
      rtdbError = err?.message || String(err);
      console.warn('Firebase RTDB bulk coverImage update warning:', err);
    }

    try {
      const { db, doc, setDoc } = await getLazyFirestore();
      const safeCoverPayload = sanitizeForFirestore({ coverImage: resolvedCover });
      const results = await Promise.allSettled(
        uniqueIds.map((id) => setDoc(doc(db, 'songs', id), safeCoverPayload, { merge: true }))
      );
      firestoreSuccess = results.some((r) => r.status === 'fulfilled');
    } catch (err: any) {
      fsError = err?.message || String(err);
      console.warn('Firestore bulk coverImage update warning:', err);
    }

    const overallSuccess = rtdbSuccess || firestoreSuccess;
    return {
      success: overallSuccess,
      rtdb: rtdbSuccess,
      firestore: firestoreSuccess,
      error: overallSuccess ? undefined : (rtdbError || fsError || 'PERMISSION_DENIED'),
    };
  },

  // Batch update only duration for multiple songs safely (never overwrites protected song_masters)
  async updateSongsDurationBatch(
    updates: Array<{ id: string; duration: number }>
  ): Promise<{ success: boolean; rtdb: boolean; firestore: boolean; error?: string }> {
    const validUpdates = (updates || [])
      .filter((u) => typeof u?.id === 'string' && u.id.trim() && typeof u?.duration === 'number' && isFinite(u.duration) && u.duration > 0)
      .map((u) => ({ id: u.id.trim(), duration: Math.round(u.duration) }));

    if (validUpdates.length === 0) {
      return { success: true, rtdb: true, firestore: true };
    }

    let rtdbSuccess = false;
    let firestoreSuccess = false;
    let rtdbError = '';
    let fsError = '';

    try {
      const rtdbPatch: Record<string, any> = {};
      validUpdates.forEach(({ id, duration }) => {
        rtdbPatch[`songs/${id}/duration`] = duration;
      });
      await update(ref(rtdb), rtdbPatch);
      rtdbSuccess = true;
    } catch (err: any) {
      rtdbError = err?.message || String(err);
      console.warn('Firebase RTDB bulk duration update warning:', err);
    }

    try {
      const { db, doc, setDoc } = await getLazyFirestore();
      for (let i = 0; i < validUpdates.length; i += 25) {
        const chunk = validUpdates.slice(i, i + 25);
        const results = await Promise.allSettled(
          chunk.map(({ id, duration }) =>
            setDoc(doc(db, 'songs', id), sanitizeForFirestore({ duration }), { merge: true })
          )
        );
        if (results.some((r) => r.status === 'fulfilled')) {
          firestoreSuccess = true;
        }
      }
    } catch (err: any) {
      fsError = err?.message || String(err);
      console.warn('Firestore bulk duration update warning:', err);
    }

    const overallSuccess = rtdbSuccess || firestoreSuccess;
    return {
      success: overallSuccess,
      rtdb: rtdbSuccess,
      firestore: firestoreSuccess,
      error: overallSuccess ? undefined : (rtdbError || fsError || 'PERMISSION_DENIED'),
    };
  },

  // Batch update only price / isFree / pricingType for multiple songs safely (never overwrites protected song_masters)
  async updateSongsPriceBatch(
    updates: Array<{ id: string; price: number }>
  ): Promise<{ success: boolean; rtdb: boolean; firestore: boolean; error?: string }> {
    const validUpdates = (updates || [])
      .filter((u) => typeof u?.id === 'string' && u.id.trim() && typeof u?.price === 'number' && isFinite(u.price) && u.price >= 0)
      .map((u) => {
        const cleanPrice = Math.max(0, Math.round(u.price));
        return {
          id: u.id.trim(),
          price: cleanPrice,
          isFree: cleanPrice <= 0,
          pricingType: (cleanPrice <= 0 ? 'free' : 'paid') as 'free' | 'paid',
        };
      });

    if (validUpdates.length === 0) {
      return { success: true, rtdb: true, firestore: true };
    }

    let rtdbSuccess = false;
    let firestoreSuccess = false;
    let rtdbError = '';
    let fsError = '';

    try {
      const rtdbPatch: Record<string, any> = {};
      validUpdates.forEach(({ id, price, isFree, pricingType }) => {
        rtdbPatch[`songs/${id}/price`] = price;
        rtdbPatch[`songs/${id}/isFree`] = isFree;
        rtdbPatch[`songs/${id}/pricingType`] = pricingType;
      });
      await update(ref(rtdb), rtdbPatch);
      rtdbSuccess = true;
    } catch (err: any) {
      rtdbError = err?.message || String(err);
      console.warn('Firebase RTDB bulk price update warning:', err);
    }

    try {
      const { db, doc, setDoc } = await getLazyFirestore();
      for (let i = 0; i < validUpdates.length; i += 25) {
        const chunk = validUpdates.slice(i, i + 25);
        const results = await Promise.allSettled(
          chunk.map(({ id, price, isFree, pricingType }) =>
            setDoc(
              doc(db, 'songs', id),
              sanitizeForFirestore({ price, isFree, pricingType }),
              { merge: true }
            )
          )
        );
        if (results.some((r) => r.status === 'fulfilled')) {
          firestoreSuccess = true;
        }
      }
    } catch (err: any) {
      fsError = err?.message || String(err);
      console.warn('Firestore bulk price update warning:', err);
    }

    const overallSuccess = rtdbSuccess || firestoreSuccess;
    return {
      success: overallSuccess,
      rtdb: rtdbSuccess,
      firestore: firestoreSuccess,
      error: overallSuccess ? undefined : (rtdbError || fsError || 'PERMISSION_DENIED'),
    };
  },

  // Batch update scheduled free-listen window (`freeListenStartAt`, `freeListenEndAt`) + temporary guest stream links
  async updateSongsFreeListenBatch(
    updates: Array<{
      id: string;
      freeListenStartAt: number | null;
      freeListenEndAt: number | null;
      mp3_128Url?: string;
      mp3Url?: string;
    }>
  ): Promise<{ success: boolean; rtdb: boolean; firestore: boolean; error?: string }> {
    const validUpdates = (updates || []).filter((u) => typeof u?.id === 'string' && u.id.trim());
    if (validUpdates.length === 0) {
      return { success: true, rtdb: true, firestore: true };
    }

    // Ensure master URLs are hydrated for any song being scheduled so unauthenticated guests can listen
    const hydratedUpdates = await Promise.all(
      validUpdates.map(async (item) => {
        const id = item.id.trim();
        const startAt = normalizeTimestampMs(item.freeListenStartAt) || null;
        const endAt = normalizeTimestampMs(item.freeListenEndAt) || null;
        if (!endAt) {
          return {
            id,
            freeListenStartAt: null,
            freeListenEndAt: null,
            freeListenMp3_128Url: null as string | null,
            freeListenMp3Url: null as string | null,
          };
        }
        let u128 = normalizeAudioUrl(item.mp3_128Url);
        let u320 = normalizeAudioUrl(item.mp3Url);
        if (!u128 || !u320) {
          const master = await this.fetchSongMasterById(id);
          if (master) {
            if (!u128) u128 = normalizeAudioUrl(master.mp3_128Url);
            if (!u320) u320 = normalizeAudioUrl(master.mp3Url);
          }
        }
        return {
          id,
          freeListenStartAt: startAt,
          freeListenEndAt: endAt,
          freeListenMp3_128Url: u128 || '',
          freeListenMp3Url: u320 || '',
        };
      })
    );

    let rtdbSuccess = false;
    let firestoreSuccess = false;
    let rtdbError = '';
    let fsError = '';

    try {
      const rtdbPatch: Record<string, any> = {};
      hydratedUpdates.forEach(
        ({ id, freeListenStartAt, freeListenEndAt, freeListenMp3_128Url, freeListenMp3Url }) => {
          rtdbPatch[`songs/${id}/freeListenStartAt`] = freeListenStartAt;
          rtdbPatch[`songs/${id}/freeListenEndAt`] = freeListenEndAt;
          rtdbPatch[`songs/${id}/freeListenMp3_128Url`] = freeListenMp3_128Url;
          rtdbPatch[`songs/${id}/freeListenMp3Url`] = freeListenMp3Url;
        }
      );
      await update(ref(rtdb), rtdbPatch);
      rtdbSuccess = true;
    } catch (err: any) {
      rtdbError = err?.message || String(err);
      console.warn('Firebase RTDB bulk free-listen update warning:', err);
    }

    try {
      const { db, doc, setDoc, deleteField } = await getLazyFirestore();
      for (let i = 0; i < hydratedUpdates.length; i += 25) {
        const chunk = hydratedUpdates.slice(i, i + 25);
        const results = await Promise.allSettled(
          chunk.map(({ id, freeListenStartAt, freeListenEndAt, freeListenMp3_128Url, freeListenMp3Url }) => {
            if (!freeListenEndAt) {
              return setDoc(
                doc(db, 'songs', id),
                {
                  freeListenStartAt: deleteField(),
                  freeListenEndAt: deleteField(),
                  freeListenMp3_128Url: deleteField(),
                  freeListenMp3Url: deleteField(),
                },
                { merge: true }
              );
            }
            return setDoc(
              doc(db, 'songs', id),
              sanitizeForFirestore({
                freeListenStartAt,
                freeListenEndAt,
                freeListenMp3_128Url: freeListenMp3_128Url || '',
                freeListenMp3Url: freeListenMp3Url || '',
              }),
              { merge: true }
            );
          })
        );
        if (results.some((r) => r.status === 'fulfilled')) {
          firestoreSuccess = true;
        }
      }
    } catch (err: any) {
      fsError = err?.message || String(err);
      console.warn('Firestore bulk free-listen update warning:', err);
    }

    const overallSuccess = rtdbSuccess || firestoreSuccess;
    return {
      success: overallSuccess,
      rtdb: rtdbSuccess,
      firestore: firestoreSuccess,
      error: overallSuccess ? undefined : (rtdbError || fsError || 'PERMISSION_DENIED'),
    };
  },

  // Delete song from RTDB and Firestore
  async deleteSong(songId: string): Promise<boolean> {
    try {
      await set(ref(rtdb, `songs/${songId}`), null);
      await set(ref(rtdb, `song_masters/${songId}`), null);
    } catch (err) {
      console.warn('Firebase delete warning:', err);
    }

    try {
      const { db, doc, setDoc, deleteDoc } = await getLazyFirestore();
      const docRef = doc(db, 'songs', songId);
      await setDoc(docRef, { deleted: true }, { merge: true });
      await deleteDoc(doc(db, 'song_masters', songId));
    } catch (e) {}

    return true;
  },

  // Members Management (Firebase Only)
  async fetchMembers(): Promise<AppUser[]> {
    try {
      const dbRef = ref(rtdb);
      const snapshot = await get(child(dbRef, 'members'));
      if (snapshot.exists()) {
        const data = snapshot.val();
        const membersArray: AppUser[] = Object.values(data);
        if (membersArray.length > 0) {
          return membersArray;
        }
      }
    } catch (err: any) {
      const isPermDenied = err?.message?.toLowerCase().includes('permission_denied') || err?.message?.toLowerCase().includes('permission denied');
      if (!isPermDenied) {
        console.warn('Firebase members fetch notice:', err);
      }
    }

    // Attempt Firestore fallback for members
    try {
      const { db, collection, getDocs } = await getLazyFirestore();
      const colRef = collection(db, 'members');
      const docsSnap = await getDocs(colRef);
      if (!docsSnap.empty) {
        const membersArray: AppUser[] = [];
        docsSnap.forEach((d: any) => {
          const val = d.data();
          if (val && val.email) {
            membersArray.push({
              uid: val.uid || d.id,
              email: val.email,
              displayName: val.displayName || val.email.split('@')[0],
              avatarUrl: val.avatarUrl || '',
              balance: typeof val.balance === 'number' ? val.balance : 500000,
              purchasedSongIds: Array.isArray(val.purchasedSongIds) ? val.purchasedSongIds : [],
              likedSongIds: Array.isArray(val.likedSongIds) ? val.likedSongIds : [],
              likedAlbumIds: Array.isArray(val.likedAlbumIds) ? val.likedAlbumIds : [],
              blockedSongIds: Array.isArray(val.blockedSongIds) ? val.blockedSongIds : [],
              usedVoucherCodes: Array.isArray(val.usedVoucherCodes) ? val.usedVoucherCodes : undefined,
              theme: val.theme,
              crossfadeDuration: typeof val.crossfadeDuration === 'number' ? val.crossfadeDuration : undefined,
              preferredAudioFormat: val.preferredAudioFormat ? normalizeAudioFormat(val.preferredAudioFormat) : undefined,
              role: val.role || 'user',
              createdAt: val.createdAt || new Date().toLocaleDateString('vi-VN'),
            });
          }
        });
        if (membersArray.length > 0) {
          return membersArray;
        }
      }
    } catch (err: any) {
      const isPermDenied = err?.message?.toLowerCase().includes('permission') || err?.code === 'permission-denied';
      if (!isPermDenied) {
        console.warn('Firestore fallback fetchMembers notice:', err);
      }
    }

    // Default member if authenticated
    if (auth.currentUser) {
      const isPrimaryAdmin = auth.currentUser.email?.toLowerCase().trim() === 'admin@xuanken.vn' ||
                             auth.currentUser.email?.toLowerCase().trim() === 'phamthikimthanh.qy@gmail.com';
      const fallbackMember: AppUser = {
        uid: auth.currentUser.uid,
        email: auth.currentUser.email || (isPrimaryAdmin ? 'admin@xuanken.vn' : 'user@xuanken.vn'),
        displayName: auth.currentUser.displayName || (isPrimaryAdmin ? 'Admin XuanKen' : 'Thành Viên'),
        balance: 500000,
        purchasedSongIds: [],
        likedSongIds: [],
        likedAlbumIds: [],
        blockedSongIds: [],
        role: isPrimaryAdmin ? 'admin' : 'user',
        createdAt: new Date().toLocaleDateString('vi-VN'),
      };
      return [fallbackMember];
    }

    return [];
  },

  async fetchMemberByUid(uid: string): Promise<AppUser | null> {
    if (!uid) return null;
    let rtdbMember: AppUser | null = null;
    try {
      const rtdbSnap = await get(ref(rtdb, `members/${uid}`));
      if (rtdbSnap.exists()) {
        rtdbMember = rtdbSnap.val() as AppUser;
      }
    } catch {}

    // Avoid loading Firestore chunk when primary RTDB profile exists
    if (rtdbMember) {
      return {
        ...rtdbMember,
        uid: rtdbMember.uid || uid,
        purchasedSongIds: Array.isArray(rtdbMember.purchasedSongIds) ? rtdbMember.purchasedSongIds : [],
        likedSongIds: Array.isArray(rtdbMember.likedSongIds) ? rtdbMember.likedSongIds : [],
        likedAlbumIds: Array.isArray(rtdbMember.likedAlbumIds) ? rtdbMember.likedAlbumIds : [],
      };
    }

    let fsMember: AppUser | null = null;
    try {
      const { db, doc, getDoc } = await getLazyFirestore();
      const fsSnap = await getDoc(doc(db, 'members', uid));
      if (fsSnap.exists()) {
        fsMember = fsSnap.data() as AppUser;
      }
    } catch {}

    if (!fsMember) return null;

    return {
      ...fsMember,
      uid: fsMember.uid || uid,
      purchasedSongIds: Array.isArray(fsMember.purchasedSongIds) ? fsMember.purchasedSongIds : [],
      likedSongIds: Array.isArray(fsMember.likedSongIds) ? fsMember.likedSongIds : [],
      likedAlbumIds: Array.isArray(fsMember.likedAlbumIds) ? fsMember.likedAlbumIds : [],
    };
  },

  async fetchLikedSongs(uid: string): Promise<{ ids: string[]; updatedAt: number } | null> {
    if (!uid) return null;
    const allIds = new Set<string>();
    let latestUpdatedAt = 0;
    let hasRemoteData = false;

    const [usersSnapRes, membersSnapRes] = await Promise.allSettled([
      get(ref(rtdb, `users/${uid}/liked_songs`)),
      get(ref(rtdb, `members/${uid}/likedSongIds`)),
    ]);

    if (usersSnapRes.status === 'fulfilled' && usersSnapRes.value.exists()) {
      const val = usersSnapRes.value.val();
      if (val && Array.isArray(val.likedSongIds)) {
        hasRemoteData = true;
        val.likedSongIds.forEach((id: any) => typeof id === 'string' && allIds.add(id));
        if (typeof val.updatedAt === 'number' && val.updatedAt > latestUpdatedAt) {
          latestUpdatedAt = val.updatedAt;
        }
      }
    }

    if (membersSnapRes.status === 'fulfilled' && membersSnapRes.value.exists()) {
      const val = membersSnapRes.value.val();
      if (Array.isArray(val)) {
        hasRemoteData = true;
        val.forEach((id: any) => typeof id === 'string' && allIds.add(id));
      }
    }

    if (!hasRemoteData) return null;
    return { ids: Array.from(allIds), updatedAt: latestUpdatedAt };
  },

  async fetchLikedAlbums(uid: string): Promise<string[]> {
    if (!uid) return [];
    const allIds = new Set<string>();
    const [usersRes, membersRes] = await Promise.allSettled([
      get(ref(rtdb, `users/${uid}/liked_albums`)),
      get(ref(rtdb, `members/${uid}/likedAlbumIds`)),
    ]);
    if (usersRes.status === 'fulfilled' && usersRes.value.exists()) {
      const val = usersRes.value.val();
      if (val && Array.isArray(val.likedAlbumIds)) {
        val.likedAlbumIds.forEach((id: any) => typeof id === 'string' && allIds.add(id));
      }
    }
    if (membersRes.status === 'fulfilled' && membersRes.value.exists() && Array.isArray(membersRes.value.val())) {
      membersRes.value.val().forEach((id: any) => typeof id === 'string' && allIds.add(id));
    }
    return Array.from(allIds);
  },

  async fetchFollowedArtists(uid: string): Promise<string[]> {
    if (!uid) return [];
    const allKeys = new Set<string>();
    const [usersRes, membersRes] = await Promise.allSettled([
      get(ref(rtdb, `users/${uid}/followed_artists`)),
      get(ref(rtdb, `members/${uid}/followedArtists`)),
    ]);
    if (usersRes.status === 'fulfilled' && usersRes.value.exists()) {
      const val = usersRes.value.val();
      const list = Array.isArray(val) ? val : Array.isArray(val?.followedArtists) ? val.followedArtists : [];
      list.forEach((k: any) => typeof k === 'string' && k.trim() && allKeys.add(k.trim().toLowerCase()));
    }
    if (membersRes.status === 'fulfilled' && membersRes.value.exists() && Array.isArray(membersRes.value.val())) {
      membersRes.value.val().forEach((k: any) => typeof k === 'string' && k.trim() && allKeys.add(k.trim().toLowerCase()));
    }
    return Array.from(allKeys);
  },

  async saveFollowedArtists(uid: string, followedArtists: string[]): Promise<void> {
    if (!uid) return;
    const cleanList = Array.from(
      new Set((followedArtists || []).map((k) => (k || '').trim().toLowerCase()).filter(Boolean))
    );
    try {
      await set(ref(rtdb, `users/${uid}/followed_artists`), {
        followedArtists: cleanList,
        updatedAt: Date.now(),
      });
    } catch {}
    try {
      await update(ref(rtdb, `members/${uid}`), { followedArtists: cleanList });
    } catch {}
    try {
      const { db, doc, setDoc } = await getLazyFirestore();
      await setDoc(doc(db, 'members', uid), { followedArtists: cleanList }, { merge: true });
    } catch {}
  },

  async fetchArtistNotifications(uid: string): Promise<{
    notifications: ArtistNewSongNotification[];
    seenSongIdsByArtist: Record<string, string[]>;
  } | null> {
    if (!uid) return null;
    try {
      const snap = await get(ref(rtdb, `users/${uid}/artist_notifications`));
      if (snap.exists() && snap.val()) {
        const val = snap.val();
        const notifications = Array.isArray(val.notifications) ? val.notifications.filter(Boolean) : [];
        const seenSongIdsByArtist =
          val.seenSongIdsByArtist && typeof val.seenSongIdsByArtist === 'object'
            ? val.seenSongIdsByArtist
            : {};
        return { notifications, seenSongIdsByArtist };
      }
    } catch {}
    return null;
  },

  async saveArtistNotifications(
    uid: string,
    notifications: ArtistNewSongNotification[],
    seenSongIdsByArtist: Record<string, string[]>
  ): Promise<void> {
    if (!uid) return;
    const payload = cleanForFirebase({
      notifications: (notifications || []).slice(0, 50),
      seenSongIdsByArtist: seenSongIdsByArtist || {},
      updatedAt: Date.now(),
    });
    try {
      await set(ref(rtdb, `users/${uid}/artist_notifications`), payload);
    } catch {}
  },

  async fetchDailyCheckIn(uid: string): Promise<DailyCheckInState | null> {
    if (!uid) return null;
    let rtdbRaw: any = null;
    try {
      const rtdbSnap = await get(ref(rtdb, `users/${uid}/daily_checkin`));
      if (rtdbSnap.exists()) {
        rtdbRaw = rtdbSnap.val();
      }
    } catch {}

    const rtdbNorm = normalizeDailyCheckInState(rtdbRaw);
    if (rtdbNorm) {
      return mergeDailyCheckInStates(rtdbNorm, null);
    }

    let fsRaw: any = null;
    try {
      const { db, doc, getDoc } = await getLazyFirestore();
      const fsSnap = await getDoc(doc(db, 'users', uid));
      if (fsSnap.exists()) {
        fsRaw = fsSnap.data()?.dailyCheckIn || null;
      }
    } catch {}

    const fsNorm = normalizeDailyCheckInState(fsRaw);
    if (!fsNorm) return null;
    return mergeDailyCheckInStates(null, fsNorm);
  },

  subscribeToDailyCheckIn(uid: string, onUpdate: (state: DailyCheckInState) => void): () => void {
    if (!uid) return () => {};
    try {
      const checkInRef = ref(rtdb, `users/${uid}/daily_checkin`);
      return onValue(
        checkInRef,
        (snapshot: any) => {
          if (snapshot.exists()) {
            const normalized = normalizeDailyCheckInState(snapshot.val());
            if (normalized) {
              onUpdate(normalized);
            }
          }
        },
        (err: any) => {
          const isPermDenied =
            err?.message?.toLowerCase().includes('permission') || err?.code === 'PERMISSION_DENIED';
          if (!isPermDenied) {
            console.warn('subscribeToDailyCheckIn notice:', err);
          }
        }
      );
    } catch {
      return () => {};
    }
  },

  async saveDailyCheckIn(
    uid: string,
    state: DailyCheckInState
  ): Promise<{ success: boolean; rtdbOk: boolean; firestoreOk: boolean; error?: string }> {
    if (!uid) return { success: false, rtdbOk: false, firestoreOk: false, error: 'Chưa đăng nhập' };
    const payload = cleanForFirebase({
      ...state,
      updatedAt: Date.now(),
    });

    const [rtdbRes, fsRes] = await Promise.allSettled([
      set(ref(rtdb, `users/${uid}/daily_checkin`), payload),
      (async () => {
        const { db, doc, setDoc } = await getLazyFirestore();
        return setDoc(
          doc(db, 'users', uid),
          { dailyCheckIn: payload, updatedAt: Date.now() },
          { merge: true }
        );
      })(),
    ]);

    const rtdbOk = rtdbRes.status === 'fulfilled';
    const firestoreOk = fsRes.status === 'fulfilled';

    if (!rtdbOk && !firestoreOk) {
      const rtdbErr =
        rtdbRes.status === 'rejected' ? (rtdbRes.reason as any)?.message || String(rtdbRes.reason) : '';
      const fsErr =
        fsRes.status === 'rejected' ? (fsRes.reason as any)?.message || String(fsRes.reason) : '';
      console.error('saveDailyCheckIn failed on Firebase:', { rtdbErr, fsErr });
      return {
        success: false,
        rtdbOk: false,
        firestoreOk: false,
        error: rtdbErr || fsErr || 'Lỗi ghi dữ liệu lên Firebase',
      };
    }

    return { success: true, rtdbOk, firestoreOk };
  },

  async tryUpdateMemberCheckInWallet(
    uid: string,
    payload: { balance: number; lastCheckInDate: string; checkInStreak: number }
  ): Promise<boolean> {
    if (!uid) return false;
    let rtdbOk = false;
    try {
      await update(ref(rtdb, `members/${uid}`), cleanForFirebase(payload));
      rtdbOk = true;
    } catch {
      rtdbOk = false;
      // Fallback: even if live RTDB rules still block balance increase for non-admins,
      // persist lastCheckInDate & checkInStreak directly onto members/${uid}
      try {
        await update(
          ref(rtdb, `members/${uid}`),
          cleanForFirebase({
            lastCheckInDate: payload.lastCheckInDate,
            checkInStreak: payload.checkInStreak,
          })
        );
      } catch {}
    }
    try {
      const { db, doc, setDoc } = await getLazyFirestore();
      try {
        await setDoc(doc(db, 'members', uid), cleanForFirebase(payload), { merge: true });
      } catch {
        await setDoc(
          doc(db, 'members', uid),
          cleanForFirebase({
            lastCheckInDate: payload.lastCheckInDate,
            checkInStreak: payload.checkInStreak,
          }),
          { merge: true }
        );
      }
    } catch {}
    return rtdbOk;
  },

  subscribeToUserProfile(uid: string, onUpdate: (member: Partial<AppUser>) => void): () => void {
    if (!uid) return () => {};
    try {
      const mRef = ref(rtdb, `members/${uid}`);
      return onValue(
        mRef,
        (snapshot: any) => {
          if (snapshot.exists()) {
            onUpdate(snapshot.val() || {});
          }
        },
        () => {}
      );
    } catch (e) {
      return () => {};
    }
  },

  async saveMembers(members: AppUser[]): Promise<{ success: boolean; error?: string }> {
    const cleanMembers = cleanForFirebase(members) || [];
    let success = false;
    let lastError = '';

    // Update each member individually in RTDB using update() so fields like likedSongIds/theme are never wiped
    for (const m of cleanMembers) {
      if (m && m.uid) {
        try {
          await update(ref(rtdb, `members/${m.uid}`), m);
          success = true;
        } catch (e) {
          try {
            await set(ref(rtdb, `members/${m.uid}`), m);
            success = true;
          } catch (e2) {}
        }
      }
    }

    // Also attempt bulk save to members node only if all members already contain full data
    try {
      const membersRef = ref(rtdb, 'members');
      const map: Record<string, AppUser> = {};
      cleanMembers.forEach((m: AppUser) => {
        if (m && m.uid) {
          map[m.uid] = m;
        }
      });
      await update(membersRef, map);
      success = true;
    } catch (err: any) {
      lastError = err?.message || String(err);
    }

    // Save to Cloud Firestore
    try {
      const { db, doc, setDoc, deleteDoc } = await getLazyFirestore();
      for (const m of cleanMembers) {
        if (m && m.uid) {
          const fsMember = sanitizeForFirestore(m);
          await setDoc(doc(db, 'members', m.uid), fsMember, { merge: true });
          const isUserAdmin = m.role === 'admin' ||
            (m.email && (m.email.toLowerCase().trim() === 'admin@xuanken.vn' || m.email.toLowerCase().trim() === 'phamthikimthanh.qy@gmail.com'));
          if (isUserAdmin) {
            try {
              await set(ref(rtdb, `admins/${m.uid}`), { email: m.email, role: 'admin', setAt: new Date().toISOString() });
              await setDoc(doc(db, 'admins', m.uid), { email: m.email, role: 'admin', setAt: new Date().toISOString() }, { merge: true });
            } catch (e) {}
          } else if (m.email && m.email.toLowerCase().trim() !== 'admin@xuanken.vn' && m.email.toLowerCase().trim() !== 'phamthikimthanh.qy@gmail.com') {
            try {
              await set(ref(rtdb, `admins/${m.uid}`), null);
              await deleteDoc(doc(db, 'admins', m.uid));
            } catch (e) {}
          }
        }
      }
      success = true;
    } catch (err: any) {
      if (!lastError) lastError = err?.message || String(err);
    }

    return { success, error: success ? undefined : lastError };
  },

  async upsertMember(member: AppUser): Promise<{ success: boolean; error?: string }> {
    const processed = { ...member };
    if (
      typeof processed.avatarUrl === 'string' &&
      processed.avatarUrl.startsWith('data:image/') &&
      processed.avatarUrl.length > 150000
    ) {
      processed.avatarUrl = await compressImageDataUrl(processed.avatarUrl, 320, 0.8);
    }
    const clean = cleanForFirebase(processed);
    let success = false;
    let lastError = '';

    try {
      const memberRef = ref(rtdb, `members/${member.uid}`);
      await update(memberRef, clean);
      success = true;
    } catch (err: any) {
      try {
        await set(ref(rtdb, `members/${member.uid}`), clean);
        success = true;
      } catch (err2: any) {
        lastError = err2?.message || err?.message || String(err2);
        console.error('Firebase upsertMember error:', err2);
      }
    }

    try {
      const { db, doc, setDoc, deleteDoc } = await getLazyFirestore();
      await setDoc(doc(db, 'members', member.uid), sanitizeForFirestore(clean), { merge: true });
      const isUserAdmin = member.role === 'admin' ||
        (member.email && (member.email.toLowerCase().trim() === 'admin@xuanken.vn' || member.email.toLowerCase().trim() === 'phamthikimthanh.qy@gmail.com'));
      if (isUserAdmin) {
        try {
          await set(ref(rtdb, `admins/${member.uid}`), { email: member.email, role: 'admin', setAt: new Date().toISOString() });
          await setDoc(doc(db, 'admins', member.uid), { email: member.email, role: 'admin', setAt: new Date().toISOString() }, { merge: true });
        } catch (e) {}
      } else if (member.email && member.email.toLowerCase().trim() !== 'admin@xuanken.vn' && member.email.toLowerCase().trim() !== 'phamthikimthanh.qy@gmail.com') {
        try {
          await set(ref(rtdb, `admins/${member.uid}`), null);
          await deleteDoc(doc(db, 'admins', member.uid));
        } catch (e) {}
      }
      success = true;
    } catch (err: any) {
      if (!lastError) lastError = err?.message || String(err);
    }

    return { success, error: success ? undefined : lastError };
  },

  async deleteMember(uid: string): Promise<void> {
    try {
      const memberRef = ref(rtdb, `members/${uid}`);
      await set(memberRef, null);
      await set(ref(rtdb, `admins/${uid}`), null);
    } catch (e) {}
    try {
      const { db, doc, deleteDoc } = await getLazyFirestore();
      await deleteDoc(doc(db, 'members', uid));
      await deleteDoc(doc(db, 'admins', uid));
    } catch (e) {}
  },

  // Playlists Management (100% Firebase RTDB + Firestore + Private User Scoping)
  async fetchPlaylists(uid?: string, isAdmin = false): Promise<Playlist[]> {
    if (!uid && !isAdmin) return [];
    const byId = new Map<string, Playlist>();

    let rtdbOk = false;
    try {
      const targetRef = isAdmin
        ? ref(rtdb, 'playlists')
        : rtdbQuery(ref(rtdb, 'playlists'), orderByChild('userId'), equalTo(uid!));
      const snapshot = await get(targetRef);
      rtdbOk = true;
      if (snapshot.exists()) {
        const data = snapshot.val() || {};
        Object.values(data).forEach((p: any) => {
          if (p && p.id) {
            byId.set(p.id, {
              ...p,
              ...(typeof p.coverImage === 'string' && p.coverImage
                ? { coverImage: normalizeLegacyLogoUrl(p.coverImage) }
                : {}),
              songIds: Array.isArray(p.songIds) ? p.songIds : [],
            });
          }
        });
      }
    } catch (err) {
      console.warn('Firebase RTDB playlists fetch notice:', err);
    }

    if (!rtdbOk || byId.size === 0) {
      try {
        const { db, collection, getDocs, query: fsQuery, where } = await getLazyFirestore();
        const colRef = collection(db, 'playlists');
        const targetQuery = isAdmin
          ? colRef
          : fsQuery(colRef, where('userId', '==', uid!));
        const docsSnap = await getDocs(targetQuery);
        if (!docsSnap.empty) {
          docsSnap.forEach((d: any) => {
            const val = d.data();
            if (val && (val.id || d.id) && !byId.has(val.id || d.id)) {
              byId.set(val.id || d.id, {
                ...val,
                id: val.id || d.id,
                ...(typeof val.coverImage === 'string' && val.coverImage
                  ? { coverImage: normalizeLegacyLogoUrl(val.coverImage) }
                  : {}),
                songIds: Array.isArray(val.songIds) ? val.songIds : [],
              } as Playlist);
            }
          });
        }
      } catch (err) {
        console.warn('Firestore playlists fetch notice:', err);
      }
    }

    return Array.from(byId.values());
  },

  subscribeToPlaylists(onUpdate: (playlists: Playlist[]) => void, uid?: string, isAdmin = false): () => void {
    if (!uid && !isAdmin) {
      onUpdate([]);
      return () => {};
    }
    try {
      const targetRef = isAdmin
        ? ref(rtdb, 'playlists')
        : rtdbQuery(ref(rtdb, 'playlists'), orderByChild('userId'), equalTo(uid!));
      return onValue(
        targetRef,
        (snapshot: any) => {
          if (snapshot.exists()) {
            const data = snapshot.val() || {};
            const list: Playlist[] = Object.values(data)
              .filter((p: any) => p && p.id)
              .map((p: any) => ({
                ...p,
                ...(typeof p.coverImage === 'string' && p.coverImage
                  ? { coverImage: normalizeLegacyLogoUrl(p.coverImage) }
                  : {}),
                songIds: Array.isArray(p.songIds) ? p.songIds : [],
              }));
            onUpdate(list);
          } else {
            onUpdate([]);
          }
        },
        (err: any) => {
          console.warn('Playlists RTDB realtime sync notice:', err);
        }
      );
    } catch (e) {
      return () => {};
    }
  },

  async savePlaylists(playlists: Playlist[]): Promise<{ success: boolean; error?: string }> {
    const clean = cleanForFirebase(playlists) || [];
    let success = false;
    let lastError = '';

    try {
      const pRef = ref(rtdb, 'playlists');
      const map: Record<string, Playlist> = {};
      clean.forEach((p: Playlist) => {
        if (p && p.id) {
          map[p.id] = p;
        }
      });
      await set(pRef, map);
      success = true;
    } catch (err: any) {
      lastError = err?.message || String(err);
      console.error('Firebase savePlaylists error:', err);
    }

    try {
      const { db, doc, setDoc } = await getLazyFirestore();
      for (const p of clean) {
        if (p && p.id) {
          await setDoc(doc(db, 'playlists', p.id), p, { merge: true });
        }
      }
      success = true;
    } catch (err: any) {
      if (!lastError) lastError = err?.message || String(err);
    }

    return { success, error: success ? undefined : lastError };
  },

  async upsertPlaylist(playlist: Playlist): Promise<{ success: boolean; error?: string }> {
    const clean = cleanForFirebase({
      ...playlist,
      songIds: Array.isArray(playlist.songIds) ? playlist.songIds : [],
    });
    let success = false;
    let lastError = '';

    try {
      const pRef = ref(rtdb, `playlists/${clean.id}`);
      await set(pRef, clean);
      success = true;
    } catch (err: any) {
      lastError = err?.message || String(err);
      console.error('Firebase RTDB upsertPlaylist error:', err);
    }

    try {
      const { db, doc, setDoc } = await getLazyFirestore();
      await setDoc(doc(db, 'playlists', clean.id), clean);
      success = true;
    } catch (err: any) {
      if (!lastError) lastError = err?.message || String(err);
      console.error('Firestore upsertPlaylist error:', err);
    }

    return { success, error: success ? undefined : lastError };
  },

  async deletePlaylist(id: string): Promise<void> {
    try {
      const pRef = ref(rtdb, `playlists/${id}`);
      await set(pRef, null);
    } catch (e) {}
    try {
      const { db, doc, deleteDoc } = await getLazyFirestore();
      await deleteDoc(doc(db, 'playlists', id));
    } catch (e) {}
  },

  // Vouchers / Coupons Management
  async fetchVouchers(): Promise<Voucher[]> {
    const defaultVouchers: Voucher[] = [
      {
        id: 'v-xuanken50',
        code: 'XUANKEN50',
        discountType: 'percent',
        discountValue: 50,
        description: 'Giảm giá 50% tất cả bài hát bản quyền',
        isActive: true,
      },
      {
        id: 'v-vip2026',
        code: 'VIP2026',
        discountType: 'fixed',
        discountValue: 30000,
        description: 'Giảm ngay 30.000đ khi mua nhạc',
        isActive: true,
      },
      {
        id: 'v-promo20',
        code: 'PROMO20',
        discountType: 'percent',
        discountValue: 20,
        description: 'Ưu đãi 20% cho thành viên mới',
        isActive: true,
      },
    ];

    try {
      const dbRef = ref(rtdb);
      const snapshot = await get(child(dbRef, 'vouchers'));
      if (snapshot.exists()) {
        const data = snapshot.val();
        const list: Voucher[] = Object.values(data);
        return list;
      }
    } catch (err) {
      console.warn('Firebase vouchers fetch notice:', err);
    }

    return defaultVouchers;
  },

  subscribeToVouchers(onUpdate: (vouchers: Voucher[]) => void): () => void {
    try {
      let didFallback = false;
      return onValue(
        ref(rtdb, 'vouchers'),
        (snapshot: any) => {
          if (snapshot.exists()) {
            const data = snapshot.val() || {};
            onUpdate(Object.values(data).filter(Boolean) as Voucher[]);
          } else if (!didFallback) {
            didFallback = true;
            this.fetchVouchers().then(onUpdate).catch(() => {});
          }
        },
        () => {}
      );
    } catch (e) {
      return () => {};
    }
  },

  async saveVouchers(vouchers: Voucher[]): Promise<{ success: boolean; error?: string }> {
    const clean = cleanForFirebase(vouchers) || [];
    let success = false;
    let lastError = '';

    try {
      const vRef = ref(rtdb, 'vouchers');
      const map: Record<string, Voucher> = {};
      clean.forEach((v: Voucher) => {
        if (v && v.id) {
          map[v.id] = v;
        }
      });
      await set(vRef, map);
      success = true;
    } catch (err: any) {
      lastError = err?.message || String(err);
      console.error('Firebase saveVouchers error:', err);
    }

    return { success, error: success ? undefined : lastError };
  },

  async upsertVoucher(voucher: Voucher): Promise<{ success: boolean; error?: string }> {
    const clean = cleanForFirebase(voucher);
    let success = false;
    let lastError = '';

    try {
      const vRef = ref(rtdb, `vouchers/${clean.id}`);
      await set(vRef, clean);
      success = true;
    } catch (err: any) {
      lastError = err?.message || String(err);
      console.error('Firebase upsertVoucher error:', err);
    }

    return { success, error: success ? undefined : lastError };
  },

  async deleteVoucher(voucherId: string): Promise<void> {
    try {
      const vRef = ref(rtdb, `vouchers/${voucherId}`);
      await set(vRef, null);
    } catch (e) {}
  },

  // Record an immutable purchase transaction & unlock user_purchases entitlement
  async recordPurchase(purchase: any): Promise<boolean> {
    const clean = cleanForFirebase(purchase);
    try {
      await set(ref(rtdb, `purchases/${purchase.id}`), clean);
    } catch (e) {
      console.warn('RTDB recordPurchase notice:', e);
    }
    if (purchase?.userId && purchase?.songId) {
      try {
        await set(ref(rtdb, `user_purchases/${purchase.userId}/${purchase.songId}`), {
          songId: purchase.songId,
          purchaseId: purchase.id,
          price: purchase.price ?? 0,
          purchasedAt: purchase.timestamp || new Date().toISOString(),
        });
      } catch (e) {
        console.warn('RTDB user_purchases entitlement notice:', e);
      }
    }
    try {
      const { db, doc, setDoc } = await getLazyFirestore();
      await setDoc(doc(db, 'purchases', purchase.id), clean, { merge: true });
    } catch (e) {
      console.warn('Firestore recordPurchase notice:', e);
    }
    return true;
  },

  // 1-Click Sync All: Pushes public songs, protected song_masters, members, user_purchases, playlists, and vouchers to Firebase
  async syncAllToFirebase(
    songs: Song[],
    members: AppUser[],
    playlists: Playlist[],
    vouchers: Voucher[],
    exclusiveAlbums?: ExclusiveAlbum[]
  ): Promise<{
    success: boolean;
    rtdb: boolean;
    firestore: boolean;
    error?: string;
    details: string;
  }> {
    let rtdbSuccess = false;
    let firestoreSuccess = false;
    let lastError = '';
    const rtdbErrors: string[] = [];
    const fsErrors: string[] = [];

    // 1. Prepare clean data map (compress oversized base64 avatars first so Firestore/RTDB stay lean)
    const cleanSongs = cleanForFirebase(songs) || [];
    const rawCleanMembers: AppUser[] = cleanForFirebase(members) || [];
    const cleanMembers: AppUser[] = await Promise.all(
      rawCleanMembers.map(async (m) => {
        if (
          m &&
          typeof m.avatarUrl === 'string' &&
          m.avatarUrl.startsWith('data:image/') &&
          m.avatarUrl.length > 150000
        ) {
          const compressed = await compressImageDataUrl(m.avatarUrl, 320, 0.8);
          return { ...m, avatarUrl: compressed };
        }
        return m;
      })
    );
    const cleanPlaylists = cleanForFirebase(playlists) || [];
    const cleanVouchers = cleanForFirebase(vouchers) || [];
    const cleanAlbums = (exclusiveAlbums || []).map((a, i) => sanitizeAlbum(a, a.id || `alb-${i}`));

    const songsMap: Record<string, any> = {};
    const mastersMap: Record<string, any> = {};
    cleanSongs.forEach((s: Song) => {
      if (s?.id) {
        songsMap[s.id] = this.toPublicSongPayload(s);
        mastersMap[s.id] = this.toSongMasterPayload(s);
      }
    });

    const membersMap: Record<string, any> = {};
    const userPurchasesMap: Record<string, Record<string, any>> = {};
    cleanMembers.forEach((m: AppUser) => {
      if (m?.uid) {
        membersMap[m.uid] = m;
        if (Array.isArray(m.purchasedSongIds) && m.purchasedSongIds.length > 0) {
          const ent: Record<string, any> = {};
          m.purchasedSongIds.forEach((sid) => {
            if (sid) {
              ent[sid] = {
                songId: sid,
                purchaseId: 'synced',
                purchasedAt: new Date().toISOString(),
              };
            }
          });
          if (Object.keys(ent).length > 0) {
            userPurchasesMap[m.uid] = ent;
          }
        }
      }
    });

    const playlistsMap: Record<string, any> = {};
    cleanPlaylists.forEach((p: Playlist) => { if (p?.id) playlistsMap[p.id] = p; });

    const vouchersMap: Record<string, any> = {};
    cleanVouchers.forEach((v: Voucher) => { if (v?.id) vouchersMap[v.id] = v; });

    const albumsMap: Record<string, any> = {};
    cleanAlbums.forEach((a: ExclusiveAlbum) => { if (a?.id) albumsMap[a.id] = cleanForFirebase(a); });

    // 2. Write to Firebase Realtime Database per-branch (`song_masters` before `songs`)
    const rtdbWrites: Array<[string, unknown]> = [
      ['song_masters', mastersMap],
      ['songs', songsMap],
      ['members', membersMap],
      ['playlists', playlistsMap],
      ['vouchers', vouchersMap],
    ];
    if (Object.keys(userPurchasesMap).length > 0) {
      rtdbWrites.push(['user_purchases', userPurchasesMap]);
    }
    if (cleanAlbums.length > 0) {
      rtdbWrites.push(['exclusive_albums', albumsMap]);
    }

    let rtdbBranchOkCount = 0;
    for (const [branch, value] of rtdbWrites) {
      try {
        await set(ref(rtdb, branch), value);
        rtdbBranchOkCount++;
      } catch (err: any) {
        const msg = err?.message || String(err);
        rtdbErrors.push(`${branch}: ${msg}`);
        console.warn(`Firebase RTDB syncAll branch "${branch}" notice:`, err);
      }
    }
    rtdbSuccess = rtdbBranchOkCount > 0 && rtdbErrors.length === 0;
    if (rtdbErrors.length > 0) {
      lastError = rtdbErrors[0];
    }

    // 3. Write to Cloud Firestore safely (sanitizing strings > 850KB so Firestore 1MB field limit never aborts sync)
    let fsWritesOk = 0;
    try {
      const { db, doc, setDoc } = await getLazyFirestore();
      for (const s of cleanSongs) {
        if (!s?.id) continue;
        try {
          await setDoc(doc(db, 'songs', s.id), sanitizeForFirestore(this.toPublicSongPayload(s)), { merge: true });
          await setDoc(doc(db, 'song_masters', s.id), sanitizeForFirestore(this.toSongMasterPayload(s)), { merge: true });
          fsWritesOk++;
        } catch (err: any) {
          fsErrors.push(`songs/${s.id}: ${err?.message || String(err)}`);
        }
      }
      for (const m of cleanMembers) {
        if (!m?.uid) continue;
        try {
          await setDoc(doc(db, 'members', m.uid), sanitizeForFirestore(m), { merge: true });
          fsWritesOk++;
        } catch (err: any) {
          fsErrors.push(`members/${m.uid}: ${err?.message || String(err)}`);
        }
      }
      for (const v of cleanVouchers) {
        if (!v?.id) continue;
        try {
          await setDoc(doc(db, 'vouchers', v.id), sanitizeForFirestore(v), { merge: true });
          fsWritesOk++;
        } catch (err: any) {
          fsErrors.push(`vouchers/${v.id}: ${err?.message || String(err)}`);
        }
      }
      for (const a of cleanAlbums) {
        if (!a?.id) continue;
        try {
          await setDoc(doc(db, 'exclusive_albums', a.id), sanitizeForFirestore(cleanForFirebase(a)), { merge: true });
          fsWritesOk++;
        } catch (err: any) {
          fsErrors.push(`exclusive_albums/${a.id}: ${err?.message || String(err)}`);
        }
      }
    } catch (err: any) {
      fsErrors.push(err?.message || String(err));
    }

    firestoreSuccess = fsWritesOk > 0 && fsErrors.length === 0;
    if (!lastError && fsErrors.length > 0) {
      lastError = fsErrors[0];
    }

    const overallSuccess = rtdbBranchOkCount > 0 || fsWritesOk > 0;
    const warnings: string[] = [];
    if (rtdbErrors.length > 0) {
      warnings.push(`RTDB lưu ý (${rtdbErrors.join('; ')})`);
    }
    if (fsErrors.length > 0) {
      warnings.push(`Firestore lưu ý (${fsErrors.slice(0, 2).join('; ')})`);
    }

    return {
      success: overallSuccess,
      rtdb: rtdbSuccess,
      firestore: firestoreSuccess,
      error: warnings.length > 0 ? warnings.join(' | ') : undefined,
      details: overallSuccess
        ? `Đã đồng bộ & tách bảo mật ${cleanSongs.length} bài hát (128/320 vào song_masters), ${cleanAlbums.length} album, ${cleanMembers.length} thành viên, ${cleanPlaylists.length} playlists, ${cleanVouchers.length} vouchers lên Firebase!${
            warnings.length > 0 ? ` (Lưu ý: ${warnings.join(' | ')})` : ''
          }`
        : `Lỗi đồng bộ: ${lastError}`,
    };
  },

  // Audio Download Helper for Copyrighted Songs
  async downloadSongAudio(song: Song, format: AudioFormat = '320'): Promise<{ success: boolean; message: string }> {
    const resolvedFormat = normalizeAudioFormat(format);
    const targetUrl =
      resolvedFormat === '320'
        ? (song.mp3Url || song.wavUrl || song.mp3_128Url || song.demoUrl)
        : (song.mp3_128Url || song.mp3Url || song.demoUrl);
    if (!targetUrl || !targetUrl.trim()) {
      return { success: false, message: 'Bài hát này chưa có link tải chất lượng cao.' };
    }

    const cleanTitle = song.title.replace(/[\\/:*?"<>|]/g, '');
    const cleanArtist = song.artists.replace(/[\\/:*?"<>|]/g, '');
    const fileName = `[XuanKen Music] ${cleanTitle} - ${cleanArtist} (${resolvedFormat}kbps).mp3`;

    try {
      const response = await fetch(targetUrl);
      if (response.ok) {
        const blob = await response.blob();
        const blobUrl = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => window.URL.revokeObjectURL(blobUrl), 2000);
        return { success: true, message: `Bắt đầu tải bài hát: ${fileName}` };
      }
    } catch (e) {
      // Direct anchor click fallback if CORS prevents fetch
    }

    const a = document.createElement('a');
    a.href = targetUrl;
    a.download = fileName;
    a.target = '_blank';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return { success: true, message: `Bắt đầu tải bài hát: ${fileName}` };
  },

  // Weekly Top Plays sync
  async fetchWeeklyPlays(weekKey: string): Promise<Record<string, number>> {
    try {
      const snap = await get(ref(rtdb, `weekly_plays/${weekKey}`));
      if (snap.exists()) {
        return snap.val() || {};
      }
    } catch (e) {
      console.warn('Weekly plays fetch notice:', e);
    }
    return {};
  },

  subscribeToWeeklyPlays(weekKey: string, onUpdate: (plays: Record<string, number>) => void): () => void {
    try {
      return onValue(
        ref(rtdb, `weekly_plays/${weekKey}`),
        (snap: any) => {
          if (snap.exists()) {
            onUpdate(snap.val() || {});
          }
        },
        () => {}
      );
    } catch (e) {
      return () => {};
    }
  },

  async saveWeeklyPlays(weekKey: string, songPlays: Record<string, number>): Promise<void> {
    const cleanPlays = cleanForFirebase(songPlays) || {};
    try {
      await set(ref(rtdb, `weekly_plays/${weekKey}`), cleanPlays);
    } catch (e) {
      console.warn('Weekly plays save notice:', e);
    }
  },

  // User Settings sync (theme, crossfade, format, liked, blocked, likedAlbumIds)
  async saveUserSettings(uid: string, settings: any): Promise<void> {
    const processed = { ...settings };
    if (
      typeof processed.avatarUrl === 'string' &&
      processed.avatarUrl.startsWith('data:image/') &&
      processed.avatarUrl.length > 150000
    ) {
      processed.avatarUrl = await compressImageDataUrl(processed.avatarUrl, 320, 0.8);
    }
    const clean = cleanForFirebase(processed);
    if (!uid || !clean) return;

    try {
      await update(ref(rtdb, `members/${uid}`), clean);
    } catch (e) {
      // Ignore RTDB member update error so Firestore and backup node still run
    }

    if (Array.isArray(clean.likedSongIds)) {
      try {
        await set(ref(rtdb, `users/${uid}/liked_songs`), {
          likedSongIds: clean.likedSongIds,
          updatedAt: Date.now(),
        });
      } catch (e) {}
    }

    if (Array.isArray(clean.likedAlbumIds)) {
      try {
        await set(ref(rtdb, `users/${uid}/liked_albums`), {
          likedAlbumIds: clean.likedAlbumIds,
          updatedAt: Date.now(),
        });
      } catch (e) {}
    }

    try {
      const { db, doc, setDoc } = await getLazyFirestore();
      await setDoc(doc(db, 'members', uid), sanitizeForFirestore(clean), { merge: true });
    } catch (e) {
      console.warn('User settings Firestore save notice:', e);
    }
  },

  // Save report error issue
  async saveSongReport(songId: string, issue: string, userEmail: string): Promise<void> {
    try {
      const reportRef = ref(rtdb, `song_reports/${songId}_${Date.now()}`);
      await set(reportRef, {
        songId,
        issue,
        userEmail,
        createdAt: new Date().toISOString(),
      });
    } catch (e) {
      console.warn('Save song report notice:', e);
    }
  },

  // Site Settings (Requirement 11)
  async fetchSiteSettings(): Promise<SiteSettings | null> {
    try {
      const snapshot = await get(ref(rtdb, 'site_settings'));
      if (snapshot.exists() && snapshot.val()) {
        return normalizeSiteSettingsUrls(snapshot.val());
      }
    } catch (e) {
      console.warn('Site settings RTDB fetch notice:', e);
    }
    try {
      const { db, doc, getDoc } = await getLazyFirestore();
      const fsSnap = await getDoc(doc(db, 'site_settings', 'global'));
      if (fsSnap.exists()) {
        return normalizeSiteSettingsUrls(fsSnap.data());
      }
    } catch (e) {
      console.warn('Site settings Firestore fetch notice:', e);
    }
    return null;
  },

  subscribeToSiteSettings(onUpdate: (settings: SiteSettings) => void): () => void {
    try {
      let didFallback = false;
      return onValue(
        ref(rtdb, 'site_settings'),
        (snapshot: any) => {
          if (snapshot.exists() && snapshot.val()) {
            onUpdate(normalizeSiteSettingsUrls(snapshot.val()));
          } else if (!didFallback) {
            didFallback = true;
            getLazyFirestore()
              .then(({ db, doc, getDoc }) => getDoc(doc(db, 'site_settings', 'global')))
              .then((fsSnap) => {
                if (fsSnap.exists()) onUpdate(normalizeSiteSettingsUrls(fsSnap.data()));
              })
              .catch(() => {});
          }
        },
        () => {}
      );
    } catch (e) {
      return () => {};
    }
  },

  async saveSiteSettings(settings: SiteSettings): Promise<void> {
    const clean = cleanForFirebase(settings);
    let rtdbSaved = false;
    let firestoreSaved = false;
    let lastError: unknown = null;

    try {
      await set(ref(rtdb, 'site_settings'), clean);
      rtdbSaved = true;
    } catch (e) {
      lastError = e;
      console.warn('Site settings RTDB save notice:', e);
    }

    try {
      const { db, doc, setDoc } = await getLazyFirestore();
      await setDoc(doc(db, 'site_settings', 'global'), clean);
      firestoreSaved = true;
    } catch (e) {
      if (!rtdbSaved) lastError = e;
      console.warn('Site settings Firestore save notice:', e);
    }

    if (!rtdbSaved && !firestoreSaved) {
      throw lastError || new Error('Không thể lưu cấu hình website lên Firebase. Vui lòng kiểm tra Rules Firebase.');
    }
  },

  // -------------------------------------------------------------
  // Audio Format Settings (128 / 320) Sync (Requirement 5)
  // -------------------------------------------------------------
  async fetchAudioSettings(uid?: string): Promise<{ preferredFormat: AudioFormat; formatMap: Record<string, AudioFormat>; crossfadeDuration?: number } | null> {
    const key = uid ? `users/${uid}/audio_settings` : 'audio_settings/shared';
    try {
      const snapshot = await get(ref(rtdb, key));
      if (snapshot.exists()) {
        const val = snapshot.val();
        if (val) {
          const normalizedMap: Record<string, AudioFormat> = {};
          if (val.formatMap && typeof val.formatMap === 'object') {
            Object.entries(val.formatMap).forEach(([id, fmt]) => {
              normalizedMap[id] = normalizeAudioFormat(fmt);
            });
          }
          return {
            preferredFormat: normalizeAudioFormat(val.preferredFormat),
            formatMap: normalizedMap,
            crossfadeDuration: typeof val.crossfadeDuration === 'number' ? val.crossfadeDuration : undefined,
          };
        }
      }
    } catch (e: any) {
      const isPermDenied = e?.message?.toLowerCase().includes('permission_denied') || e?.message?.toLowerCase().includes('permission denied');
      if (!isPermDenied) {
        console.warn('Audio settings fetch notice:', e);
      }
    }
    return null;
  },

  async saveAudioSettings(
    preferredFormat: AudioFormat,
    formatMap: Record<string, AudioFormat>,
    uid?: string,
    crossfadeDuration?: number
  ): Promise<void> {
    const normalizedPref = normalizeAudioFormat(preferredFormat);
    const normalizedMap: Record<string, AudioFormat> = {};
    Object.entries(formatMap || {}).forEach(([id, fmt]) => {
      normalizedMap[id] = normalizeAudioFormat(fmt);
    });
    const payload: any = {
      preferredFormat: normalizedPref,
      formatMap: cleanForFirebase(normalizedMap) || {},
      crossfadeDuration: crossfadeDuration !== undefined ? crossfadeDuration : 3,
      updatedAt: new Date().toISOString(),
    };
    try {
      const key = uid ? `users/${uid}/audio_settings` : 'audio_settings/shared';
      await set(ref(rtdb, key), payload);
      if (uid) {
        const memberUpdate: any = { preferredAudioFormat: normalizedPref };
        if (crossfadeDuration !== undefined) {
          memberUpdate.crossfadeDuration = crossfadeDuration;
        }
        await update(ref(rtdb, `members/${uid}`), memberUpdate);
        const { db, doc, setDoc } = await getLazyFirestore();
        await setDoc(doc(db, 'members', uid), memberUpdate, { merge: true });
      }
    } catch (e) {
      console.warn('Audio settings save notice:', e);
    }
  },

  // -------------------------------------------------------------
  // Curated / Exclusive Albums (Album Nhạc Hay - 100% Firebase)
  // -------------------------------------------------------------
  async fetchExclusiveAlbums(): Promise<ExclusiveAlbum[]> {
    try {
      const dbRef = ref(rtdb);
      const snapshot = await get(child(dbRef, 'exclusive_albums'));
      if (snapshot.exists()) {
        const val = snapshot.val();
        if (val && (val._empty === true || val === 'EMPTY')) {
          return [];
        }
        let rawList: any[] = [];
        if (Array.isArray(val)) {
          rawList = val.filter(Boolean);
        } else if (typeof val === 'object' && val !== null) {
          rawList = Object.values(val).filter((item: any) => item && typeof item === 'object' && item.title);
        }
        return rawList.map((a: any, idx: number) => sanitizeAlbum(a, a?.id || `alb-${idx}`));
      }
    } catch (e: any) {
      const isPerm = e?.message?.toLowerCase().includes('permission_denied') || e?.message?.toLowerCase().includes('permission denied');
      if (!isPerm) console.warn('Fetch exclusive albums RTDB notice:', e);
    }

    // Try Firestore fallback
    try {
      const { db, collection, getDocs } = await getLazyFirestore();
      const colRef = collection(db, 'exclusive_albums');
      const docsSnap = await getDocs(colRef);
      if (!docsSnap.empty) {
        const albums: ExclusiveAlbum[] = [];
        docsSnap.forEach((d: any) => {
          const val = d.data();
          if (val && val.title) {
            albums.push(sanitizeAlbum(val, d.id));
          }
        });
        return albums;
      }
    } catch (e: any) {
      // ignore
    }

    const { DEFAULT_EXCLUSIVE_ALBUMS } = await import('./defaultAlbums');
    return DEFAULT_EXCLUSIVE_ALBUMS.map((a, idx) => sanitizeAlbum(a, a.id || `alb-${idx}`));
  },

  async saveExclusiveAlbums(albums: ExclusiveAlbum[]): Promise<{
    success: boolean;
    rtdb: boolean;
    firestore: boolean;
    error?: string;
  }> {
    const cleanAlbums = (albums || []).map((a, i) => sanitizeAlbum(a, a.id || `alb-${i}`));
    let rtdbSuccess = false;
    let firestoreSuccess = false;
    let lastError = '';

    const albumsMap: Record<string, any> = {};
    if (cleanAlbums.length === 0) {
      albumsMap._empty = true;
      albumsMap.updatedAt = new Date().toISOString();
    } else {
      cleanAlbums.forEach((a) => {
        if (a?.id) {
          albumsMap[a.id] = cleanForFirebase(a);
        }
      });
    }

    try {
      await set(ref(rtdb, 'exclusive_albums'), albumsMap);
      rtdbSuccess = true;
    } catch (e: any) {
      lastError = e?.message || String(e);
      console.warn('Save exclusive albums RTDB notice:', e);
    }

    try {
      const { db, collection, getDocs, doc, deleteDoc, setDoc } = await getLazyFirestore();
      const colRef = collection(db, 'exclusive_albums');
      const docsSnap = await getDocs(colRef);
      const remainingIds = new Set(cleanAlbums.map((a) => a.id));
      for (const d of docsSnap.docs) {
        if (!remainingIds.has(d.id)) {
          await deleteDoc(doc(db, 'exclusive_albums', d.id));
        }
      }
      for (const a of cleanAlbums) {
        if (a?.id) {
          await setDoc(doc(db, 'exclusive_albums', a.id), cleanForFirebase(a), { merge: true });
        }
      }
      await setDoc(doc(db, 'system', 'exclusive_albums'), { albums: cleanForFirebase(cleanAlbums), updatedAt: new Date().toISOString() }, { merge: true });
      firestoreSuccess = true;
    } catch (e: any) {
      if (!lastError) lastError = e?.message || String(e);
      console.warn('Save exclusive albums Firestore notice:', e);
    }

    const overallSuccess = rtdbSuccess || firestoreSuccess;
    return {
      success: overallSuccess,
      rtdb: rtdbSuccess,
      firestore: firestoreSuccess,
      error: overallSuccess ? undefined : lastError,
    };
  },

  async deleteExclusiveAlbum(albumId: string): Promise<void> {
    try {
      await set(ref(rtdb, `exclusive_albums/${albumId}`), null);
    } catch (e) {}
    try {
      const { db, doc, deleteDoc } = await getLazyFirestore();
      await deleteDoc(doc(db, 'exclusive_albums', albumId));
    } catch (e) {}
  },

  async seedDefaultAlbums(): Promise<{ success: boolean; error?: string }> {
    const { DEFAULT_EXCLUSIVE_ALBUMS } = await import('./defaultAlbums');
    const defaults = DEFAULT_EXCLUSIVE_ALBUMS.map((a, idx) => sanitizeAlbum(a, a.id || `alb-${idx}`));
    return await this.saveExclusiveAlbums(defaults);
  },

  subscribeToExclusiveAlbums(onUpdate: (albums: ExclusiveAlbum[]) => void): () => void {
    try {
      let didFallback = false;
      const albumsRef = ref(rtdb, 'exclusive_albums');
      return onValue(
        albumsRef,
        (snapshot: any) => {
          if (snapshot.exists()) {
            const val = snapshot.val();
            if (val && (val._empty === true || val === 'EMPTY')) {
              onUpdate([]);
              return;
            }
            let rawList: any[] = [];
            if (Array.isArray(val)) {
              rawList = val.filter(Boolean);
            } else if (typeof val === 'object' && val !== null) {
              rawList = Object.values(val).filter((item: any) => item && typeof item === 'object' && item.title);
            }
            const albums = rawList.map((a: any, idx: number) => sanitizeAlbum(a, a?.id || `alb-${idx}`));
            onUpdate(albums);
          } else if (!didFallback) {
            didFallback = true;
            this.fetchExclusiveAlbums().then(onUpdate).catch(() => {});
          }
        },
        (err: any) => {
          const isPerm = err?.message?.toLowerCase().includes('permission_denied') || err?.message?.toLowerCase().includes('permission denied');
          if (!isPerm) console.warn('Exclusive albums RTDB listener notice:', err);
        }
      );
    } catch (e) {
      return () => {};
    }
  },

  // -------------------------------------------------------------
  // Artist Biographies Management (Tiểu Sử Ca Sĩ - 100% Firebase)
  // -------------------------------------------------------------
  async fetchArtistBios(): Promise<ArtistBio[]> {
    try {
      const dbRef = ref(rtdb);
      const snapshot = await get(child(dbRef, 'artist_bios'));
      if (snapshot.exists()) {
        const val = snapshot.val();
        let list: ArtistBio[] = [];
        if (Array.isArray(val)) {
          list = val.filter(Boolean);
        } else if (typeof val === 'object' && val !== null) {
          list = Object.values(val).filter(Boolean) as ArtistBio[];
        }
        if (list.length > 0) {
          return list;
        }
      }
    } catch (e) {
      console.warn('Firebase fetchArtistBios notice:', e);
    }

    try {
      const { db, collection, getDocs } = await getLazyFirestore();
      const docsSnap = await getDocs(collection(db, 'artist_bios'));
      if (!docsSnap.empty) {
        const list: ArtistBio[] = [];
        docsSnap.forEach((d: any) => {
          const val = d.data();
          if (val && val.name) list.push(val as ArtistBio);
        });
        if (list.length > 0) return list;
      }
    } catch (e) {}

    return [];
  },

  subscribeToArtistBios(onUpdate: (bios: ArtistBio[]) => void): () => void {
    try {
      let didFallback = false;
      return onValue(
        ref(rtdb, 'artist_bios'),
        (snapshot: any) => {
          if (snapshot.exists()) {
            const val = snapshot.val();
            const list: ArtistBio[] = Array.isArray(val)
              ? val.filter(Boolean)
              : val && typeof val === 'object'
              ? (Object.values(val).filter(Boolean) as ArtistBio[])
              : [];
            onUpdate(list);
          } else if (!didFallback) {
            didFallback = true;
            this.fetchArtistBios()
              .then((list) => onUpdate(list || []))
              .catch(() => onUpdate([]));
          } else {
            onUpdate([]);
          }
        },
        () => {
          onUpdate([]);
        }
      );
    } catch (e) {
      return () => {};
    }
  },

  async saveArtistBios(bios: ArtistBio[]): Promise<{ success: boolean; error?: string }> {
    const clean = cleanForFirebase(bios) || [];
    let success = false;
    let lastError = '';

    try {
      const map: Record<string, ArtistBio> = {};
      clean.forEach((b: ArtistBio) => {
        if (b && b.id) map[b.id] = b;
      });
      await set(ref(rtdb, 'artist_bios'), map);
      success = true;
    } catch (err: any) {
      lastError = err?.message || String(err);
      console.error('Firebase saveArtistBios error:', err);
    }

    try {
      const { db, doc, setDoc } = await getLazyFirestore();
      for (const b of clean) {
        if (b && b.id) {
          await setDoc(doc(db, 'artist_bios', b.id), b, { merge: true });
        }
      }
      success = true;
    } catch (err: any) {
      if (!lastError) lastError = err?.message || String(err);
    }

    return { success, error: success ? undefined : lastError };
  },

  async upsertArtistBio(bio: ArtistBio): Promise<{ success: boolean; error?: string }> {
    const clean = cleanForFirebase(bio);
    let success = false;
    let lastError = '';

    try {
      await set(ref(rtdb, `artist_bios/${bio.id}`), clean);
      success = true;
    } catch (err: any) {
      lastError = err?.message || String(err);
    }

    try {
      const { db, doc, setDoc } = await getLazyFirestore();
      await setDoc(doc(db, 'artist_bios', bio.id), clean, { merge: true });
      success = true;
    } catch (err: any) {
      if (!lastError) lastError = err?.message || String(err);
    }

    return { success, error: success ? undefined : lastError };
  },

  async deleteArtistBio(id: string): Promise<void> {
    try {
      await set(ref(rtdb, `artist_bios/${id}`), null);
    } catch (e) {}
    try {
      const { db, doc, deleteDoc } = await getLazyFirestore();
      await deleteDoc(doc(db, 'artist_bios', id));
    } catch (e) {}
  },

  async migrateLegacyLogoUrlsInFirebase(): Promise<number> {
    let migratedCount = 0;

    // 1. RTDB songs
    try {
      const songsSnap = await get(ref(rtdb, 'songs'));
      if (songsSnap.exists() && songsSnap.val() && typeof songsSnap.val() === 'object') {
        const raw = songsSnap.val() as Record<string, any>;
        const patchTasks: Promise<void>[] = [];
        Object.entries(raw).forEach(([key, val]) => {
          if (val && isLegacyGithubLogoUrl(val.coverImage)) {
            migratedCount += 1;
            patchTasks.push(
              update(ref(rtdb, `songs/${key}`), { coverImage: OFFICIAL_LOGO_URL }).catch(() => {})
            );
          }
        });
        if (patchTasks.length > 0) await Promise.all(patchTasks);
      }
    } catch (e) {
      console.warn('RTDB songs logo migration notice:', e);
    }

    // 2. Firestore songs
    try {
      const { db, collection, getDocs, doc, setDoc } = await getLazyFirestore();
      const fsSongsSnap = await getDocs(collection(db, 'songs'));
      if (!fsSongsSnap.empty) {
        const fsTasks: Promise<void>[] = [];
        fsSongsSnap.forEach((d: any) => {
          const val = d.data();
          if (val && isLegacyGithubLogoUrl(val.coverImage)) {
            migratedCount += 1;
            fsTasks.push(
              setDoc(doc(db, 'songs', d.id), { coverImage: OFFICIAL_LOGO_URL }, { merge: true }).catch(() => {})
            );
          }
        });
        if (fsTasks.length > 0) await Promise.all(fsTasks);
      }
    } catch (e) {
      console.warn('Firestore songs logo migration notice:', e);
    }

    // 3. RTDB exclusive_albums
    try {
      const albumsSnap = await get(ref(rtdb, 'exclusive_albums'));
      if (albumsSnap.exists() && albumsSnap.val() && typeof albumsSnap.val() === 'object') {
        const rawAlbums = albumsSnap.val() as Record<string, any>;
        const albumTasks: Promise<void>[] = [];
        Object.entries(rawAlbums).forEach(([albKey, albVal]) => {
          if (!albVal || typeof albVal !== 'object') return;
          const patch: Record<string, any> = {};
          let changed = false;
          if (isLegacyGithubLogoUrl(albVal.coverImage)) {
            patch.coverImage = OFFICIAL_LOGO_URL;
            changed = true;
          }
          if (Array.isArray(albVal.songs)) {
            let songsChanged = false;
            const updatedSongs = albVal.songs.map((s: any) => {
              if (s && isLegacyGithubLogoUrl(s.coverImage)) {
                songsChanged = true;
                return { ...s, coverImage: OFFICIAL_LOGO_URL };
              }
              return s;
            });
            if (songsChanged) {
              patch.songs = updatedSongs;
              changed = true;
            }
          } else if (albVal.songs && typeof albVal.songs === 'object') {
            let songsChanged = false;
            const updatedSongsObj: Record<string, any> = {};
            Object.entries(albVal.songs).forEach(([sk, sv]: [string, any]) => {
              if (sv && isLegacyGithubLogoUrl(sv.coverImage)) {
                songsChanged = true;
                updatedSongsObj[sk] = { ...sv, coverImage: OFFICIAL_LOGO_URL };
              } else {
                updatedSongsObj[sk] = sv;
              }
            });
            if (songsChanged) {
              patch.songs = updatedSongsObj;
              changed = true;
            }
          }
          if (changed) {
            migratedCount += 1;
            albumTasks.push(
              update(ref(rtdb, `exclusive_albums/${albKey}`), patch).catch(() => {})
            );
          }
        });
        if (albumTasks.length > 0) await Promise.all(albumTasks);
      }
    } catch (e) {
      console.warn('RTDB albums logo migration notice:', e);
    }

    // 4. RTDB playlists
    try {
      const playlistsSnap = await get(ref(rtdb, 'playlists'));
      if (playlistsSnap.exists() && playlistsSnap.val() && typeof playlistsSnap.val() === 'object') {
        const rawPlaylists = playlistsSnap.val() as Record<string, any>;
        const plTasks: Promise<void>[] = [];
        Object.entries(rawPlaylists).forEach(([plKey, plVal]) => {
          if (plVal && isLegacyGithubLogoUrl(plVal.coverImage)) {
            migratedCount += 1;
            plTasks.push(
              update(ref(rtdb, `playlists/${plKey}`), { coverImage: OFFICIAL_LOGO_URL }).catch(() => {})
            );
          }
        });
        if (plTasks.length > 0) await Promise.all(plTasks);
      }
    } catch (e) {
      console.warn('RTDB playlists logo migration notice:', e);
    }

    // 5. RTDB site_settings
    try {
      const siteSnap = await get(ref(rtdb, 'site_settings'));
      if (siteSnap.exists() && siteSnap.val() && typeof siteSnap.val() === 'object') {
        const siteVal = siteSnap.val();
        const sitePatch: Record<string, any> = {};
        if (isLegacyGithubLogoUrl(siteVal.logoUrl)) sitePatch.logoUrl = OFFICIAL_LOGO_URL;
        if (isLegacyGithubLogoUrl(siteVal.faviconUrl)) sitePatch.faviconUrl = OFFICIAL_LOGO_URL;
        if (Object.keys(sitePatch).length > 0) {
          migratedCount += 1;
          await update(ref(rtdb, 'site_settings'), sitePatch).catch(() => {});
        }
      }
    } catch (e) {}

    return migratedCount;
  },
};

export const LEGACY_DEMO_ARTIST_IDS = new Set<string>([
  'art-xk-01',
  'art-sontung-02',
  'art-justatee-03',
  'art-denvau-04',
  'art-vu-05',
  'art-soobin-06',
  'art-hoangthuylinh-07',
  'art-amee-08',
  'art-jack-09',
]);

const LEGACY_DEMO_BIO_MARKERS = [
  'là người sáng lập nền tảng nghe nhạc trực tuyến XuanKen Music',
  'một trong những nghệ sĩ giải trí hàng đầu và có tầm ảnh hưởng lớn nhất Việt Nam',
  'Ông hoàng Giai điệu R&B',
  'Từ một công nhân dọn rác tại vịnh Hạ Long',
  'Hoàng tử Indie Việt',
  'nghệ sĩ toàn năng bậc nhất thế hệ mới với nền tảng âm nhạc truyền thống',
  'nữ nghệ sĩ tiên phong đưa văn hóa dân gian truyền thống Việt Nam',
  'Công chúa Pop" ngọt ngào của thế hệ Gen Z Việt Nam',
  'ca sĩ, nhạc sĩ sở hữu phong cách sáng tác độc đáo kết hợp giai điệu dân ca miền Tây',
];

export function isUntouchedLegacyDemoArtistBio(bio: ArtistBio): boolean {
  if (!bio || !LEGACY_DEMO_ARTIST_IDS.has(bio.id)) return false;
  const text = bio.bio || '';
  return LEGACY_DEMO_BIO_MARKERS.some((marker) => text.includes(marker));
}
