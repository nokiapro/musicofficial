import { ref, set, get, child, update, onValue, query as rtdbQuery, orderByChild, equalTo } from 'firebase/database';
import { doc, getDoc, setDoc, getDocs, collection, deleteDoc, query as fsQuery, where } from 'firebase/firestore';
import { rtdb, db, auth } from './firebase';
import { Song, AppUser, Playlist, Voucher, SiteSettings, ExclusiveAlbum, AlbumSong, ArtistBio, DailyCheckInState, DailyCheckInRecord } from '../types/music';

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

export function sanitizeSong(raw: any, idFallback: string): Song {
  return {
    id: raw?.id || idFallback,
    stt: typeof raw?.stt === 'number' ? raw.stt : undefined,
    title: raw?.title || 'Bài Hát Chưa Đặt Tên',
    artists: raw?.artists || 'XuanKen',
    album: raw?.album || 'XuanKen Official',
    duration: typeof raw?.duration === 'number' && raw.duration > 0 ? raw.duration : 210,
    price: typeof raw?.price === 'number' ? raw.price : (Number(raw?.price) || 20000),
    audioFormat: raw?.audioFormat === 'WAV' ? 'WAV' : 'MP3',
    lyrics: Array.isArray(raw?.lyrics) ? raw.lyrics : [],
    lrcRaw: raw?.lrcRaw || '',
    lrcUrl: raw?.lrcUrl || '',
    coverImage: normalizeLegacyLogoUrl(raw?.coverImage),
    coverGradient: raw?.coverGradient || 'from-purple-600 to-indigo-800',
    demoUrl: raw?.demoUrl || '',
    mp3_128Url: raw?.mp3_128Url || '',
    mp3Url: raw?.mp3Url || '',
    wavUrl: raw?.wavUrl || '',
    playCount: typeof raw?.playCount === 'number' ? raw.playCount : 0,
    likesCount: typeof raw?.likesCount === 'number' ? raw.likesCount : (raw?.likesCount ? Number(raw.likesCount) : 0),
    releaseDate: raw?.releaseDate || '2026',
    composer: raw?.composer || raw?.artists || 'XuanKen',
    genre: raw?.genre || 'Việt Nam, V-Pop',
    provider: raw?.provider || 'XuanKen Official',
    plays: raw?.plays || '0 lượt nghe',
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
    if (!url || typeof url !== 'string' || !url.trim() || url.includes('/demo1.mp3') || url.includes('/demo2.mp3') || url.includes('/demo3.mp3')) {
      const track = fallbackAudioTracks[idx % fallbackAudioTracks.length];
      return `https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/${track}`;
    }
    return url.trim();
  };

  const sanitizedSongs: AlbumSong[] = songsList.map((s: any, idx: number) => {
    const validUrl = fixAudioUrl(s?.mp3Url || s?.demoUrl || s?.wavUrl, idx);
    return {
      id: s?.id || `albsong-${albumId}-${idx + 1}`,
      albumId: s?.albumId || albumId,
      stt: typeof s?.stt === 'number' ? s.stt : idx + 1,
      title: s?.title || `Bài hát ${idx + 1}`,
      artists: s?.artists || albumArtist,
      duration: typeof s?.duration === 'number' && s.duration > 0 ? s.duration : 210,
      audioFormat: s?.audioFormat === 'WAV' ? 'WAV' : 'MP3',
      coverImage: normalizeLegacyLogoUrl(s?.coverImage) || albumCover,
      mp3Url: fixAudioUrl(s?.mp3Url, idx),
      wavUrl: fixAudioUrl(s?.wavUrl || s?.mp3Url, idx),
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
    onUpdate: (masters: Record<string, { mp3Url?: string; wavUrl?: string }>) => void
  ): () => void {
    try {
      const mastersRef = ref(rtdb, 'song_masters');
      return onValue(
        mastersRef,
        (snapshot: any) => {
          if (snapshot.exists() && snapshot.val()) {
            const val = snapshot.val() || {};
            const result: Record<string, { mp3Url?: string; wavUrl?: string }> = {};
            Object.entries(val).forEach(([id, item]: [string, any]) => {
              if (item && (item.mp3Url || item.wavUrl)) {
                result[id] = { mp3Url: item.mp3Url || '', wavUrl: item.wavUrl || '' };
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

  // Helper: strip paid 320kbps MP3 & WAV Lossless URLs from public `songs` collection
  toPublicSongPayload(song: Song): Record<string, any> {
    const clean = cleanForFirebase(song);
    const price = typeof clean.price === 'number' ? clean.price : Number(clean.price) || 0;
    if (price > 0) {
      clean.mp3Url = '';
      clean.wavUrl = '';
    }
    return clean;
  },

  // Helper: extract protected master URLs for `song_masters` node
  toSongMasterPayload(song: Song): Record<string, any> {
    return cleanForFirebase({
      id: song.id,
      price: typeof song.price === 'number' ? song.price : Number(song.price) || 0,
      mp3Url: song.mp3Url || '',
      wavUrl: song.wavUrl || '',
      updatedAt: new Date().toISOString(),
    });
  },

  // Fetch protected MP3 320kbps & WAV Lossless links only for authorized songs (purchased / free / admin)
  async fetchAuthorizedSongMasters(
    uid?: string,
    purchasedIds: string[] = [],
    isAdmin = false,
    freeSongIds: string[] = []
  ): Promise<Record<string, { mp3Url?: string; wavUrl?: string }>> {
    const result: Record<string, { mp3Url?: string; wavUrl?: string }> = {};
    if (!uid && freeSongIds.length === 0) return result;

    if (isAdmin && uid) {
      let loadedAll = false;
      try {
        const snap = await get(ref(rtdb, 'song_masters'));
        if (snap.exists() && snap.val()) {
          const val = snap.val();
          Object.entries(val).forEach(([id, item]: [string, any]) => {
            if (item && (item.mp3Url || item.wavUrl)) {
              result[id] = { mp3Url: item.mp3Url || '', wavUrl: item.wavUrl || '' };
            }
          });
          loadedAll = true;
        }
      } catch (e) {}

      if (!loadedAll) {
        try {
          const docsSnap = await getDocs(collection(db, 'song_masters'));
          docsSnap.forEach((d: any) => {
            const val = d.data();
            if (val && (val.mp3Url || val.wavUrl)) {
              result[d.id] = { mp3Url: val.mp3Url || '', wavUrl: val.wavUrl || '' };
            }
          });
        } catch (e) {}
      }
      return result;
    }

    const targetIds = Array.from(new Set([...(purchasedIds || []), ...(freeSongIds || [])])).filter(Boolean);
    if (targetIds.length === 0) return result;

    await Promise.all(
      targetIds.map(async (songId) => {
        try {
          const snap = await get(ref(rtdb, `song_masters/${songId}`));
          if (snap.exists() && snap.val()) {
            const val = snap.val();
            result[songId] = { mp3Url: val.mp3Url || '', wavUrl: val.wavUrl || '' };
            return;
          }
        } catch (e) {}

        try {
          const fsSnap = await getDoc(doc(db, 'song_masters', songId));
          if (fsSnap.exists()) {
            const val = fsSnap.data();
            result[songId] = { mp3Url: val.mp3Url || '', wavUrl: val.wavUrl || '' };
          }
        } catch (e) {}
      })
    );

    return result;
  },

  async fetchSongMasterById(songId: string): Promise<{ mp3Url?: string; wavUrl?: string } | null> {
    if (!songId) return null;
    try {
      const snap = await get(ref(rtdb, `song_masters/${songId}`));
      if (snap.exists() && snap.val()) {
        const val = snap.val();
        return { mp3Url: val.mp3Url || '', wavUrl: val.wavUrl || '' };
      }
    } catch (e) {}
    try {
      const fsSnap = await getDoc(doc(db, 'song_masters', songId));
      if (fsSnap.exists()) {
        const val = fsSnap.data();
        return { mp3Url: val.mp3Url || '', wavUrl: val.wavUrl || '' };
      }
    } catch (e) {}
    return null;
  },

  // Save all songs to Firebase (separates 320/WAV masters from public catalog)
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
          if (!payload.mp3Url && prevMaster?.mp3Url) payload.mp3Url = prevMaster.mp3Url;
          if (!payload.wavUrl && prevMaster?.wavUrl) payload.wavUrl = prevMaster.wavUrl;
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
      await setDoc(doc(db, 'songs', songId), { playCount: newCount }, { merge: true });
    } catch (err) {
      console.warn('Firestore playCount update warning:', err);
    }

    return true;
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
              preferredAudioFormat: val.preferredAudioFormat,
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
    const [rtdbRes, fsRes] = await Promise.allSettled([
      get(ref(rtdb, `members/${uid}`)),
      getDoc(doc(db, 'members', uid)),
    ]);

    const rtdbMember: AppUser | null =
      rtdbRes.status === 'fulfilled' && rtdbRes.value.exists() ? (rtdbRes.value.val() as AppUser) : null;
    const fsMember: AppUser | null =
      fsRes.status === 'fulfilled' && fsRes.value.exists() ? (fsRes.value.data() as AppUser) : null;

    if (!rtdbMember && !fsMember) return null;

    const base = { ...(fsMember || {}), ...(rtdbMember || {}) } as AppUser;
    const rtdbLikes = Array.isArray(rtdbMember?.likedSongIds) ? rtdbMember.likedSongIds : [];
    const fsLikes = Array.isArray(fsMember?.likedSongIds) ? fsMember.likedSongIds : [];
    const mergedLikes = Array.from(new Set([...rtdbLikes, ...fsLikes]));

    const rtdbAlbumLikes = Array.isArray(rtdbMember?.likedAlbumIds) ? rtdbMember.likedAlbumIds : [];
    const fsAlbumLikes = Array.isArray(fsMember?.likedAlbumIds) ? fsMember.likedAlbumIds : [];
    const mergedAlbumLikes = Array.from(new Set([...rtdbAlbumLikes, ...fsAlbumLikes]));

    const rtdbPurchased = Array.isArray(rtdbMember?.purchasedSongIds) ? rtdbMember.purchasedSongIds : [];
    const fsPurchased = Array.isArray(fsMember?.purchasedSongIds) ? fsMember.purchasedSongIds : [];
    const mergedPurchased = Array.from(new Set([...rtdbPurchased, ...fsPurchased]));

    return {
      ...base,
      uid: base.uid || uid,
      purchasedSongIds: mergedPurchased,
      likedSongIds: mergedLikes,
      likedAlbumIds: mergedAlbumLikes,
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

  async fetchDailyCheckIn(uid: string): Promise<DailyCheckInState | null> {
    if (!uid) return null;
    const [rtdbRes, fsUserRes] = await Promise.allSettled([
      get(ref(rtdb, `users/${uid}/daily_checkin`)),
      getDoc(doc(db, 'users', uid)),
    ]);

    const rtdbRaw =
      rtdbRes.status === 'fulfilled' && rtdbRes.value.exists() ? rtdbRes.value.val() : null;
    const fsRaw =
      fsUserRes.status === 'fulfilled' && fsUserRes.value.exists()
        ? fsUserRes.value.data()?.dailyCheckIn || null
        : null;

    const rtdbNorm = normalizeDailyCheckInState(rtdbRaw);
    const fsNorm = normalizeDailyCheckInState(fsRaw);

    if (!rtdbNorm && !fsNorm) return null;
    return mergeDailyCheckInStates(rtdbNorm, fsNorm);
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
      setDoc(
        doc(db, 'users', uid),
        { dailyCheckIn: payload, updatedAt: Date.now() },
        { merge: true }
      ),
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
      await setDoc(doc(db, 'members', uid), cleanForFirebase(payload), { merge: true });
    } catch {
      try {
        await setDoc(
          doc(db, 'members', uid),
          cleanForFirebase({
            lastCheckInDate: payload.lastCheckInDate,
            checkInStreak: payload.checkInStreak,
          }),
          { merge: true }
        );
      } catch {}
    }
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
      await deleteDoc(doc(db, 'members', uid));
      await deleteDoc(doc(db, 'admins', uid));
    } catch (e) {}
  },

  // Playlists Management (100% Firebase RTDB + Firestore + Private User Scoping)
  async fetchPlaylists(uid?: string, isAdmin = false): Promise<Playlist[]> {
    if (!uid && !isAdmin) return [];
    const byId = new Map<string, Playlist>();

    try {
      const targetRef = isAdmin
        ? ref(rtdb, 'playlists')
        : rtdbQuery(ref(rtdb, 'playlists'), orderByChild('userId'), equalTo(uid!));
      const snapshot = await get(targetRef);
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

    try {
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
        ? `Đã đồng bộ & tách bảo mật ${cleanSongs.length} bài hát (320/WAV vào song_masters), ${cleanAlbums.length} album, ${cleanMembers.length} thành viên, ${cleanPlaylists.length} playlists, ${cleanVouchers.length} vouchers lên Firebase!${
            warnings.length > 0 ? ` (Lưu ý: ${warnings.join(' | ')})` : ''
          }`
        : `Lỗi đồng bộ: ${lastError}`,
    };
  },

  // Audio Download Helper for Copyrighted Songs
  async downloadSongAudio(song: Song, format: 'MP3' | 'WAV' = 'MP3'): Promise<{ success: boolean; message: string }> {
    const targetUrl = format === 'WAV' ? (song.wavUrl || song.mp3Url || song.demoUrl) : (song.mp3Url || song.wavUrl || song.demoUrl);
    if (!targetUrl || !targetUrl.trim()) {
      return { success: false, message: 'Bài hát này chưa có link tải chất lượng cao.' };
    }

    const cleanTitle = song.title.replace(/[\\/:*?"<>|]/g, '');
    const cleanArtist = song.artists.replace(/[\\/:*?"<>|]/g, '');
    const ext = format === 'WAV' && song.wavUrl ? 'wav' : 'mp3';
    const fileName = `[XuanKen Music] ${cleanTitle} - ${cleanArtist}.${ext}`;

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
            getDoc(doc(db, 'site_settings', 'global'))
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
  // Audio Format Settings (MP3 / WAV) Sync (Requirement 5)
  // -------------------------------------------------------------
  async fetchAudioSettings(uid?: string): Promise<{ preferredFormat: 'MP3' | 'WAV'; formatMap: Record<string, 'MP3' | 'WAV'>; crossfadeDuration?: number } | null> {
    const key = uid ? `users/${uid}/audio_settings` : 'audio_settings/shared';
    try {
      const snapshot = await get(ref(rtdb, key));
      if (snapshot.exists()) {
        const val = snapshot.val();
        if (val) {
          return {
            preferredFormat: val.preferredFormat === 'WAV' ? 'WAV' : 'MP3',
            formatMap: val.formatMap || {},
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
    preferredFormat: 'MP3' | 'WAV',
    formatMap: Record<string, 'MP3' | 'WAV'>,
    uid?: string,
    crossfadeDuration?: number
  ): Promise<void> {
    const payload: any = {
      preferredFormat,
      formatMap: cleanForFirebase(formatMap) || {},
      crossfadeDuration: crossfadeDuration !== undefined ? crossfadeDuration : 3,
      updatedAt: new Date().toISOString(),
    };
    try {
      const key = uid ? `users/${uid}/audio_settings` : 'audio_settings/shared';
      await set(ref(rtdb, key), payload);
      if (uid) {
        const memberUpdate: any = { preferredAudioFormat: preferredFormat };
        if (crossfadeDuration !== undefined) {
          memberUpdate.crossfadeDuration = crossfadeDuration;
        }
        await update(ref(rtdb, `members/${uid}`), memberUpdate);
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
      await deleteDoc(doc(db, 'exclusive_albums', albumId));
    } catch (e) {}
  },

  async seedDefaultAlbums(): Promise<{ success: boolean; error?: string }> {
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
          list = Object.values(val);
        }
        if (list.length > 0) {
          return list;
        }
      }
    } catch (e) {
      console.warn('Firebase fetchArtistBios notice:', e);
    }

    try {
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

    return DEFAULT_ARTIST_BIOS;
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
            if (list.length > 0) onUpdate(list);
          } else if (!didFallback) {
            didFallback = true;
            this.fetchArtistBios().then(onUpdate).catch(() => {});
          }
        },
        () => {}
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

export const DEFAULT_EXCLUSIVE_ALBUMS: ExclusiveAlbum[] = [
  {
    id: 'alb-xk-01',
    title: 'Album Nhạc Trẻ Hay',
    artist: 'XuanKen Official',
    coverImage: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=600&auto=format&fit=crop&q=80',
    description: 'Tuyển tập những ca khúc nhạc trẻ hay nhất được yêu thích từ XuanKen Music.',
    releaseYear: '2026',
    genre: 'Nhạc Trẻ / V-Pop',
    createdAt: new Date().toISOString(),
    songs: [
      {
        id: 'albsong-01-01',
        albumId: 'alb-xk-01',
        stt: 1,
        title: 'Bản Tình Ca Đầu Tiên',
        artists: 'XuanKen',
        duration: 235,
        audioFormat: 'MP3',
        coverImage: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=600&auto=format&fit=crop&q=80',
        mp3Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/BANTINHCADAUTIEN-XUANKEN.mp3',
        wavUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/BANTINHCADAUTIEN-XUANKEN.mp3',
        demoUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/BANTINHCADAUTIEN-XUANKEN.mp3',
        lrcRaw: '[00:00.00] Bản Tình Ca Đầu Tiên - XuanKen\n[00:15.00] Từng lời ca anh viết cho riêng em...\n[00:30.00] Nguyện yêu em qua bao tháng năm dài...',
        lyrics: [
          { time: 0, text: 'Bản Tình Ca Đầu Tiên - XuanKen' },
          { time: 15, text: 'Từng lời ca anh viết cho riêng em...' },
          { time: 30, text: 'Nguyện yêu em qua bao tháng năm dài...' },
        ],
        playCount: 1520,
      },
      {
        id: 'albsong-01-02',
        albumId: 'alb-xk-01',
        stt: 2,
        title: 'Anh Yêu Em Sai Thời Điểm',
        artists: 'XuanKen',
        duration: 248,
        audioFormat: 'WAV',
        coverImage: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=600&auto=format&fit=crop&q=80',
        mp3Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/ANHYEUEMSAITHOIDIEM-XUANKEN.mp3',
        wavUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/ANHYEUEMSAITHOIDIEM-XUANKEN.mp3',
        demoUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/ANHYEUEMSAITHOIDIEM-XUANKEN.mp3',
        lrcRaw: '[00:00.00] Anh Yêu Em Sai Thời Điểm - XuanKen\n[00:18.00] Gặp nhau đúng người nhưng sai thời điểm...\n[00:36.00] Để giờ đây chỉ còn lại tiếc nuối...',
        lyrics: [
          { time: 0, text: 'Anh Yêu Em Sai Thời Điểm - XuanKen' },
          { time: 18, text: 'Gặp nhau đúng người nhưng sai thời điểm...' },
          { time: 36, text: 'Để giờ đây chỉ còn lại tiếc nuối...' },
        ],
        playCount: 1890,
      },
      {
        id: 'albsong-01-03',
        albumId: 'alb-xk-01',
        stt: 3,
        title: 'Cầu Vồng Khuyết',
        artists: 'XuanKen',
        duration: 230,
        audioFormat: 'MP3',
        coverImage: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=600&auto=format&fit=crop&q=80',
        mp3Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/CAUVONGKHUYET-XUANKEN.mp3',
        wavUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/CAUVONGKHUYET-XUANKEN.mp3',
        demoUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/CAUVONGKHUYET-XUANKEN.mp3',
        lrcRaw: '[00:00.00] Cầu Vồng Khuyết - XuanKen\n[00:16.00] Có ai đã từng nói câu chung tình...\n[00:32.00] Cầu vồng khuyết mang theo nỗi nhớ em...',
        lyrics: [
          { time: 0, text: 'Cầu Vồng Khuyết - XuanKen' },
          { time: 16, text: 'Có ai đã từng nói câu chung tình...' },
          { time: 32, text: 'Cầu vồng khuyết mang theo nỗi nhớ em...' },
        ],
        playCount: 1420,
      },
      {
        id: 'albsong-01-04',
        albumId: 'alb-xk-01',
        stt: 4,
        title: 'Chỉ Còn Nỗi Nhớ',
        artists: 'XuanKen',
        duration: 220,
        audioFormat: 'MP3',
        coverImage: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=600&auto=format&fit=crop&q=80',
        mp3Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/CHICONNOINHO-XUANKEN.mp3',
        wavUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/CHICONNOINHO-XUANKEN.mp3',
        demoUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/CHICONNOINHO-XUANKEN.mp3',
        lrcRaw: '[00:00.00] Chỉ Còn Nỗi Nhớ - XuanKen\n[00:15.00] Đêm buông xuống góc phố vắng tanh...\n[00:30.00] Chỉ còn nỗi nhớ anh dành trọn cho em...',
        lyrics: [
          { time: 0, text: 'Chỉ Còn Nỗi Nhớ - XuanKen' },
          { time: 15, text: 'Đêm buông xuống góc phố vắng tanh...' },
          { time: 30, text: 'Chỉ còn nỗi nhớ anh dành trọn cho em...' },
        ],
        playCount: 1250,
      },
      {
        id: 'albsong-01-05',
        albumId: 'alb-xk-01',
        stt: 5,
        title: 'Có Chút Ngọt Ngào',
        artists: 'XuanKen',
        duration: 210,
        audioFormat: 'MP3',
        coverImage: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=600&auto=format&fit=crop&q=80',
        mp3Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/COCHUTNGOTNGAONAM-XUANKEN.mp3',
        wavUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/COCHUTNGOTNGAONAM-XUANKEN.mp3',
        demoUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/COCHUTNGOTNGAONAM-XUANKEN.mp3',
        lrcRaw: '[00:00.00] Có Chút Ngọt Ngào - XuanKen\n[00:14.00] Có chút ngọt ngào vương trên môi...\n[00:28.00] Khi ta bên nhau ngắm ánh sao trời...',
        lyrics: [
          { time: 0, text: 'Có Chút Ngọt Ngào - XuanKen' },
          { time: 14, text: 'Có chút ngọt ngào vương trên môi...' },
          { time: 28, text: 'Khi ta bên nhau ngắm ánh sao trời...' },
        ],
        playCount: 1680,
      },
      {
        id: 'albsong-01-06',
        albumId: 'alb-xk-01',
        stt: 6,
        title: 'Đến Cuối Vẫn Là Anh',
        artists: 'XuanKen',
        duration: 240,
        audioFormat: 'MP3',
        coverImage: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=600&auto=format&fit=crop&q=80',
        mp3Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/DENCUOIVANLAANH-XUANKEN.mp3',
        wavUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/DENCUOIVANLAANH-XUANKEN.mp3',
        demoUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/DENCUOIVANLAANH-XUANKEN.mp3',
        lrcRaw: '[00:00.00] Đến Cuối Vẫn Là Anh - XuanKen\n[00:15.00] Đi qua giông bão cuộc đời này...\n[00:30.00] Người bên em đến cuối vẫn là anh...',
        lyrics: [
          { time: 0, text: 'Đến Cuối Vẫn Là Anh - XuanKen' },
          { time: 15, text: 'Đi qua giông bão cuộc đời này...' },
          { time: 30, text: 'Người bên em đến cuối vẫn là anh...' },
        ],
        playCount: 1730,
      },
      {
        id: 'albsong-01-07',
        albumId: 'alb-xk-01',
        stt: 7,
        title: 'Đơn Giản Anh Yêu Em',
        artists: 'XuanKen',
        duration: 215,
        audioFormat: 'MP3',
        coverImage: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=600&auto=format&fit=crop&q=80',
        mp3Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/DONGIANANHYEUEM-XUANKEN.mp3',
        wavUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/DONGIANANHYEUEM-XUANKEN.mp3',
        demoUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/DONGIANANHYEUEM-XUANKEN.mp3',
        lrcRaw: '[00:00.00] Đơn Giản Anh Yêu Em - XuanKen\n[00:16.00] Đơn giản vì anh yêu em rất nhiều...\n[00:32.00] Tình yêu chân thành không cần đắn đo...',
        lyrics: [
          { time: 0, text: 'Đơn Giản Anh Yêu Em - XuanKen' },
          { time: 16, text: 'Đơn giản vì anh yêu em rất nhiều...' },
          { time: 32, text: 'Tình yêu chân thành không cần đắn đo...' },
        ],
        playCount: 2100,
      },
      {
        id: 'albsong-01-08',
        albumId: 'alb-xk-01',
        stt: 8,
        title: 'Ngồi Bên Em',
        artists: 'XuanKen',
        duration: 225,
        audioFormat: 'MP3',
        coverImage: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=600&auto=format&fit=crop&q=80',
        mp3Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/NGOIBENEM-XUANKEN.mp3',
        wavUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/NGOIBENEM-XUANKEN.mp3',
        demoUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/NGOIBENEM-XUANKEN.mp3',
        lrcRaw: '[00:00.00] Ngồi Bên Em - XuanKen\n[00:15.00] Ngồi bên em dưới chiều hoàng hôn ấm...\n[00:30.00] Nắm chặt tay nhau không rời xa...',
        lyrics: [
          { time: 0, text: 'Ngồi Bên Em - XuanKen' },
          { time: 15, text: 'Ngồi bên em dưới chiều hoàng hôn ấm...' },
          { time: 30, text: 'Nắm chặt tay nhau không rời xa...' },
        ],
        playCount: 1450,
      },
      {
        id: 'albsong-01-09',
        albumId: 'alb-xk-01',
        stt: 9,
        title: 'Từng Là Thanh Xuân Của Nhau',
        artists: 'XuanKen',
        duration: 245,
        audioFormat: 'MP3',
        coverImage: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=600&auto=format&fit=crop&q=80',
        mp3Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/TUNGLATHANHXUANCUANHAU-XUANKEN.mp3',
        wavUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/TUNGLATHANHXUANCUANHAU-XUANKEN.mp3',
        demoUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/TUNGLATHANHXUANCUANHAU-XUANKEN.mp3',
        lrcRaw: '[00:00.00] Từng Là Thanh Xuân Của Nhau - XuanKen\n[00:18.00] Chúng ta từng là thanh xuân tuyệt đẹp...\n[00:36.00] Kỷ niệm ấy mãi khắc sâu trong tim...',
        lyrics: [
          { time: 0, text: 'Từng Là Thanh Xuân Của Nhau - XuanKen' },
          { time: 18, text: 'Chúng ta từng là thanh xuân tuyệt đẹp...' },
          { time: 36, text: 'Kỷ niệm ấy mãi khắc sâu trong tim...' },
        ],
        playCount: 2340,
      },
      {
        id: 'albsong-01-10',
        albumId: 'alb-xk-01',
        stt: 10,
        title: 'Yêu Là Phải Vui',
        artists: 'XuanKen',
        duration: 200,
        audioFormat: 'MP3',
        coverImage: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=600&auto=format&fit=crop&q=80',
        mp3Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/YEULAPHAIZUI-XUANKEN.mp3',
        wavUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/YEULAPHAIZUI-XUANKEN.mp3',
        demoUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/YEULAPHAIZUI-XUANKEN.mp3',
        lrcRaw: '[00:00.00] Yêu Là Phải Vui - XuanKen\n[00:14.00] Yêu là phải vui cùng cười thật tươi nhé...\n[00:28.00] Cuộc đời ngắn lắm buồn phiền làm chi...',
        lyrics: [
          { time: 0, text: 'Yêu Là Phải Vui - XuanKen' },
          { time: 14, text: 'Yêu là phải vui cùng cười thật tươi nhé...' },
          { time: 28, text: 'Cuộc đời ngắn lắm buồn phiền làm chi...' },
        ],
        playCount: 1980,
      },
    ],
  },
  {
    id: 'alb-xk-02',
    title: 'Acoustic Healing V-Pop 2026',
    artist: 'Nhiều Nghệ Sĩ',
    coverImage: 'https://images.unsplash.com/photo-1445985543469-221a5a449231?w=600&auto=format&fit=crop&q=80',
    description: 'Tuyển tập những thanh âm mộc mạc của tiếng đàn guitar gỗ, xoa dịu tâm hồn bạn mỗi đêm muộn.',
    releaseYear: '2026',
    genre: 'Acoustic / Indie',
    createdAt: new Date().toISOString(),
    songs: [
      {
        id: 'albsong-02-01',
        albumId: 'alb-xk-02',
        stt: 1,
        title: 'Chạm Khẽ Tim Anh',
        artists: 'Quốc Bảo (Acoustic Version)',
        duration: 210,
        audioFormat: 'MP3',
        coverImage: 'https://images.unsplash.com/photo-1445985543469-221a5a449231?w=600&auto=format&fit=crop&q=80',
        mp3Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/COCHUTNGOTNGAONAM-XUANKEN.mp3',
        wavUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/COCHUTNGOTNGAONAM-XUANKEN.mp3',
        demoUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/COCHUTNGOTNGAONAM-XUANKEN.mp3',
        lrcRaw: '[00:00.00] Chạm Khẽ Tim Anh - Acoustic Version\n[00:15.00] Từng nốt nhạc buông lơi trong chiều vắng...\n[00:30.00] Em có nghe thấy tiếng con tim anh...',
        lyrics: [
          { time: 0, text: 'Chạm Khẽ Tim Anh - Acoustic Version' },
          { time: 15, text: 'Từng nốt nhạc buông lơi trong chiều vắng...' },
          { time: 30, text: 'Em có nghe thấy tiếng con tim anh...' },
        ],
        playCount: 430,
      },
      {
        id: 'albsong-02-02',
        albumId: 'alb-xk-02',
        stt: 2,
        title: 'Đêm Ngắm Sao',
        artists: 'Thanh Trúc Guitar',
        duration: 225,
        audioFormat: 'WAV',
        coverImage: 'https://images.unsplash.com/photo-1445985543469-221a5a449231?w=600&auto=format&fit=crop&q=80',
        mp3Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/NGOIBENEM-XUANKEN.mp3',
        wavUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/NGOIBENEM-XUANKEN.mp3',
        demoUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/NGOIBENEM-XUANKEN.mp3',
        lrcRaw: '[00:00.00] Đêm Ngắm Sao - Thanh Trúc Guitar\n[00:20.00] Đêm nay trăng thanh gió mát ngàn trùng...',
        lyrics: [
          { time: 0, text: 'Đêm Ngắm Sao - Thanh Trúc Guitar' },
          { time: 20, text: 'Đêm nay trăng thanh gió mát ngàn trùng...' },
        ],
        playCount: 610,
      },
    ],
  },
  {
    id: 'alb-xk-03',
    title: 'Remix Bass House Nonstop',
    artist: 'XuanKen & DJ Hoàng',
    coverImage: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=600&auto=format&fit=crop&q=80',
    description: 'Bass đập căng cực, quẩy tung nóc với những bản phối độc quyền chỉ có tại album XuanKen Music.',
    releaseYear: '2026',
    genre: 'Vinahouse / EDM',
    createdAt: new Date().toISOString(),
    songs: [
      {
        id: 'albsong-03-01',
        albumId: 'alb-xk-03',
        stt: 1,
        title: 'Vũ Điệu Ánh Sáng (EDM Mix)',
        artists: 'DJ Hoàng ft. XuanKen',
        duration: 200,
        audioFormat: 'MP3',
        coverImage: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=600&auto=format&fit=crop&q=80',
        mp3Url: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/YEULAPHAIZUI-XUANKEN.mp3',
        wavUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/YEULAPHAIZUI-XUANKEN.mp3',
        demoUrl: 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/YEULAPHAIZUI-XUANKEN.mp3',
        lrcRaw: '[00:00.00] Vũ Điệu Ánh Sáng (EDM Mix)\n[00:15.00] Put your hands up in the air!\n[00:30.00] 3 2 1 Drop!',
        lyrics: [
          { time: 0, text: 'Vũ Điệu Ánh Sáng (EDM Mix)' },
          { time: 15, text: 'Put your hands up in the air!' },
          { time: 30, text: '3 2 1 Drop!' },
        ],
        playCount: 1540,
      },
    ],
  },
];

export const DEFAULT_ARTIST_BIOS: ArtistBio[] = [
  {
    id: 'art-xk-01',
    name: 'XuanKen',
    realName: 'Nguyễn Xuân Kiên',
    avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=600&auto=format&fit=crop&q=80',
    bannerUrl: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=1600&auto=format&fit=crop&q=80',
    birthDate: '12/08/1998',
    hometown: 'Hà Nội',
    genres: ['V-Pop', 'Pop Ballad', 'R&B', 'EDM'],
    debutYear: '2019',
    isVerified: true,
    bio: 'XuanKen là nghệ sĩ kiêm nhà sản xuất âm nhạc trẻ tài năng và là người sáng lập nền tảng nghe nhạc trực tuyến XuanKen Music. Mang phong cách sáng tác lãng mạn, giàu cảm xúc với những câu chuyện tình yêu gần gũi, âm nhạc của XuanKen là sự giao thoa mượt mà giữa Pop Ballad ấm áp và chất liệu điện tử thời thượng.',
    achievements: [
      'Sáng lập nền tảng âm nhạc XuanKen Music',
      'Hơn 50.000.000+ lượt stream trên các nền tảng trực tuyến',
      'Nhiều ca khúc nằm trong Top 10 Bảng Xếp Hạng Âm Nhạc Trực Tuyến',
    ],
    socialLinks: {
      youtube: 'https://youtube.com',
      facebook: 'https://facebook.com',
      tiktok: 'https://tiktok.com',
    },
  },
  {
    id: 'art-sontung-02',
    name: 'Sơn Tùng M-TP',
    realName: 'Nguyễn Thanh Tùng',
    avatarUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=600&auto=format&fit=crop&q=80',
    bannerUrl: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=1600&auto=format&fit=crop&q=80',
    birthDate: '05/07/1994',
    hometown: 'Thái Bình',
    genres: ['V-Pop', 'R&B', 'Hip Hop', 'EDM'],
    debutYear: '2012',
    isVerified: true,
    bio: 'Sơn Tùng M-TP là một trong những nghệ sĩ giải trí hàng đầu và có tầm ảnh hưởng lớn nhất Việt Nam. Với tư duy âm nhạc tiên phong, phong cách thời trang ấn tượng và khả năng làm chủ sân khấu quốc tế, anh đã liên tục phá vỡ mọi kỷ lục nghe nhìn với chuỗi siêu hit như Cơn Mưa Ngang Qua, Lạc Trôi, Hãy Trao Cho Anh, Chúng Ta Của Hiện Tại, Đừng Làm Trái Tim Anh Đau.',
    achievements: [
      'Nghệ sĩ Đông Nam Á xuất sắc nhất tại giải thưởng quốc tế MTV EMA 2015',
      'Kênh cá nhân đầu tiên của V-Pop nhận Nút Kim Cương YouTube (10M subscribers)',
      'Ca khúc V-Pop đầu tiên lọt Top 1 Trending Toàn Cầu trên YouTube',
      'Nhiều giải thưởng Cống Hiến, Làn Sóng Xanh, WebTVAsia Awards',
    ],
    socialLinks: {
      youtube: 'https://youtube.com',
      facebook: 'https://facebook.com',
      instagram: 'https://instagram.com',
    },
  },
  {
    id: 'art-justatee-03',
    name: 'JustaTee',
    realName: 'Nguyễn Thanh Tuấn',
    avatarUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=600&auto=format&fit=crop&q=80',
    bannerUrl: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=1600&auto=format&fit=crop&q=80',
    birthDate: '01/11/1990',
    hometown: 'Hà Nội',
    genres: ['R&B', 'Hip Hop', 'Melodic Rap', 'Pop'],
    debutYear: '2008',
    isVerified: true,
    bio: 'Được tôn vinh là "Ông hoàng Giai điệu R&B" của âm nhạc Việt Nam, JustaTee là thành viên nòng cốt của SpaceSpeakers. Với khả năng viết vocal melody đỉnh cao cùng lối hòa âm tinh tế, anh đã định hình phong cách R&B hiện đại tại Việt Nam qua các tác phẩm huyền thoại như Forever Alone, Thằng Điên, Đã Lỡ Yêu Em Nhiều, và là giám khảo công tâm các mùa Rap Việt.',
    achievements: [
      'Giám khảo chính & Cố vấn sản xuất Rap Việt các mùa 1, 2, 3',
      'Thành viên cốt cán nhóm SpaceSpeakers đình đám',
      'Giải Làn Sóng Xanh: Ca khúc của năm, Hòa âm phối khí xuất sắc',
    ],
    socialLinks: {
      youtube: 'https://youtube.com',
      facebook: 'https://facebook.com',
    },
  },
  {
    id: 'art-denvau-04',
    name: 'Đen Vâu',
    realName: 'Nguyễn Đức Cường',
    avatarUrl: 'https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?w=600&auto=format&fit=crop&q=80',
    bannerUrl: 'https://images.unsplash.com/photo-1465847899084-d164df4dedc6?w=1600&auto=format&fit=crop&q=80',
    birthDate: '13/05/1989',
    hometown: 'Quảng Ninh',
    genres: ['Hip Hop', 'Rap', 'Acoustic Rap', 'Indie'],
    debutYear: '2014',
    isVerified: true,
    bio: 'Đen Vâu là nghệ sĩ rap được mến mộ nhất Việt Nam nhờ ca từ mộc mạc, triết lý sâu sắc và sự chân thành lay động lòng người. Từ một công nhân dọn rác tại vịnh Hạ Long, Đen đã tạo nên kỳ tích âm nhạc với loạt bản rap đi vào lòng hàng triệu khán giả như Đi Về Nhà, Trốn Tìm, Bài Này Chill Phết, Mang Tiền Về Cho Mẹ, Nấu Ăn Cho Em.',
    achievements: [
      'Nghệ sĩ giữ kỷ lục nhiều MV đạt Top 1 Trending YouTube nhất Việt Nam (16+ MV)',
      'Gương mặt trẻ Việt Nam tiêu biểu năm 2023',
      'Giải thưởng Cống Hiến: Ca sĩ của năm, MV của năm',
      'Tài trợ hàng ngàn bữa ăn và dự án nuôi em tại các điểm trường vùng cao',
    ],
    socialLinks: {
      youtube: 'https://youtube.com',
      facebook: 'https://facebook.com',
    },
  },
  {
    id: 'art-vu-05',
    name: 'Vũ.',
    realName: 'Hoàng Thái Vũ',
    avatarUrl: 'https://images.unsplash.com/photo-1492562080023-ab3db95bfbce?w=600&auto=format&fit=crop&q=80',
    bannerUrl: 'https://images.unsplash.com/photo-1459749411175-04bf5292ceea?w=1600&auto=format&fit=crop&q=80',
    birthDate: '03/10/1995',
    hometown: 'Hà Nội',
    genres: ['Indie Pop', 'Acoustic', 'Ballad'],
    debutYear: '2016',
    isVerified: true,
    bio: 'Được công chúng ưu ái gọi bằng danh xưng "Hoàng tử Indie Việt", Vũ. chinh phục người nghe bằng giọng hát mộc mạc, trầm ấm cùng những sáng tác mang nỗi buồn dịu dàng, hoài niệm. Những tác phẩm tiêu biểu gồm Lạ Lùng, Bước Qua Mùa Cô Đơn, Bước Qua Nhau, Đông Kiếm Em đã trở thành thanh xuân của cả một thế hệ.',
    achievements: [
      'Live concert tour "Một Vạn Năm" và "Bảo Tàng Của Nuối Tiếc" cháy vé kỷ lục tại Hà Nội & TP.HCM',
      'Đề cử giải thưởng Âm nhạc Cống Hiến',
      'Nghệ sĩ Indie có lượng stream dẫn đầu trên Spotify Việt Nam',
    ],
    socialLinks: {
      youtube: 'https://youtube.com',
      facebook: 'https://facebook.com',
    },
  },
  {
    id: 'art-soobin-06',
    name: 'Soobin',
    realName: 'Nguyễn Hoàng Sơn',
    avatarUrl: 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=600&auto=format&fit=crop&q=80',
    bannerUrl: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=1600&auto=format&fit=crop&q=80',
    birthDate: '10/09/1992',
    hometown: 'Hà Nội',
    genres: ['R&B', 'Pop Ballad', 'Dân gian đương đại', 'Hip Hop'],
    debutYear: '2014',
    isVerified: true,
    bio: 'Soobin là nghệ sĩ toàn năng bậc nhất thế hệ mới với nền tảng âm nhạc truyền thống lẫn hiện đại vững chắc. Sinh ra trong gia đình nghệ thuật, anh thông thạo đàn bầu, piano và sở hữu chất giọng R&B mượt mà hiếm có. Tên tuổi của Soobin gắn liền với Phía Sau Một Cô Gái, Tháng Năm, Xin Đừng Lặng Im, Giá Như và những màn trình diễn bùng nổ tại Anh Trai Vượt Ngàn Chông Gai.',
    achievements: [
      'Nghệ sĩ tỏa sáng tại Anh Trai Vượt Ngàn Chông Gai 2024',
      'Giải thưởng Ngôi sao Châu Á tại Korean Culture & Entertainment Awards',
      'Á quân The Remix - Hòa âm ánh sáng 2016',
    ],
    socialLinks: {
      youtube: 'https://youtube.com',
      facebook: 'https://facebook.com',
    },
  },
  {
    id: 'art-hoangthuylinh-07',
    name: 'Hoàng Thùy Linh',
    realName: 'Hoàng Thùy Linh',
    avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=600&auto=format&fit=crop&q=80',
    bannerUrl: 'https://images.unsplash.com/photo-1516450360452-9312f5e86fc7?w=1600&auto=format&fit=crop&q=80',
    birthDate: '11/08/1988',
    hometown: 'Hà Nội',
    genres: ['World Music', 'Electro-pop', 'Dân gian đương đại'],
    debutYear: '2007',
    isVerified: true,
    bio: 'Hoàng Thùy Linh là nữ nghệ sĩ tiên phong đưa văn hóa dân gian truyền thống Việt Nam thăng hoa trên nền âm nhạc điện tử hiện đại thế giới. Hai album để đời "Hoàng" và "LINK" đã đưa tên tuổi cô vươn tầm quốc tế, trong đó "See Tình" trở thành cơn sốt viral toàn cầu được đông đảo nghệ sĩ và khán giả quốc tế yêu thích.',
    achievements: [
      'Hiện tượng âm nhạc toàn cầu với siêu hit "See Tình" (hàng tỷ lượt xem và chia sẻ quốc tế)',
      'Thắng 4 hạng mục lớn tại Giải Cống Hiến: Ca sĩ của năm, Album của năm, Bài hát của năm, MV của năm',
      'Giải thưởng Làn Sóng Xanh và Mai Vàng xuất sắc',
    ],
    socialLinks: {
      youtube: 'https://youtube.com',
      facebook: 'https://facebook.com',
    },
  },
  {
    id: 'art-amee-08',
    name: 'Amee',
    realName: 'Trần Huyền My',
    avatarUrl: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=600&auto=format&fit=crop&q=80',
    bannerUrl: 'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=1600&auto=format&fit=crop&q=80',
    birthDate: '23/03/2000',
    hometown: 'Hà Nội',
    genres: ['Teen Pop', 'V-Pop', 'R&B'],
    debutYear: '2019',
    isVerified: true,
    bio: 'Amee được mệnh danh là "Công chúa Pop" ngọt ngào của thế hệ Gen Z Việt Nam. Với phong cách trẻ trung, giọng hát trong veo và hình ảnh tràn đầy năng lượng tích cực, Amee ghi dấu ấn với hàng loạt bản hit quốc dân như Anh Nhà Ở Đâu Thế?, Đen Đá Không Đường, Trời Giấu Trời Mang Đi, Ưng Quá Chừng, Mộng Meo.',
    achievements: [
      'Nghệ sĩ mới xuất sắc nhất Việt Nam tại MAMA (Mnet Asian Music Awards) 2020',
      'Nghệ sĩ mới của năm tại Giải thưởng Âm nhạc Cống Hiến',
      'Top 1 Album iTunes Việt Nam với album đầu tay dreAMEE',
    ],
    socialLinks: {
      youtube: 'https://youtube.com',
      facebook: 'https://facebook.com',
    },
  },
  {
    id: 'art-jack-09',
    name: 'Jack (J97)',
    realName: 'Trịnh Trần Phương Tuấn',
    avatarUrl: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=600&auto=format&fit=crop&q=80',
    bannerUrl: 'https://images.unsplash.com/photo-1501386761578-eac5c94b800a?w=1600&auto=format&fit=crop&q=80',
    birthDate: '12/04/1997',
    hometown: 'Bến Tre',
    genres: ['V-Pop', 'Pop', 'Âm hưởng Dân ca Miền Tây'],
    debutYear: '2019',
    isVerified: true,
    bio: 'Jack (J97) là ca sĩ, nhạc sĩ sở hữu phong cách sáng tác độc đáo kết hợp giai điệu dân ca miền Tây sông nước và tiết tấu hiện đại. Anh đã lập hàng loạt kỷ lục vô tiền khoáng hậu tại V-Pop với những siêu phẩm như Hồng Nhan, Bạc Phận, Sóng Gió, Hoa Hải Đường, Đom Đóm.',
    achievements: [
      'Nghệ sĩ Đông Nam Á xuất sắc nhất tại MTV EMA 2020',
      'Giải Mai Vàng - Nam ca sĩ hát nhạc nhẹ được yêu thích nhất',
      'Nhiều MV đạt 100M - 400M views nhanh nhất lịch sử V-Pop',
    ],
    socialLinks: {
      youtube: 'https://youtube.com',
      facebook: 'https://facebook.com',
    },
  },
];


