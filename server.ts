/// <reference types="node" />
import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Readable } from 'node:stream';
import {
  calculateDailyCheckInReward,
  getUpcomingHolidays,
  getVietnamDateParts,
  getYesterdayVietnamKey,
} from './src/utils/vietnamHolidays.ts';
import {
  buildAndroidIntentUrl,
  buildSongAppDeepLink,
  buildSongPermalinkPath,
  buildSongSlug,
  DEFAULT_ANDROID_PACKAGE,
  DEFAULT_APP_CUSTOM_SCHEME,
  extractSongIdentifierFromInput,
  getSongShareCode,
  matchesSongPermalinkIdentifier,
  parseSongPermalinkPath,
  sanitizeAppCustomScheme,
} from './src/utils/songPermalink.ts';
import {
  isSongInScheduledFreeListen,
  normalizeTimestampMs,
} from './src/utils/freeListenUtils.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const IS_VERCEL = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);

const FIREBASE_API_KEY =
  process.env.FIREBASE_API_KEY || 'AIzaSyCELRyno2Oa7j-ZaPL9A-kRLnsqGv9bqbc';
const RTDB_URL =
  process.env.FIREBASE_DATABASE_URL ||
  'https://newmusic-5625b-default-rtdb.asia-southeast1.firebasedatabase.app';

const PRIMARY_ADMIN_EMAILS = [
  'admin@xuanken.vn',
  'phamthikimthanh.qy@gmail.com',
];

const DATA_DIR = IS_VERCEL
  ? '/tmp/xuanken-data'
  : path.resolve(process.cwd(), 'data');
const KEYS_FILE = path.join(DATA_DIR, 'api-keys.json');

interface ApiKeyRecord {
  id: string;
  name: string;
  key: string;
  keyHash: string;
  keyPreview: string;
  isActive: boolean;
  createdAt: string;
  createdBy: string;
  lastUsedAt: string | null;
  usageCount: number;
}

interface RawSong {
  id?: string;
  stt?: number;
  title?: string;
  artists?: string;
  album?: string;
  duration?: number;
  coverGradient?: string;
  coverImage?: string;
  releaseDate?: string;
  composer?: string;
  genre?: string;
  provider?: string;
  plays?: string;
  playCount?: number;
  likesCount?: number;
  lyrics?: Array<{ time: number; text: string }>;
  lrcRaw?: string;
  lrcUrl?: string;
  audioFormat?: string;
  price?: number | string;
  demoUrl?: string;
  mp3_128Url?: string;
  mp3Url?: string;
  wavUrl?: string;
  isAlbumTrack?: boolean;
  albumId?: string;
  shareId?: string;
  freeListenStartAt?: number | string | null;
  freeListenEndAt?: number | string | null;
  freeListenMp3_128Url?: string;
  freeListenMp3Url?: string;
}

interface AppDeepLinkConfig {
  appCustomScheme: string;
  androidPackageName: string;
  androidSha256: string;
  iosBundleId: string;
  autoOpenMobileApp: boolean;
}

const requestRuntimeStore = new AsyncLocalStorage<{
  baseUrl: string;
  deepLinkConfig: AppDeepLinkConfig;
}>();

function extractAppDeepLinkConfig(settings?: Record<string, unknown> | null): AppDeepLinkConfig {
  const raw = settings && typeof settings === 'object' ? settings : {};
  return {
    appCustomScheme: sanitizeAppCustomScheme(
      typeof raw.appCustomScheme === 'string' ? raw.appCustomScheme : DEFAULT_APP_CUSTOM_SCHEME
    ),
    androidPackageName:
      typeof raw.androidPackageName === 'string' ? raw.androidPackageName.trim() : '',
    androidSha256:
      typeof raw.androidSha256 === 'string' ? raw.androidSha256.trim() : '',
    iosBundleId:
      typeof raw.iosBundleId === 'string' ? raw.iosBundleId.trim() : '',
    autoOpenMobileApp:
      typeof raw.autoOpenMobileApp === 'boolean' ? raw.autoOpenMobileApp : true,
  };
}

function buildSongPermalinkMeta(song: {
  id: string;
  title?: string | null;
  artists?: string | null;
  shareId?: string | null;
}) {
  const ctx = requestRuntimeStore.getStore();
  const shareId = getSongShareCode(song.id, song.shareId);
  const slug = buildSongSlug(song.title, song.artists);
  const sharePath = buildSongPermalinkPath({
    id: song.id,
    title: song.title,
    artists: song.artists,
    shareId,
  });
  const baseUrl = ctx?.baseUrl || '';
  const shareUrl = baseUrl ? `${baseUrl}${sharePath}` : sharePath;
  const scheme = ctx?.deepLinkConfig?.appCustomScheme || DEFAULT_APP_CUSTOM_SCHEME;
  const appDeepLink = buildSongAppDeepLink(
    { id: song.id, title: song.title, artists: song.artists, shareId },
    scheme
  );
  return {
    shareId,
    slug,
    sharePath,
    shareUrl,
    appDeepLink,
  };
}

function escapeHtmlAttr(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

type AudioFormat = '128' | '320';

function normalizeAudioFormat(val?: unknown): AudioFormat {
  if (typeof val !== 'string') return '128';
  const upper = val.trim().toUpperCase();
  if (upper === '320' || upper === '320KBPS' || upper === 'WAV' || upper === 'LOSSLESS') {
    return '320';
  }
  return '128';
}

interface MemberRecord {
  uid: string;
  email: string;
  displayName?: string;
  avatarUrl?: string;
  balance?: number;
  purchasedSongIds?: string[];
  likedSongIds?: string[];
  likedAlbumIds?: string[];
  blockedSongIds?: string[];
  followedArtists?: string[];
  usedVoucherCodes?: string[];
  theme?: string;
  crossfadeDuration?: number;
  preferredAudioFormat?: AudioFormat | 'MP3' | 'WAV';
  role?: 'admin' | 'user';
  lastCheckInDate?: string;
  checkInStreak?: number;
  createdAt?: string;
}

interface SongMasterRecord {
  id?: string;
  price?: number;
  mp3_128Url?: string;
  mp3Url?: string;
  wavUrl?: string;
  updatedAt?: string;
}

interface UserContext {
  uid: string;
  email: string;
  displayName: string;
  idToken: string;
  isAdmin: boolean;
  balance: number;
  purchasedSongIds: string[];
  likedSongIds: string[];
  likedAlbumIds: string[];
  blockedSongIds: string[];
  followedArtists: string[];
  usedVoucherCodes: string[];
  theme: string;
  crossfadeDuration: number;
  preferredAudioFormat: AudioFormat;
  member: MemberRecord | null;
}

interface AuthenticatedApiRequest extends Request {
  apiKeyMeta?: {
    id: string;
    name: string;
    usageCount: number;
  };
  adminUser?: {
    uid: string;
    email: string;
  };
  userContext?: UserContext;
}

// =====================================================================
// API KEY STORAGE & HASH HELPERS
// =====================================================================
function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function maskKey(rawKey: string): string {
  if (rawKey.length <= 12) {
    return `${rawKey.slice(0, 4)}••••${rawKey.slice(-2)}`;
  }
  return `${rawKey.slice(0, 10)}••••${rawKey.slice(-4)}`;
}

function generateApiKey(): string {
  return `xk_live_${crypto.randomBytes(18).toString('hex')}`;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadLocalApiKeys(): ApiKeyRecord[] {
  try {
    ensureDataDir();
    if (!fs.existsSync(KEYS_FILE)) {
      return [];
    }
    const raw = fs.readFileSync(KEYS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error('[API Keys] Failed to read local keys file:', err);
    return [];
  }
}

function saveLocalApiKeys(keys: ApiKeyRecord[]): void {
  try {
    ensureDataDir();
    fs.writeFileSync(KEYS_FILE, JSON.stringify(keys, null, 2), 'utf-8');
  } catch (err) {
    console.error('[API Keys] Failed to write local keys file:', err);
  }
}

let apiKeysCache: ApiKeyRecord[] = loadLocalApiKeys();
let persistTimer: NodeJS.Timeout | null = null;

function scheduleKeysPersist(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    saveLocalApiKeys(apiKeysCache);
  }, 1500);
}

// Optional env-based keys (comma-separated) if configured by owner
function getEnvApiKeyHashes(): Map<string, ApiKeyRecord> {
  const map = new Map<string, ApiKeyRecord>();
  const raw = process.env.PUBLIC_API_KEYS || '';
  if (!raw.trim()) return map;
  raw
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)
    .forEach((k, idx) => {
      const hash = sha256(k);
      map.set(hash, {
        id: `env-key-${idx + 1}`,
        name: `Environment Key #${idx + 1}`,
        key: k,
        keyHash: hash,
        keyPreview: maskKey(k),
        isActive: true,
        createdAt: new Date().toISOString(),
        createdBy: 'env',
        lastUsedAt: null,
        usageCount: 0,
      });
    });
  return map;
}

// =====================================================================
// FIREBASE REST & IDENTITY TOOLKIT HELPERS
// =====================================================================
async function fetchRtdbJson<T = unknown>(
  nodePath: string,
  authToken?: string,
  extraParams?: Record<string, string>
): Promise<{ ok: boolean; status: number; data: T | null }> {
  try {
    const cleanPath = nodePath.replace(/^\/+/, '');
    const params = new URLSearchParams();
    if (authToken) {
      params.set('auth', authToken);
    }
    if (extraParams) {
      for (const [k, v] of Object.entries(extraParams)) {
        params.set(k, v);
      }
    }
    const qs = params.toString();
    const url = `${RTDB_URL}/${cleanPath}.json${qs ? `?${qs}` : ''}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return { ok: false, status: res.status, data: null };
    }
    const data = (await res.json()) as T | null;
    return { ok: true, status: res.status, data };
  } catch (err) {
    console.warn(`[RTDB] Failed to fetch ${nodePath}:`, err);
    return { ok: false, status: 500, data: null };
  }
}

async function writeRtdbJson(
  nodePath: string,
  payload: unknown,
  authToken?: string,
  method: 'PUT' | 'PATCH' | 'DELETE' = 'PUT'
): Promise<boolean> {
  try {
    const cleanPath = nodePath.replace(/^\/+/, '');
    const query = authToken ? `?auth=${encodeURIComponent(authToken)}` : '';
    const url = `${RTDB_URL}/${cleanPath}.json${query}`;
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: method === 'DELETE' ? undefined : JSON.stringify(payload),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.warn(`[RTDB] ${method} ${nodePath} returned ${res.status}:`, errText);
    }
    return res.ok;
  } catch (err) {
    console.warn(`[RTDB] Failed to ${method} ${nodePath}:`, err);
    return false;
  }
}

async function verifyFirebaseIdToken(
  idToken: string
): Promise<{ uid: string; email: string; displayName?: string } | null> {
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      users?: Array<{ localId?: string; email?: string; displayName?: string }>;
    };
    const user = json?.users?.[0];
    if (!user?.localId) return null;
    return {
      uid: user.localId,
      email: (user.email || '').toLowerCase().trim(),
      displayName: user.displayName || undefined,
    };
  } catch {
    return null;
  }
}

async function signInFirebaseEmail(email: string, password: string) {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FIREBASE_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    }
  );
  const json = (await res.json()) as any;
  if (!res.ok) {
    const fbMsg = String(json?.error?.message || '');
    let error = 'Đăng nhập thất bại. Vui lòng kiểm tra email và mật khẩu.';
    if (fbMsg.includes('INVALID_LOGIN_CREDENTIALS') || fbMsg.includes('INVALID_PASSWORD') || fbMsg.includes('EMAIL_NOT_FOUND')) {
      error = 'Email hoặc mật khẩu không chính xác.';
    } else if (fbMsg.includes('TOO_MANY_ATTEMPTS_TRY_LATER')) {
      error = 'Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau.';
    } else if (fbMsg.includes('USER_DISABLED')) {
      error = 'Tài khoản này đã bị vô hiệu hóa.';
    }
    return { ok: false as const, status: 401, error, code: fbMsg || 'AUTH_FAILED' };
  }
  return {
    ok: true as const,
    uid: String(json.localId),
    email: String(json.email || email).toLowerCase().trim(),
    displayName: String(json.displayName || ''),
    idToken: String(json.idToken),
    refreshToken: String(json.refreshToken),
    expiresIn: Number(json.expiresIn || 3600),
  };
}

async function refreshFirebaseToken(refreshToken: string) {
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
  const res = await fetch(
    `https://securetoken.googleapis.com/v1/token?key=${FIREBASE_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    }
  );
  const json = (await res.json()) as any;
  if (!res.ok || !json?.id_token) {
    return {
      ok: false as const,
      status: 401,
      error: 'Refresh token không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.',
    };
  }
  return {
    ok: true as const,
    idToken: String(json.id_token),
    refreshToken: String(json.refresh_token || refreshToken),
    expiresIn: Number(json.expires_in || 3600),
    uid: String(json.user_id || ''),
  };
}

async function checkIsFirebaseAdmin(
  uid: string,
  email: string,
  idToken: string
): Promise<boolean> {
  if (PRIMARY_ADMIN_EMAILS.some((e) => e.toLowerCase() === email.toLowerCase())) {
    return true;
  }
  const adminNode = await fetchRtdbJson<unknown>(`admins/${uid}`, idToken);
  if (adminNode.ok && adminNode.data) {
    return true;
  }
  const memberNode = await fetchRtdbJson<{ role?: string }>(`members/${uid}`, idToken);
  if (memberNode.ok && memberNode.data?.role === 'admin') {
    return true;
  }
  return false;
}

async function loadOrInitUserContext(
  uid: string,
  email: string,
  idToken: string,
  fallbackDisplayName?: string
): Promise<UserContext> {
  const [memberRes, entitlementsRes, adminNodeRes] = await Promise.all([
    fetchRtdbJson<MemberRecord>(`members/${uid}`, idToken),
    fetchRtdbJson<Record<string, any>>(`user_purchases/${uid}`, idToken),
    fetchRtdbJson<unknown>(`admins/${uid}`, idToken),
  ]);

  let member = memberRes.ok ? memberRes.data : null;
  const isPrimaryAdmin = PRIMARY_ADMIN_EMAILS.some(
    (e) => e.toLowerCase() === email.toLowerCase()
  );

  if (!member) {
    const siteSettings = await fetchCachedRtdb<{ defaultStartingBalance?: number }>('site_settings', 15000);
    const startingBalance =
      typeof siteSettings?.defaultStartingBalance === 'number'
        ? Math.min(500000, Math.max(0, siteSettings.defaultStartingBalance))
        : 500000;

    member = {
      uid,
      email,
      displayName: fallbackDisplayName || email.split('@')[0] || 'Thành Viên',
      balance: startingBalance,
      purchasedSongIds: [],
      likedSongIds: [],
      likedAlbumIds: [],
      blockedSongIds: [],
      followedArtists: [],
      usedVoucherCodes: [],
      role: isPrimaryAdmin ? 'admin' : 'user',
      createdAt: new Date().toLocaleDateString('vi-VN'),
    };
    await writeRtdbJson(`members/${uid}`, member, idToken, 'PUT');
  }

  const isAdmin =
    isPrimaryAdmin ||
    Boolean(adminNodeRes.ok && adminNodeRes.data) ||
    member.role === 'admin';

  const memberPurchased = Array.isArray(member.purchasedSongIds)
    ? member.purchasedSongIds.filter((s): s is string => typeof s === 'string')
    : [];
  const entitlementPurchased =
    entitlementsRes.ok && entitlementsRes.data && typeof entitlementsRes.data === 'object'
      ? Object.keys(entitlementsRes.data).filter(Boolean)
      : [];
  const purchasedSongIds = Array.from(new Set([...memberPurchased, ...entitlementPurchased]));

  return {
    uid,
    email,
    displayName: member.displayName || fallbackDisplayName || email.split('@')[0] || 'Thành Viên',
    idToken,
    isAdmin,
    balance: typeof member.balance === 'number' ? member.balance : 0,
    purchasedSongIds,
    likedSongIds: Array.isArray(member.likedSongIds) ? member.likedSongIds : [],
    likedAlbumIds: Array.isArray(member.likedAlbumIds) ? member.likedAlbumIds : [],
    blockedSongIds: Array.isArray(member.blockedSongIds) ? member.blockedSongIds : [],
    followedArtists: Array.isArray(member.followedArtists)
      ? Array.from(
          new Set(
            member.followedArtists
              .map((s) => normalizeArtistKey(s))
              .filter(Boolean)
          )
        )
      : [],
    usedVoucherCodes: Array.isArray(member.usedVoucherCodes) ? member.usedVoucherCodes : [],
    theme: typeof member.theme === 'string' && member.theme ? member.theme : 'purple',
    crossfadeDuration:
      typeof member.crossfadeDuration === 'number' ? member.crossfadeDuration : 3,
    preferredAudioFormat: normalizeAudioFormat(member.preferredAudioFormat),
    member,
  };
}

// =====================================================================
// SIGNED STREAMING PROXY & WEEK KEY HELPERS (ZINGMP3 / NCT STYLE)
// =====================================================================
type StreamQuality = 'demo' | '128' | '320';

interface StreamGrant {
  songId: string;
  quality: StreamQuality;
  url: string;
  title: string;
  artists: string;
  uid: string;
  expiresAt: number;
}

const STREAM_SIGNING_SECRET =
  process.env.STREAM_SIGNING_SECRET ||
  sha256(`${FIREBASE_API_KEY}:${RTDB_URL}:xuanken_stream_v1`);
const STREAM_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const streamGrantCache = new Map<string, StreamGrant>();

function cleanupExpiredStreamGrants(): void {
  const now = Date.now();
  for (const [k, v] of streamGrantCache.entries()) {
    if (v.expiresAt <= now) {
      streamGrantCache.delete(k);
    }
  }
}

function signStreamPayload(
  songId: string,
  quality: StreamQuality,
  uid: string,
  grantId: string,
  exp: number
): string {
  return crypto
    .createHmac('sha256', STREAM_SIGNING_SECRET)
    .update(`${songId}:${quality}:${uid}:${grantId}:${exp}`)
    .digest('hex');
}

function verifyStreamSignature(
  songId: string,
  quality: StreamQuality,
  uid: string,
  grantId: string,
  exp: number,
  sig: string
): boolean {
  if (!sig || !Number.isFinite(exp) || Date.now() > exp) return false;
  const expected = signStreamPayload(songId, quality, uid, grantId, exp);
  const a = Buffer.from(sig, 'utf-8');
  const b = Buffer.from(expected, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getRequestBaseUrl(req: Request): string {
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto =
    typeof protoHeader === 'string' && protoHeader.trim()
      ? protoHeader.split(',')[0].trim()
      : req.protocol || 'http';
  const host = req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function normalizeAudioUrl(url?: unknown): string {
  if (typeof url !== 'string') return '';
  let trimmed = url.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:text/html')) {
    return '';
  }
  if (
    lower.startsWith('http://') &&
    !lower.startsWith('http://localhost') &&
    !lower.startsWith('http://127.0.0.1')
  ) {
    trimmed = 'https://' + trimmed.slice(7);
  }
  const ghBlobMatch = trimmed.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/i);
  if (ghBlobMatch) {
    trimmed = `https://raw.githubusercontent.com/${ghBlobMatch[1]}/${ghBlobMatch[2]}/${ghBlobMatch[3]}`;
  }
  const gdriveFileMatch = trimmed.match(/^https?:\/\/drive\.google\.com\/file\/d\/([^/?#]+)/i);
  if (gdriveFileMatch) {
    trimmed = `https://drive.google.com/uc?export=download&id=${gdriveFileMatch[1]}`;
  } else {
    const gdriveOpenMatch = trimmed.match(/^https?:\/\/drive\.google\.com\/open\?id=([^&#]+)/i);
    if (gdriveOpenMatch) {
      trimmed = `https://drive.google.com/uc?export=download&id=${gdriveOpenMatch[1]}`;
    }
  }
  if (/^https?:\/\/(www\.)?dropbox\.com\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      parsed.searchParams.delete('dl');
      parsed.searchParams.set('raw', '1');
      trimmed = parsed.toString();
    } catch {
      trimmed = trimmed.replace(/[?&]dl=0/gi, '?raw=1');
    }
  }
  if (/\s/.test(trimmed)) {
    trimmed = trimmed.replace(/ /g, '%20');
  }
  return trimmed;
}

function createSignedStreamUrl(
  req: Request,
  opts: {
    songId: string;
    quality: StreamQuality;
    targetUrl: string;
    title: string;
    artists: string;
    uid?: string;
    download?: boolean;
  }
): string {
  if (streamGrantCache.size > 2000) {
    cleanupExpiredStreamGrants();
  }
  const grantId = crypto.randomBytes(10).toString('hex');
  const exp = Date.now() + STREAM_TTL_MS;
  const uid = opts.uid || 'guest';
  const normalizedTarget = normalizeAudioUrl(opts.targetUrl) || opts.targetUrl;
  streamGrantCache.set(grantId, {
    songId: opts.songId,
    quality: opts.quality,
    url: normalizedTarget,
    title: opts.title,
    artists: opts.artists,
    uid,
    expiresAt: exp,
  });
  const sig = signStreamPayload(opts.songId, opts.quality, uid, grantId, exp);
  const baseUrl = getRequestBaseUrl(req);
  const dlParam = opts.download ? '&download=1' : '';
  return `${baseUrl}/api/v1/stream/${encodeURIComponent(opts.songId)}?q=${opts.quality}&uid=${encodeURIComponent(uid)}&g=${grantId}&exp=${exp}&sig=${sig}${dlParam}`;
}

function buildStreamUrlsForSong(
  req: Request,
  song: ReturnType<typeof sanitizeSongForUser>,
  uid?: string
) {
  const demoTarget = normalizeAudioUrl(song.demoUrl);
  const mp3128Target = normalizeAudioUrl(song.mp3_128Url);
  const mp3FullTarget = normalizeAudioUrl(song.mp3Url);

  const urls: {
    demo: string | null;
    mp3_128: string | null;
    mp3_320: string | null;
    default: string | null;
  } = {
    demo: demoTarget
      ? createSignedStreamUrl(req, {
          songId: song.id,
          quality: 'demo',
          targetUrl: demoTarget,
          title: song.title,
          artists: song.artists,
          uid,
        })
      : null,
    mp3_128:
      song.hasFullAccess && mp3128Target
        ? createSignedStreamUrl(req, {
            songId: song.id,
            quality: '128',
            targetUrl: mp3128Target,
            title: song.title,
            artists: song.artists,
            uid,
          })
        : null,
    mp3_320:
      song.hasFullAccess && mp3FullTarget
        ? createSignedStreamUrl(req, {
            songId: song.id,
            quality: '320',
            targetUrl: mp3FullTarget,
            title: song.title,
            artists: song.artists,
            uid,
          })
        : null,
    default: null,
  };
  urls.default = song.hasFullAccess
    ? urls.mp3_320 || urls.mp3_128 || urls.demo
    : urls.demo;
  return urls;
}

function getCurrentWeekKey(): string {
  const d = new Date();
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${weekNo}`;
}

type PublicArtistRecord = {
  id: string;
  name: string;
  avatarUrl: string;
  isVerified: boolean;
  songCount: number;
  totalPlays?: number;
  totalLikes?: number;
  [key: string]: any;
};

const LEGACY_DEMO_ARTIST_IDS = new Set<string>([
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

function isUntouchedLegacyDemoArtistBio(bio: any): boolean {
  if (!bio || !LEGACY_DEMO_ARTIST_IDS.has(String(bio.id || ''))) return false;
  const text = String(bio.bio || '');
  return LEGACY_DEMO_BIO_MARKERS.some((marker) => text.includes(marker));
}

function normalizeArtistKey(name?: string | null): string {
  return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function parseArtistNames(artistsStr?: string | null): string[] {
  if (!artistsStr) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of String(artistsStr).split(',')) {
    const cleaned = part.trim().replace(/\s+/g, ' ');
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}

function makeAutoArtistId(artistName: string): string {
  const key = normalizeArtistKey(artistName) || 'ca-si';
  const asciiSlug = key
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const shortHash = (hash >>> 0).toString(36).slice(0, 6);
  return `artist-${asciiSlug || 'singer'}-${shortHash}`;
}

function buildArtistLookup(artists: PublicArtistRecord[]): Map<string, PublicArtistRecord> {
  const map = new Map<string, PublicArtistRecord>();
  for (const a of artists) {
    const key = normalizeArtistKey(a?.name);
    if (key && !map.has(key)) {
      map.set(key, a);
    }
  }
  return map;
}

function formatPublicArtistProfile(
  artist: PublicArtistRecord,
  isFollowing = false,
  overrides?: {
    totalSongs?: number;
    totalCatalogSongs?: number;
    totalAlbumTracks?: number;
    totalPlays?: number;
    totalLikes?: number;
  }
) {
  const stageName = String(artist.name || '').trim();
  const totalSongs =
    typeof overrides?.totalSongs === 'number'
      ? overrides.totalSongs
      : Number(artist.totalSongs ?? artist.songCount ?? 0);
  const totalPlays =
    typeof overrides?.totalPlays === 'number'
      ? overrides.totalPlays
      : Number(artist.totalPlays ?? 0);
  const totalLikes =
    typeof overrides?.totalLikes === 'number'
      ? overrides.totalLikes
      : Number(artist.totalLikes ?? 0);
  const isVerified = Boolean(artist.isVerified);
  const realName = artist.realName ? String(artist.realName).trim() : null;
  const birthDate = artist.birthDate ? String(artist.birthDate).trim() : null;
  const hometown = artist.hometown ? String(artist.hometown).trim() : null;
  const debutYear = artist.debutYear ? String(artist.debutYear).trim() : null;
  const genres = Array.isArray(artist.genres)
    ? artist.genres.filter(Boolean)
    : artist.genres
    ? [String(artist.genres)]
    : ['V-Pop'];
  const bio =
    (typeof artist.bio === 'string' && artist.bio.trim()) ||
    `${stageName} là ca sĩ có các tác phẩm âm nhạc trên hệ thống XuanKen Music.`;
  const achievements = Array.isArray(artist.achievements)
    ? artist.achievements.filter((a: any) => typeof a === 'string' && a.trim())
    : [];
  const rawSocial =
    artist.socialLinks && typeof artist.socialLinks === 'object' ? artist.socialLinks : null;
  const socialLinks = rawSocial
    ? {
        facebook: rawSocial.facebook || null,
        youtube: rawSocial.youtube || null,
        tiktok: rawSocial.tiktok || null,
        instagram: rawSocial.instagram || null,
      }
    : null;
  const songCountText = `${totalSongs} bài`;

  return {
    ...artist,
    id: artist.id,
    name: stageName,
    displayName: stageName,
    stageName,
    realName,
    birthDate,
    hometown,
    debutYear,
    avatarUrl: artist.avatarUrl || OFFICIAL_LOGO_URL,
    bannerUrl: artist.bannerUrl || null,
    isVerified,
    isFollowing: Boolean(isFollowing),
    genres,
    bio,
    achievements,
    socialLinks,
    songCount: totalSongs,
    totalSongs,
    songCountLabel: 'Số bài hát',
    songCountText,
    ...(typeof overrides?.totalCatalogSongs === 'number'
      ? { totalCatalogSongs: overrides.totalCatalogSongs }
      : {}),
    ...(typeof overrides?.totalAlbumTracks === 'number'
      ? { totalAlbumTracks: overrides.totalAlbumTracks }
      : {}),
    totalPlays,
    totalLikes,
    details: {
      title: 'Thông Tin Chi Tiết',
      stageName,
      isVerified,
      realName,
      birthDate,
      hometown,
      debutYear,
      songCount: totalSongs,
      totalSongs,
      songCountLabel: 'Số bài hát',
      songCountText,
      genres,
      socialLinks,
      items: [
        { key: 'stageName', label: 'Nghệ danh', value: stageName, isVerified },
        ...(realName ? [{ key: 'realName', label: 'Tên khai sinh', value: realName }] : []),
        ...(birthDate ? [{ key: 'birthDate', label: 'Ngày sinh', value: birthDate }] : []),
        ...(hometown ? [{ key: 'hometown', label: 'Quê quán', value: hometown }] : []),
        ...(debutYear ? [{ key: 'debutYear', label: 'Khởi nghiệp', value: debutYear }] : []),
        { key: 'songCount', label: 'Số bài hát', value: songCountText, count: totalSongs },
      ],
    },
    biography: {
      title: 'Tiểu Sử & Sự Nghiệp',
      bio,
      achievementsTitle: 'Thành Tích & Dấu Ấn Tiêu Biểu',
      achievements,
    },
  };
}

function resolveArtistsMeta(
  artistsStr: string | undefined | null,
  artistMap: Map<string, PublicArtistRecord>
) {
  const names = parseArtistNames(artistsStr);
  const artistDetails = names.map((name) => {
    const key = normalizeArtistKey(name);
    const rec = artistMap.get(key);
    const totalSongs = Number(rec?.totalSongs ?? rec?.songCount ?? 0);
    return {
      id: rec?.id || makeAutoArtistId(name),
      name: rec?.name || name,
      stageName: rec?.name || name,
      isVerified: Boolean(rec?.isVerified),
      avatarUrl: rec?.avatarUrl || OFFICIAL_LOGO_URL,
      realName: rec?.realName || null,
      birthDate: rec?.birthDate || null,
      hometown: rec?.hometown || null,
      debutYear: rec?.debutYear || null,
      songCount: totalSongs,
      totalSongs,
      songCountText: `${totalSongs} bài`,
    };
  });
  const verifiedArtists = artistDetails
    .filter((d) => d.isVerified)
    .map((d) => d.name);

  return {
    artistVerified: verifiedArtists.length > 0,
    verifiedArtists,
    artistDetails,
  };
}

function toCompactSong(
  song: ReturnType<typeof sanitizeSongForUser>,
  includeLinks = false,
  artistMap?: Map<string, PublicArtistRecord>
) {
  return {
    id: song.id,
    stt: song.stt,
    title: song.title,
    artists: song.artists,
    ...(artistMap ? resolveArtistsMeta(song.artists, artistMap) : {}),
    album: song.album,
    duration: song.duration,
    coverImage: song.coverImage,
    coverGradient: song.coverGradient,
    releaseDate: song.releaseDate,
    composer: song.composer,
    genre: song.genre,
    provider: song.provider,
    audioFormat: song.audioFormat,
    price: song.price,
    isFree: song.isFree,
    isPaid: song.isPaid,
    isScheduledFree: Boolean(song.isScheduledFree),
    freeListenStartAt: song.freeListenStartAt ?? null,
    freeListenEndAt: song.freeListenEndAt ?? null,
    pricingType: song.pricingType,
    isPurchased: song.isPurchased,
    requiresPurchase: song.requiresPurchase,
    hasFullAccess: song.hasFullAccess,
    audioProtected: song.audioProtected,
    availableStreamType: song.availableStreamType,
    playCount: song.playCount,
    likesCount: song.likesCount,
    hasLyrics: Array.isArray(song.lyrics) && song.lyrics.length > 0,
    demoUrl: song.demoUrl,
    ...(includeLinks
      ? {
          mp3_128Url: song.mp3_128Url,
          mp3Url: song.mp3Url,
          audioUrl: song.audioUrl,
        }
      : {}),
    shareId: song.shareId,
    slug: song.slug,
    sharePath: song.sharePath,
    shareUrl: song.shareUrl,
    appDeepLink: song.appDeepLink,
    streamEndpoint: `/api/v1/songs/${song.id}/stream`,
  };
}

// =====================================================================
// CATALOG CACHE & PERSONALIZED SONG / ALBUM SANITIZATION
// =====================================================================
const catalogCache = new Map<string, { expiresAt: number; data: unknown }>();

async function fetchCachedRtdb<T>(nodePath: string, ttlMs = 10000): Promise<T | null> {
  const now = Date.now();
  const hit = catalogCache.get(nodePath);
  if (hit && hit.expiresAt > now) {
    return hit.data as T;
  }
  const res = await fetchRtdbJson<T>(nodePath);
  if (res.ok && res.data !== null) {
    catalogCache.set(nodePath, { expiresAt: now + ttlMs, data: res.data });
    return res.data;
  }
  return hit ? (hit.data as T) : null;
}

const LEGACY_GITHUB_LOGO_URL = 'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/logoofficial.png';
const OFFICIAL_LOGO_URL = 'https://res.cloudinary.com/karaokenbpro-ga/image/upload/v1795941777/IMAGE/LOGOOFFICIAL.webp';

function normalizeLegacyLogoUrl(url?: unknown): string {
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

function normalizeSiteSettingsResponse(raw: Record<string, unknown> | null) {
  if (!raw || typeof raw !== 'object') return raw;
  return {
    ...raw,
    ...(typeof raw.logoUrl === 'string' && raw.logoUrl ? { logoUrl: normalizeLegacyLogoUrl(raw.logoUrl) } : {}),
    ...(typeof raw.faviconUrl === 'string' && raw.faviconUrl ? { faviconUrl: normalizeLegacyLogoUrl(raw.faviconUrl) } : {}),
  };
}

function parsePaginationParams(
  query: Record<string, unknown>,
  defaultLimit = 10,
  maxLimit = 200
): { page: number; limit: number } {
  const pageRaw = parseInt(String(query?.page || '1'), 10);
  const limitRaw = parseInt(String(query?.limit || String(defaultLimit)), 10);
  const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
  const limit = Number.isFinite(limitRaw) && limitRaw >= 1 ? Math.min(maxLimit, limitRaw) : defaultLimit;
  return { page, limit };
}

function paginateArray<T>(items: T[], page: number, limit: number) {
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const start = (page - 1) * limit;
  const data = items.slice(start, start + limit);
  const hasMore = page < totalPages;
  return {
    data,
    meta: {
      total,
      page,
      limit,
      totalPages,
      hasMore,
      nextPage: hasMore ? page + 1 : null,
    },
  };
}

function sanitizeSongForUser(
  raw: RawSong,
  idFallback: string,
  userCtx?: UserContext,
  masterRecord?: SongMasterRecord | null
) {
  const id = raw?.id || idFallback;
  const parsedPrice = Number(raw?.price);
  const price =
    typeof raw?.price === 'number' && Number.isFinite(raw.price)
      ? Math.max(0, raw.price)
      : raw?.price !== undefined &&
        raw?.price !== null &&
        String(raw?.price).trim() !== '' &&
        Number.isFinite(parsedPrice)
      ? Math.max(0, parsedPrice)
      : 0;
  const isPaid = price > 0;
  const isUserBuyer = Boolean(userCtx?.purchasedSongIds.includes(id));
  const freeListenStartAt = normalizeTimestampMs(raw?.freeListenStartAt) || null;
  const freeListenEndAt = normalizeTimestampMs(raw?.freeListenEndAt) || null;
  const isScheduledFree = isSongInScheduledFreeListen({
    isAlbumTrack: raw?.isAlbumTrack,
    freeListenStartAt,
    freeListenEndAt,
  });
  const hasFullAccess = !isPaid || isScheduledFree || Boolean(userCtx?.isAdmin) || isUserBuyer;

  const demoUrl = normalizeAudioUrl(raw?.demoUrl) || null;

  // Protected 128kbps & 320kbps MP3 ONLY exposed when free, in active scheduled free-listen window, OR user owns / admin
  const raw128Mp3 =
    masterRecord?.mp3_128Url ||
    raw?.mp3_128Url ||
    (isScheduledFree ? raw?.freeListenMp3_128Url : '') ||
    '';
  const rawFullMp3 =
    masterRecord?.mp3Url ||
    raw?.mp3Url ||
    raw?.wavUrl ||
    (isScheduledFree ? raw?.freeListenMp3Url : '') ||
    '';
  const mp3_128Url = hasFullAccess && raw128Mp3 ? normalizeAudioUrl(raw128Mp3) || null : null;
  const fullMp3 = hasFullAccess && rawFullMp3 ? normalizeAudioUrl(rawFullMp3) || null : null;

  const audioUrl = hasFullAccess
    ? fullMp3 || mp3_128Url || demoUrl || null
    : demoUrl || null;

  const availableStreamType = hasFullAccess ? 'full' : 'demo';

  return {
    id,
    stt: typeof raw?.stt === 'number' ? raw.stt : null,
    title: raw?.title || 'Bài Hát Chưa Đặt Tên',
    artists: raw?.artists || 'XuanKen',
    album: raw?.album || 'XuanKen Official',
    duration:
      typeof raw?.duration === 'number' && raw.duration > 0
        ? raw.duration
        : 210,
    coverImage: normalizeLegacyLogoUrl(raw?.coverImage) || null,
    coverGradient: raw?.coverGradient || 'from-purple-600 to-indigo-800',
    releaseDate: raw?.releaseDate || '2026',
    composer: raw?.composer || raw?.artists || 'XuanKen',
    genre: raw?.genre || 'Việt Nam, V-Pop',
    provider: raw?.provider || 'XuanKen Official',
    audioFormat: normalizeAudioFormat(raw?.audioFormat),
    price,
    isFree: !isPaid,
    isPaid,
    isScheduledFree,
    freeListenStartAt,
    freeListenEndAt,
    pricingType: (isPaid ? 'paid' : 'free') as 'paid' | 'free',
    isPurchased: !isPaid || isUserBuyer || Boolean(userCtx?.isAdmin),
    requiresPurchase: isPaid && !hasFullAccess,
    hasFullAccess,
    audioProtected: !hasFullAccess,
    availableStreamType,
    playCount: typeof raw?.playCount === 'number' ? raw.playCount : 0,
    likesCount:
      typeof raw?.likesCount === 'number'
        ? raw.likesCount
        : Number(raw?.likesCount) || 0,
    demoUrl,
    mp3_128Url,
    mp3Url: fullMp3,
    audioUrl,
    lyrics: Array.isArray(raw?.lyrics) ? raw.lyrics : [],
    lrcRaw: raw?.lrcRaw || null,
    ...buildSongPermalinkMeta({
      id,
      title: raw?.title || 'Bài Hát Chưa Đặt Tên',
      artists: raw?.artists || 'XuanKen',
      shareId: raw?.shareId,
    }),
  };
}

function sanitizeAlbumSongForUser(
  raw: RawSong,
  albumId: string,
  albumArtist: string,
  albumCover: string,
  idx: number,
  userCtx?: UserContext
) {
  const id = raw?.id || `albsong-${albumId}-${idx + 1}`;
  const price =
    typeof raw?.price === 'number' ? raw.price : Number(raw?.price) || 0;
  const isPaid = price > 0;
  const isUserBuyer = Boolean(userCtx?.purchasedSongIds.includes(id));
  const hasFullAccess = !isPaid || Boolean(userCtx?.isAdmin) || isUserBuyer;

  const demoUrl = normalizeAudioUrl(raw?.demoUrl) || null;
  const mp3_128Url = hasFullAccess && raw?.mp3_128Url ? normalizeAudioUrl(raw.mp3_128Url) || null : null;
  const rawFullMp3 = raw?.mp3Url || raw?.wavUrl || '';
  const fullMp3 = hasFullAccess && rawFullMp3 ? normalizeAudioUrl(rawFullMp3) || null : null;
  const audioUrl = hasFullAccess
    ? fullMp3 || mp3_128Url || demoUrl || null
    : demoUrl || null;

  return {
    id,
    albumId: raw?.albumId || albumId,
    stt: typeof raw?.stt === 'number' ? raw.stt : idx + 1,
    title: raw?.title || `Bài hát ${idx + 1}`,
    artists: raw?.artists || albumArtist,
    duration:
      typeof raw?.duration === 'number' && raw.duration > 0
        ? raw.duration
        : 210,
    audioFormat: normalizeAudioFormat(raw?.audioFormat),
    coverImage: normalizeLegacyLogoUrl(raw?.coverImage) || albumCover,
    price,
    isFree: !isPaid,
    isPaid,
    pricingType: (isPaid ? 'paid' : 'free') as 'paid' | 'free',
    isPurchased: hasFullAccess,
    requiresPurchase: isPaid && !hasFullAccess,
    hasFullAccess,
    audioProtected: !hasFullAccess,
    availableStreamType: hasFullAccess ? 'full' : 'demo',
    playCount: typeof raw?.playCount === 'number' ? raw.playCount : 0,
    demoUrl,
    mp3_128Url,
    mp3Url: fullMp3,
    audioUrl,
    lyrics: Array.isArray(raw?.lyrics) ? raw.lyrics : [],
    lrcRaw: raw?.lrcRaw || null,
    ...buildSongPermalinkMeta({
      id,
      title: raw?.title || `Bài hát ${idx + 1}`,
      artists: raw?.artists || albumArtist,
      shareId: raw?.shareId,
    }),
  };
}

async function fetchAuthorizedMastersMap(
  entries: Array<[string, RawSong]>,
  userCtx?: UserContext
): Promise<Map<string, SongMasterRecord>> {
  const mastersMap = new Map<string, SongMasterRecord>();

  if (userCtx?.isAdmin) {
    const allMasters = await fetchRtdbJson<Record<string, SongMasterRecord>>(
      'song_masters',
      userCtx.idToken
    );
    if (allMasters.ok && allMasters.data && typeof allMasters.data === 'object') {
      for (const [id, rec] of Object.entries(allMasters.data)) {
        if (rec) mastersMap.set(id, rec);
      }
      return mastersMap;
    }
  }

  // Only fetch protected masters for songs the user (or active free-listen guest) is allowed to access
  const authorizedIds = entries
    .filter(([key, val]) => {
      const id = val?.id || key;
      if (isSongInScheduledFreeListen(val)) return true;
      const price = typeof val?.price === 'number' ? val.price : Number(val?.price) || 0;
      if (price <= 0) return Boolean(userCtx);
      return Boolean(userCtx && userCtx.purchasedSongIds.includes(id));
    })
    .map(([key, val]) => val?.id || key);

  if (authorizedIds.length > 0) {
    const results = await Promise.all(
      authorizedIds.map(async (songId) => {
        const res = await fetchRtdbJson<SongMasterRecord>(
          `song_masters/${songId}`,
          userCtx?.idToken
        );
        return [songId, res.ok ? res.data : null] as const;
      })
    );
    for (const [songId, rec] of results) {
      if (rec) mastersMap.set(songId, rec);
    }
  }

  return mastersMap;
}

async function getAllSongsForUser(userCtx?: UserContext) {
  const raw = await fetchCachedRtdb<Record<string, RawSong> | RawSong[]>('songs');
  if (!raw) return [];
  const entries: Array<[string, RawSong]> = (
    Array.isArray(raw)
      ? raw
          .map((s, idx): [string, RawSong] => [s?.id || `song-${idx + 1}`, s])
          .filter(([, s]) => Boolean(s))
      : Object.entries(raw)
  ).filter(
    ([, val]) =>
      val && (val.title || val.demoUrl || val.mp3_128Url || val.mp3Url || val.wavUrl)
  );

  const mastersMap = await fetchAuthorizedMastersMap(entries, userCtx);

  return entries
    .map(([key, val]) => {
      const id = val?.id || key;
      return sanitizeSongForUser(val, key, userCtx, mastersMap.get(id) || null);
    })
    .sort((a, b) => (a.stt ?? 999999) - (b.stt ?? 999999));
}

async function getAllAlbumsForUser(userCtx?: UserContext) {
  const raw = await fetchCachedRtdb<Record<string, any> | any[]>('exclusive_albums');
  if (!raw) return [];
  const entries: Array<[string, any]> = Array.isArray(raw)
    ? raw.map((a, idx): [string, any] => [a?.id || `alb-${idx + 1}`, a]).filter(([, a]) => Boolean(a))
    : Object.entries(raw);

  return entries
    .filter(([, val]) => Boolean(val))
    .map(([key, val]) => {
      const albumId = val?.id || key;
      const albumArtist = val?.artist || 'XuanKen Official';
      const albumCover = normalizeLegacyLogoUrl(val?.coverImage);
      const rawSongs: RawSong[] = Array.isArray(val?.songs)
        ? val.songs.filter(Boolean)
        : val?.songs && typeof val.songs === 'object'
        ? (Object.values(val.songs).filter(Boolean) as RawSong[])
        : [];
      const songs = rawSongs.map((s, idx) =>
        sanitizeAlbumSongForUser(s, albumId, albumArtist, albumCover, idx, userCtx)
      );
      return {
        id: albumId,
        title: val?.title || 'Album Mới',
        artist: albumArtist,
        coverImage: albumCover || null,
        description: val?.description || '',
        releaseYear: val?.releaseYear || null,
        genre: val?.genre || 'V-Pop / Ballad',
        trackCount: songs.length,
        songs,
        createdAt: val?.createdAt || null,
      };
    });
}

async function getAllPublicArtists(): Promise<PublicArtistRecord[]> {
  const [rawBios, rawSongs, rawAlbums] = await Promise.all([
    fetchCachedRtdb<Record<string, any> | any[]>('artist_bios', 5000),
    fetchCachedRtdb<Record<string, RawSong> | RawSong[]>('songs', 10000),
    fetchCachedRtdb<Record<string, any> | any[]>('exclusive_albums', 10000),
  ]);

  const artistMap = new Map<string, PublicArtistRecord>();
  const seenSongIdsByArtist = new Map<string, Set<string>>();

  if (rawBios && !(typeof rawBios === 'object' && !Array.isArray(rawBios) && (rawBios as any)._empty === true)) {
    const bioList = Array.isArray(rawBios)
      ? rawBios
      : Object.entries(rawBios).map(([k, v]) => (v && typeof v === 'object' ? { id: v.id || k, ...v } : v));

    for (const item of bioList) {
      if (!item || typeof item !== 'object' || !item.name) continue;
      if (isUntouchedLegacyDemoArtistBio(item)) continue;

      const cleanName = String(item.name).trim().replace(/\s+/g, ' ');
      const key = normalizeArtistKey(cleanName);
      if (!key) continue;

      artistMap.set(key, {
        ...item,
        id: String(item.id || makeAutoArtistId(cleanName)),
        name: cleanName,
        avatarUrl: normalizeLegacyLogoUrl(item.avatarUrl) || OFFICIAL_LOGO_URL,
        isVerified: Boolean(item.isVerified),
        genres: Array.isArray(item.genres) ? item.genres : item.genres ? [String(item.genres)] : ['V-Pop'],
        songCount: 0,
        totalPlays: 0,
        totalLikes: 0,
      });
    }
  }

  const recordCatalogArtist = (
    songId: string,
    artistsStr?: string | null,
    coverImage?: string | null,
    genre?: string | null,
    playCount = 0,
    likesCount = 0
  ) => {
    const cover = normalizeLegacyLogoUrl(coverImage) || '';
    for (const rawName of parseArtistNames(artistsStr)) {
      const key = normalizeArtistKey(rawName);
      if (!key) continue;

      let seenSet = seenSongIdsByArtist.get(key);
      if (!seenSet) {
        seenSet = new Set<string>();
        seenSongIdsByArtist.set(key, seenSet);
      }
      const isNewSongForArtist = songId ? !seenSet.has(songId) : true;
      if (songId) seenSet.add(songId);

      const existing = artistMap.get(key);
      if (existing) {
        if (isNewSongForArtist) {
          existing.songCount = (existing.songCount || 0) + 1;
          existing.totalPlays = (existing.totalPlays || 0) + (Number(playCount) || 0);
          existing.totalLikes = (existing.totalLikes || 0) + (Number(likesCount) || 0);
        }
        if ((!existing.avatarUrl || existing.avatarUrl === OFFICIAL_LOGO_URL) && cover) {
          existing.avatarUrl = cover;
        }
      } else {
        artistMap.set(key, {
          id: makeAutoArtistId(rawName),
          name: rawName,
          avatarUrl: cover || OFFICIAL_LOGO_URL,
          genres: genre ? [String(genre)] : ['V-Pop'],
          isVerified: false,
          bio: `${rawName} là ca sĩ có các tác phẩm âm nhạc trên hệ thống XuanKen Music.`,
          songCount: 1,
          totalPlays: Number(playCount) || 0,
          totalLikes: Number(likesCount) || 0,
        });
      }
    }
  };

  if (rawSongs) {
    const songEntries: Array<[string, RawSong]> = Array.isArray(rawSongs)
      ? rawSongs.map((s, idx): [string, RawSong] => [s?.id || `song-${idx + 1}`, s]).filter(([, s]) => Boolean(s))
      : Object.entries(rawSongs).filter(([, s]) => Boolean(s));
    for (const [key, s] of songEntries) {
      if (!s || (!s.title && !s.demoUrl && !s.mp3_128Url && !s.mp3Url && !s.wavUrl)) continue;
      recordCatalogArtist(
        s.id || key,
        s.artists,
        s.coverImage,
        s.genre,
        typeof s.playCount === 'number' ? s.playCount : 0,
        typeof s.likesCount === 'number' ? s.likesCount : 0
      );
    }
  }

  if (rawAlbums) {
    const albumEntries: Array<[string, any]> = Array.isArray(rawAlbums)
      ? rawAlbums.map((a, idx): [string, any] => [a?.id || `alb-${idx + 1}`, a]).filter(([, a]) => Boolean(a))
      : Object.entries(rawAlbums).filter(([, a]) => Boolean(a));
    for (const [albKey, alb] of albumEntries) {
      if (!alb || typeof alb !== 'object') continue;
      const albumId = alb.id || albKey;
      const albCover = normalizeLegacyLogoUrl(alb.coverImage);
      const tracks: RawSong[] = Array.isArray(alb.songs)
        ? alb.songs.filter(Boolean)
        : alb.songs && typeof alb.songs === 'object'
        ? (Object.values(alb.songs).filter(Boolean) as RawSong[])
        : [];
      tracks.forEach((track, idx) => {
        const trackId = track?.id || `${albumId}-track-${idx + 1}`;
        recordCatalogArtist(
          trackId,
          track?.artists || alb.artist,
          track?.coverImage || albCover,
          alb.genre,
          typeof track?.playCount === 'number' ? track.playCount : 0,
          typeof track?.likesCount === 'number' ? track.likesCount : 0
        );
      });
    }
  }

  return Array.from(artistMap.values()).sort((a, b) => {
    if (Boolean(b.isVerified) !== Boolean(a.isVerified)) {
      return b.isVerified ? 1 : -1;
    }
    return String(a.name).localeCompare(String(b.name), 'vi', { sensitivity: 'base' });
  });
}

// =====================================================================
// MIDDLEWARE: CORS, API KEY AUTH, USER TOKEN SYNC, ADMIN AUTH
// =====================================================================
function apiCorsMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PATCH, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, x-api-key, x-user-token, Accept, Origin, Range, X-Requested-With, Cache-Control'
  );
  res.setHeader(
    'Access-Control-Expose-Headers',
    'Content-Range, Accept-Ranges, Content-Length, Content-Disposition'
  );
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

function extractApiKeyFromRequest(req: Request): string {
  const headerKey = req.headers['x-api-key'];
  if (typeof headerKey === 'string' && headerKey.trim()) {
    return headerKey.trim();
  }
  const queryKey = req.query.apiKey || req.query.api_key || req.query.key;
  if (typeof queryKey === 'string' && queryKey.trim()) {
    return queryKey.trim();
  }
  const authHeader = req.headers['authorization'];
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  return '';
}

function extractUserTokenFromRequest(req: Request): string {
  const userHeader = req.headers['x-user-token'];
  if (typeof userHeader === 'string' && userHeader.trim()) {
    return userHeader.trim();
  }
  const queryToken = req.query.userToken || req.query.user_token;
  if (typeof queryToken === 'string' && queryToken.trim()) {
    return queryToken.trim();
  }
  // Allow Authorization: Bearer <firebase_id_token> when x-api-key or ?apiKey is also provided
  const hasSeparateApiKey = Boolean(
    (typeof req.headers['x-api-key'] === 'string' && req.headers['x-api-key'].trim()) ||
      req.query.apiKey ||
      req.query.api_key ||
      req.query.key
  );
  if (hasSeparateApiKey) {
    const authHeader = req.headers['authorization'];
    if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token) return token;
    }
  }
  return '';
}

async function resolveOptionalUserContext(
  req: AuthenticatedApiRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userToken = extractUserTokenFromRequest(req);
    if (!userToken) {
      req.userContext = undefined;
      next();
      return;
    }

    const verified = await verifyFirebaseIdToken(userToken);
    if (!verified) {
      res.status(401).json({
        success: false,
        code: 'USER_TOKEN_INVALID',
        error:
          'Token tài khoản người dùng (x-user-token) không hợp lệ hoặc đã hết hạn. Vui lòng gọi POST /api/v1/auth/refresh hoặc đăng nhập lại.',
      });
      return;
    }

    req.userContext = await loadOrInitUserContext(
      verified.uid,
      verified.email,
      userToken,
      verified.displayName
    );
    next();
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err?.message || 'Lỗi xác thực tài khoản người dùng.',
    });
  }
}

function requireUserAuth(
  req: AuthenticatedApiRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.userContext) {
    res.status(401).json({
      success: false,
      code: 'USER_AUTH_REQUIRED',
      error:
        'Endpoint này yêu cầu đăng nhập tài khoản người dùng. Hãy gọi POST /api/v1/auth/login để lấy idToken và gửi qua header "x-user-token" (hoặc "Authorization: Bearer <idToken>" kèm "x-api-key").',
    });
    return;
  }
  next();
}

async function requireApiKey(
  req: AuthenticatedApiRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const providedKey = extractApiKeyFromRequest(req);
  if (!providedKey) {
    res.status(401).json({
      success: false,
      code: 'API_KEY_REQUIRED',
      error:
        'Thiếu API Key. Vui lòng truyền key của bạn qua header "x-api-key", "Authorization: Bearer <key>" hoặc query "?apiKey=<key>".',
    });
    return;
  }

  const incomingHash = sha256(providedKey);

  // 1. Check local cache / file store
  let matched = apiKeysCache.find((k) => k.keyHash === incomingHash);

  // 2. Check optional env keys
  if (!matched) {
    const envMap = getEnvApiKeyHashes();
    matched = envMap.get(incomingHash);
  }

  // 3. Fallback: check Firebase RTDB hash registry (supports cold container restarts)
  if (!matched) {
    const remoteHash = await fetchRtdbJson<{
      id?: string;
      name?: string;
      isActive?: boolean;
      createdAt?: string;
      createdBy?: string;
    }>(`api_key_hashes/${incomingHash}`);
    if (remoteHash.ok && remoteHash.data) {
      matched = {
        id: remoteHash.data.id || incomingHash.slice(0, 12),
        name: remoteHash.data.name || 'API Key',
        key: providedKey,
        keyHash: incomingHash,
        keyPreview: maskKey(providedKey),
        isActive: remoteHash.data.isActive !== false,
        createdAt: remoteHash.data.createdAt || new Date().toISOString(),
        createdBy: remoteHash.data.createdBy || 'admin',
        lastUsedAt: null,
        usageCount: 0,
      };
      apiKeysCache.push(matched);
      scheduleKeysPersist();
    }
  }

  if (!matched) {
    res.status(403).json({
      success: false,
      code: 'API_KEY_INVALID',
      error: 'API Key không hợp lệ hoặc chưa được tạo bởi Admin.',
    });
    return;
  }

  if (!matched.isActive) {
    res.status(403).json({
      success: false,
      code: 'API_KEY_DISABLED',
      error: 'API Key này đang bị tạm khóa. Vui lòng bật lại trong trang Admin.',
    });
    return;
  }

  matched.usageCount = (matched.usageCount || 0) + 1;
  matched.lastUsedAt = new Date().toISOString();
  scheduleKeysPersist();

  req.apiKeyMeta = {
    id: matched.id,
    name: matched.name,
    usageCount: matched.usageCount,
  };
  next();
}

async function requireAdminAuth(
  req: AuthenticatedApiRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers['authorization'];
    const idToken =
      typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';

    if (!idToken) {
      res.status(401).json({
        success: false,
        error: 'Vui lòng đăng nhập tài khoản Admin để quản lý API Key.',
      });
      return;
    }

    const verifiedUser = await verifyFirebaseIdToken(idToken);
    if (!verifiedUser) {
      res.status(401).json({
        success: false,
        error: 'Phiên đăng nhập Firebase không hợp lệ hoặc đã hết hạn.',
      });
      return;
    }

    const isAdmin = await checkIsFirebaseAdmin(
      verifiedUser.uid,
      verifiedUser.email,
      idToken
    );
    if (!isAdmin) {
      res.status(403).json({
        success: false,
        error: 'Chỉ Admin mới có quyền tạo và quản lý API Key.',
      });
      return;
    }

    req.adminUser = verifiedUser;
    next();
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err?.message || 'Lỗi xác thực Admin.',
    });
  }
}

// =====================================================================
// SERVER BOOTSTRAP
// =====================================================================
export interface CreateServerAppOptions {
  viteServer?: { transformIndexHtml: (url: string, html: string) => Promise<string> };
}

let cachedProdIndexHtml: string | null = null;

async function loadBaseIndexHtml(baseUrl: string): Promise<string | null> {
  if (!IS_PROD) {
    const devPath = path.resolve(process.cwd(), 'index.html');
    return fs.existsSync(devPath) ? fs.readFileSync(devPath, 'utf-8') : null;
  }

  const prodCandidates = [
    path.resolve(process.cwd(), 'dist', 'index.html'),
    path.resolve(import.meta.dirname, 'dist', 'index.html'),
  ];
  for (const candidate of prodCandidates) {
    if (fs.existsSync(candidate)) {
      return fs.readFileSync(candidate, 'utf-8');
    }
  }

  if (cachedProdIndexHtml) {
    return cachedProdIndexHtml;
  }

  if (baseUrl) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      const res = await fetch(`${baseUrl}/index.html`, {
        signal: controller.signal,
        headers: { Accept: 'text/html' },
      });
      clearTimeout(timer);
      if (res.ok) {
        const fetched = await res.text();
        if (fetched && fetched.includes('<div id="root"')) {
          cachedProdIndexHtml = fetched;
          return fetched;
        }
      }
    } catch {
      // Ignore network fallback failure
    }
  }

  const rootFallback = path.resolve(process.cwd(), 'index.html');
  return fs.existsSync(rootFallback) ? fs.readFileSync(rootFallback, 'utf-8') : null;
}

export async function createServerApp(options?: CreateServerAppOptions) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.use((req: Request, _res: Response, next: NextFunction) => {
    const baseUrl = getRequestBaseUrl(req);
    const shouldLoadDeepLinkCfg =
      req.path.startsWith('/api') ||
      req.path.endsWith('.html') ||
      req.path.startsWith('/.well-known') ||
      req.path === '/apple-app-site-association';

    if (!shouldLoadDeepLinkCfg) {
      requestRuntimeStore.run(
        { baseUrl, deepLinkConfig: extractAppDeepLinkConfig(null) },
        () => next()
      );
      return;
    }

    fetchCachedRtdb<Record<string, unknown>>('site_settings', 10000)
      .then((settings) => {
        requestRuntimeStore.run(
          { baseUrl, deepLinkConfig: extractAppDeepLinkConfig(settings) },
          () => next()
        );
      })
      .catch(() => {
        requestRuntimeStore.run(
          { baseUrl, deepLinkConfig: extractAppDeepLinkConfig(null) },
          () => next()
        );
      });
  });

  // Apply CORS to all /api routes
  app.use('/api', apiCorsMiddleware);

  // Public health check (no API key required) to verify server reachability
  app.get(['/api/health', '/api/v1/health'], (_req: Request, res: Response) => {
    res.json({
      success: true,
      status: 'online',
      service: 'XuanKen Music API',
      timestamp: new Date().toISOString(),
    });
  });

  // -----------------------------------------------------------------
  // ADMIN API KEY MANAGEMENT ENDPOINTS (Protected by Firebase Admin Token)
  // -----------------------------------------------------------------
  app.get('/api/admin/keys', requireAdminAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const authHeader = req.headers['authorization'] as string;
      const idToken = authHeader.slice(7).trim();

      // Try merging keys from Firebase RTDB in case container restarted
      const remoteKeys = await fetchRtdbJson<Record<string, ApiKeyRecord>>('api_keys', idToken);
      const cloudAvailable = remoteKeys.ok;
      if (remoteKeys.ok && remoteKeys.data && typeof remoteKeys.data === 'object') {
        let changed = false;
        for (const remoteRecord of Object.values(remoteKeys.data)) {
          if (remoteRecord && remoteRecord.id && remoteRecord.keyHash) {
            const localIdx = apiKeysCache.findIndex((k) => k.id === remoteRecord.id);
            if (localIdx === -1) {
              apiKeysCache.push({
                ...remoteRecord,
                usageCount: remoteRecord.usageCount || 0,
                lastUsedAt: remoteRecord.lastUsedAt || null,
              });
              changed = true;
            }
          }
        }
        if (changed) {
          saveLocalApiKeys(apiKeysCache);
        }
      }

      const sorted = [...apiKeysCache].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      res.json({
        success: true,
        cloudSynced: cloudAvailable,
        keys: sorted,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: err?.message || 'Lỗi tải danh sách API Key.',
      });
    }
  });

  app.post('/api/admin/keys', requireAdminAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const authHeader = req.headers['authorization'] as string;
      const idToken = authHeader.slice(7).trim();

      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const customKey =
        typeof req.body?.customKey === 'string' ? req.body.customKey.trim() : '';

      if (!name) {
        res.status(400).json({
          success: false,
          error: 'Vui lòng nhập tên gợi nhớ cho API Key (ví dụ: App Mobile, Web Đối Tác).',
        });
        return;
      }

      let finalKey = customKey;
      if (finalKey) {
        if (finalKey.length < 8 || finalKey.length > 128) {
          res.status(400).json({
            success: false,
            error: 'API Key tự nhập phải dài từ 8 đến 128 ký tự.',
          });
          return;
        }
        if (!/^[a-zA-Z0-9_\-.]+$/.test(finalKey)) {
          res.status(400).json({
            success: false,
            error: 'API Key chỉ được chứa chữ cái, số, dấu gạch dưới (_), gạch ngang (-) hoặc dấu chấm (.).',
          });
          return;
        }
      } else {
        finalKey = generateApiKey();
      }

      const keyHash = sha256(finalKey);
      if (apiKeysCache.some((k) => k.keyHash === keyHash)) {
        res.status(409).json({
          success: false,
          error: 'API Key này đã tồn tại. Vui lòng chọn key khác.',
        });
        return;
      }

      const record: ApiKeyRecord = {
        id: `key_${crypto.randomBytes(6).toString('hex')}`,
        name,
        key: finalKey,
        keyHash,
        keyPreview: maskKey(finalKey),
        isActive: true,
        createdAt: new Date().toISOString(),
        createdBy: req.adminUser?.email || 'admin',
        lastUsedAt: null,
        usageCount: 0,
      };

      apiKeysCache.unshift(record);
      saveLocalApiKeys(apiKeysCache);

      // Best-effort cloud sync to Firebase RTDB
      const syncedMain = await writeRtdbJson(`api_keys/${record.id}`, record, idToken, 'PUT');
      const syncedHash = await writeRtdbJson(
        `api_key_hashes/${record.keyHash}`,
        {
          id: record.id,
          name: record.name,
          isActive: record.isActive,
          createdAt: record.createdAt,
          createdBy: record.createdBy,
        },
        idToken,
        'PUT'
      );

      res.status(201).json({
        success: true,
        cloudSynced: syncedMain && syncedHash,
        key: record,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: err?.message || 'Lỗi tạo API Key.',
      });
    }
  });

  app.patch('/api/admin/keys/:id', requireAdminAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const authHeader = req.headers['authorization'] as string;
      const idToken = authHeader.slice(7).trim();
      const { id } = req.params;

      let target = apiKeysCache.find((k) => k.id === id);
      if (!target) {
        const remote = await fetchRtdbJson<ApiKeyRecord>(`api_keys/${id}`, idToken);
        if (remote.ok && remote.data) {
          target = remote.data;
          apiKeysCache.push(target);
        }
      }
      if (!target) {
        res.status(404).json({ success: false, error: 'Không tìm thấy API Key.' });
        return;
      }

      if (typeof req.body?.isActive === 'boolean') {
        target.isActive = req.body.isActive;
      }
      if (typeof req.body?.name === 'string' && req.body.name.trim()) {
        target.name = req.body.name.trim();
      }

      saveLocalApiKeys(apiKeysCache);

      const syncedMain = await writeRtdbJson(`api_keys/${target.id}`, target, idToken, 'PUT');
      const syncedHash = await writeRtdbJson(
        `api_key_hashes/${target.keyHash}`,
        {
          id: target.id,
          name: target.name,
          isActive: target.isActive,
          createdAt: target.createdAt,
          createdBy: target.createdBy,
        },
        idToken,
        'PUT'
      );

      res.json({
        success: true,
        cloudSynced: syncedMain && syncedHash,
        key: target,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: err?.message || 'Lỗi cập nhật API Key.',
      });
    }
  });

  app.delete('/api/admin/keys/:id', requireAdminAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const authHeader = req.headers['authorization'] as string;
      const idToken = authHeader.slice(7).trim();
      const { id } = req.params;

      const idx = apiKeysCache.findIndex((k) => k.id === id);
      let removed: ApiKeyRecord | null = null;
      if (idx !== -1) {
        [removed] = apiKeysCache.splice(idx, 1);
        saveLocalApiKeys(apiKeysCache);
      } else {
        const remote = await fetchRtdbJson<ApiKeyRecord>(`api_keys/${id}`, idToken);
        if (remote.ok && remote.data) {
          removed = remote.data;
        }
      }

      if (!removed) {
        res.status(404).json({ success: false, error: 'Không tìm thấy API Key.' });
        return;
      }

      await writeRtdbJson(`api_keys/${removed.id}`, null, idToken, 'DELETE');
      await writeRtdbJson(`api_key_hashes/${removed.keyHash}`, null, idToken, 'DELETE');

      res.json({
        success: true,
        deletedId: removed.id,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: err?.message || 'Lỗi xóa API Key.',
      });
    }
  });

  // -----------------------------------------------------------------
  // ADMIN AUDIO LINK DIAGNOSTICS & BULK REPAIR ENDPOINTS
  // -----------------------------------------------------------------
  type LinkProbeOutcome = {
    url: string;
    ok: boolean;
    status: number | 'ERR';
    reason: string;
    contentType?: string;
    host?: string;
  };

  async function probeAudioUrlServer(rawUrl: string): Promise<LinkProbeOutcome> {
    const normalized = normalizeAudioUrl(rawUrl);
    if (!normalized) {
      return { url: rawUrl, ok: false, status: 'ERR', reason: 'Link trống hoặc không hợp lệ' };
    }
    let host = '';
    try {
      host = new URL(normalized).hostname;
    } catch {
      return { url: normalized, ok: false, status: 'ERR', reason: 'Định dạng URL không hợp lệ' };
    }

    const doProbe = async (method: 'HEAD' | 'GET'): Promise<globalThis.Response> => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      try {
        return await fetch(normalized, {
          method,
          headers: method === 'GET' ? { Range: 'bytes=0-511' } : undefined,
          redirect: 'follow',
          signal: ctrl.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      let r = await doProbe('HEAD');
      if (r.status === 405 || r.status === 501 || r.status === 403) {
        r = await doProbe('GET');
      }
      const ct = (r.headers.get('content-type') || '').toLowerCase();
      const cldErr = r.headers.get('x-cld-error') || '';
      if (!r.ok && r.status !== 206) {
        return {
          url: normalized,
          ok: false,
          status: r.status,
          reason: cldErr ? `HTTP ${r.status}: ${cldErr}` : `HTTP ${r.status}`,
          contentType: ct,
          host,
        };
      }
      if (ct.includes('text/html') || ct.includes('image/gif')) {
        return {
          url: normalized,
          ok: false,
          status: r.status,
          reason: cldErr || `Trả về ${ct} thay vì file âm thanh`,
          contentType: ct,
          host,
        };
      }
      return {
        url: normalized,
        ok: true,
        status: r.status,
        reason: 'OK',
        contentType: ct,
        host,
      };
    } catch (err: any) {
      return {
        url: normalized,
        ok: false,
        status: 'ERR',
        reason: err?.name === 'AbortError' ? 'Timeout (>7s)' : err?.message || 'Lỗi kết nối',
        host,
      };
    }
  }

  function normalizeTitleMatchKey(str: string): string {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
  }

  app.post('/api/admin/audio-links/check', requireAdminAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const authHeader = req.headers['authorization'] as string;
      const idToken = authHeader.slice(7).trim();

      const [songsRes, mastersRes, albumsRes] = await Promise.all([
        fetchRtdbJson<Record<string, RawSong> | RawSong[]>('songs', idToken),
        fetchRtdbJson<Record<string, SongMasterRecord>>('song_masters', idToken),
        fetchRtdbJson<Record<string, any> | any[]>('exclusive_albums', idToken),
      ]);

      const rawSongsMap = songsRes.ok && songsRes.data ? songsRes.data : {};
      const mastersMap = mastersRes.ok && mastersRes.data ? mastersRes.data : {};
      const songEntries: Array<[string, RawSong]> = Array.isArray(rawSongsMap)
        ? rawSongsMap.map((s, idx): [string, RawSong] => [s?.id || `song-${idx + 1}`, s]).filter(([, s]) => Boolean(s))
        : Object.entries(rawSongsMap).filter(([, s]) => Boolean(s));

      // Best-effort check of GitHub repository musicofficial folder for exact backup matches
      let githubFiles: Array<{ name: string; cleanKey: string; url: string }> = [];
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 5000);
        const ghResp = await fetch(
          'https://api.github.com/repos/nokiapro/xuankenofficial/contents/musicofficial',
          { headers: { 'User-Agent': 'XuanKen-Music-Admin' }, signal: ctrl.signal }
        );
        clearTimeout(t);
        if (ghResp.ok) {
          const items = (await ghResp.json()) as any[];
          if (Array.isArray(items)) {
            githubFiles = items
              .filter((f) => f && typeof f.name === 'string' && /\.(mp3|wav)$/i.test(f.name))
              .map((f) => ({
                name: f.name,
                cleanKey: normalizeTitleMatchKey(
                  f.name.replace(/\.(mp3|wav)$/i, '').replace(/-XUANKEN$/i, '')
                ),
                url: `https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/${encodeURIComponent(f.name)}`,
              }));
          }
        }
      } catch {}

      const uniqueUrls = new Set<string>();
      for (const [key, raw] of songEntries) {
        const id = raw?.id || key;
        const m = mastersMap[id];
        for (const u of [
          raw?.demoUrl,
          m?.mp3_128Url || raw?.mp3_128Url,
          m?.mp3Url || raw?.mp3Url || m?.wavUrl || raw?.wavUrl,
        ]) {
          if (typeof u === 'string' && u.trim()) uniqueUrls.add(u.trim());
        }
      }

      const rawAlbumsEntries: Array<[string, any]> = albumsRes.ok && albumsRes.data
        ? Array.isArray(albumsRes.data)
          ? albumsRes.data
              .map((a, idx): [string, any] => [String(idx), a])
              .filter(([, a]) => Boolean(a))
          : Object.entries(albumsRes.data).filter(([, a]) => Boolean(a))
        : [];

      for (const [, alb] of rawAlbumsEntries) {
        const tracks = Array.isArray(alb?.songs)
          ? alb.songs.filter(Boolean)
          : alb?.songs && typeof alb.songs === 'object'
          ? Object.values(alb.songs).filter(Boolean)
          : [];
        for (const t of tracks) {
          for (const u of [t?.demoUrl, t?.mp3_128Url, t?.mp3Url, t?.wavUrl]) {
            if (typeof u === 'string' && u.trim()) uniqueUrls.add(u.trim());
          }
        }
      }

      const probeMap = new Map<string, LinkProbeOutcome>();
      const allUrls = Array.from(uniqueUrls);
      for (let i = 0; i < allUrls.length; i += 12) {
        const batch = allUrls.slice(i, i + 12);
        const results = await Promise.all(batch.map((u) => probeAudioUrlServer(u)));
        batch.forEach((rawU, idx) => {
          probeMap.set(rawU, results[idx]);
        });
      }

      const hostErrorCounts: Record<string, number> = {};
      let healthySongs = 0;
      let brokenSongs = 0;
      let emptySongs = 0;

      const songReports = songEntries
        .map(([key, raw]) => {
          const id = raw?.id || key;
          const m = mastersMap[id];
          const fields = {
            demoUrl: String(raw?.demoUrl || '').trim(),
            mp3_128Url: String(m?.mp3_128Url || raw?.mp3_128Url || '').trim(),
            mp3Url: String(m?.mp3Url || raw?.mp3Url || m?.wavUrl || raw?.wavUrl || '').trim(),
          };
          const probes = {
            demoUrl: fields.demoUrl ? probeMap.get(fields.demoUrl) || null : null,
            mp3_128Url: fields.mp3_128Url ? probeMap.get(fields.mp3_128Url) || null : null,
            mp3Url: fields.mp3Url ? probeMap.get(fields.mp3Url) || null : null,
          };

          const presentProbes = Object.values(probes).filter(Boolean) as LinkProbeOutcome[];
          const hasAnyWorking = presentProbes.some((p) => p.ok);
          const hasAnyBroken = presentProbes.some((p) => !p.ok);
          const isEmpty = presentProbes.length === 0;

          if (isEmpty) emptySongs += 1;
          else if (hasAnyWorking && !hasAnyBroken) healthySongs += 1;
          else brokenSongs += 1;

          for (const p of presentProbes) {
            if (!p.ok) {
              const tag = `${p.host || 'unknown'} (${p.reason})`;
              hostErrorCounts[tag] = (hostErrorCounts[tag] || 0) + 1;
            }
          }

          const titleFull = normalizeTitleMatchKey(raw?.title || '');
          const titleNoParen = normalizeTitleMatchKey(String(raw?.title || '').replace(/\(.*?\)/g, ''));
          const ghMatch =
            githubFiles.find((f) => f.cleanKey === titleFull) ||
            githubFiles.find((f) => titleNoParen.length >= 4 && f.cleanKey === titleNoParen) ||
            null;

          return {
            id,
            stt: typeof raw?.stt === 'number' ? raw.stt : 999999,
            title: raw?.title || 'Bài hát',
            artists: raw?.artists || 'XuanKen',
            price: Number(raw?.price) || 0,
            fields,
            probes,
            hasAnyWorking,
            hasAnyBroken,
            isEmpty,
            githubBackup: ghMatch ? { fileName: ghMatch.name, url: ghMatch.url } : null,
          };
        })
        .sort((a, b) => a.stt - b.stt);

      let healthyAlbumTracks = 0;
      let brokenAlbumTracks = 0;
      let emptyAlbumTracks = 0;
      const albumTrackReports: any[] = [];

      for (const [albKey, alb] of rawAlbumsEntries) {
        const albumId = String(alb?.id || albKey);
        const albumTitle = String(alb?.title || 'Album Nhạc Hay');
        const trackEntries: Array<[string, any]> = Array.isArray(alb?.songs)
          ? alb.songs.map((t: any, idx: number): [string, any] => [String(idx), t]).filter(([, t]: [string, any]) => Boolean(t))
          : alb?.songs && typeof alb.songs === 'object'
          ? Object.entries(alb.songs).filter(([, t]: [string, any]) => Boolean(t))
          : [];

        trackEntries.forEach(([tKey, t], idx) => {
          const trackId = String(t?.id || `${albumId}-track-${tKey || idx + 1}`);
          const fields = {
            demoUrl: String(t?.demoUrl || '').trim(),
            mp3_128Url: String(t?.mp3_128Url || '').trim(),
            mp3Url: String(t?.mp3Url || t?.wavUrl || '').trim(),
          };
          const probes = {
            demoUrl: fields.demoUrl ? probeMap.get(fields.demoUrl) || null : null,
            mp3_128Url: fields.mp3_128Url ? probeMap.get(fields.mp3_128Url) || null : null,
            mp3Url: fields.mp3Url ? probeMap.get(fields.mp3Url) || null : null,
          };

          const presentProbes = Object.values(probes).filter(Boolean) as LinkProbeOutcome[];
          const hasAnyWorking = presentProbes.some((p) => p.ok);
          const hasAnyBroken = presentProbes.some((p) => !p.ok);
          const isEmpty = presentProbes.length === 0;

          if (isEmpty) emptyAlbumTracks += 1;
          else if (hasAnyWorking && !hasAnyBroken) healthyAlbumTracks += 1;
          else brokenAlbumTracks += 1;

          for (const p of presentProbes) {
            if (!p.ok) {
              const tag = `${p.host || 'unknown'} (${p.reason})`;
              hostErrorCounts[tag] = (hostErrorCounts[tag] || 0) + 1;
            }
          }

          const titleFull = normalizeTitleMatchKey(t?.title || '');
          const titleNoParen = normalizeTitleMatchKey(String(t?.title || '').replace(/\(.*?\)/g, ''));
          const ghMatch =
            githubFiles.find((f) => f.cleanKey === titleFull) ||
            githubFiles.find((f) => titleNoParen.length >= 4 && f.cleanKey === titleNoParen) ||
            null;

          albumTrackReports.push({
            id: trackId,
            albumId,
            albumTitle,
            stt: typeof t?.stt === 'number' ? t.stt : idx + 1,
            title: t?.title || 'Track Album',
            artists: t?.artists || alb?.artist || 'XuanKen',
            fields,
            probes,
            hasAnyWorking,
            hasAnyBroken,
            isEmpty,
            githubBackup: ghMatch ? { fileName: ghMatch.name, url: ghMatch.url } : null,
          });
        });
      }

      const computeTierStats = (
        items: Array<{
          fields: { demoUrl: string; mp3_128Url: string; mp3Url: string };
          probes: {
            demoUrl: LinkProbeOutcome | null;
            mp3_128Url: LinkProbeOutcome | null;
            mp3Url: LinkProbeOutcome | null;
          };
        }>
      ) => {
        const countField = (field: 'demoUrl' | 'mp3_128Url' | 'mp3Url') => {
          let ok = 0;
          let broken = 0;
          let empty = 0;
          for (const item of items) {
            const u = item.fields[field];
            const p = item.probes[field];
            if (!u) empty += 1;
            else if (p?.ok) ok += 1;
            else broken += 1;
          }
          return { total: items.length, ok, broken, empty };
        };
        return {
          demo: countField('demoUrl'),
          mp3_128: countField('mp3_128Url'),
          mp3_320: countField('mp3Url'),
        };
      };

      const songsTierStats = computeTierStats(songReports);
      const albumsTierStats = computeTierStats(albumTrackReports);

      res.json({
        success: true,
        checkedAt: new Date().toISOString(),
        summary: {
          totalSongs: songReports.length,
          healthySongs,
          brokenSongs,
          emptySongs,
          totalAlbums: rawAlbumsEntries.length,
          totalAlbumTracks: albumTrackReports.length,
          healthyAlbumTracks,
          brokenAlbumTracks: brokenAlbumTracks + emptyAlbumTracks,
          emptyAlbumTracks,
          githubFilesCount: githubFiles.length,
          githubMatchedCount: songReports.filter((s) => Boolean(s.githubBackup)).length,
          githubAlbumMatchedCount: albumTrackReports.filter((s) => Boolean(s.githubBackup)).length,
          hostErrors: hostErrorCounts,
          linkStats: {
            songs: songsTierStats,
            albums: {
              totalAlbums: rawAlbumsEntries.length,
              totalTracks: albumTrackReports.length,
              healthyTracks: healthyAlbumTracks,
              brokenTracks: brokenAlbumTracks,
              emptyTracks: emptyAlbumTracks,
              ...albumsTierStats,
            },
          },
        },
        songs: songReports,
        albumTracks: albumTrackReports,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: err?.message || 'Lỗi kiểm tra link bài hát.',
      });
    }
  });

  app.post('/api/admin/audio-links/bulk-replace', requireAdminAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const authHeader = req.headers['authorization'] as string;
      const idToken = authHeader.slice(7).trim();

      const [songsRes, mastersRes, albumsRes] = await Promise.all([
        fetchRtdbJson<Record<string, RawSong> | RawSong[]>('songs', idToken),
        fetchRtdbJson<Record<string, SongMasterRecord>>('song_masters', idToken),
        fetchRtdbJson<Record<string, any> | any[]>('exclusive_albums', idToken),
      ]);

      if (!songsRes.ok || !songsRes.data) {
        res.status(500).json({ success: false, error: 'Không thể đọc danh sách bài hát từ Firebase.' });
        return;
      }

      const rawSongsMap = songsRes.data;
      const mastersMap = mastersRes.ok && mastersRes.data ? mastersRes.data : {};
      const entries: Array<[string, RawSong]> = Array.isArray(rawSongsMap)
        ? rawSongsMap.map((s, idx): [string, RawSong] => [s?.id || `song-${idx + 1}`, s]).filter(([, s]) => Boolean(s))
        : Object.entries(rawSongsMap).filter(([, s]) => Boolean(s));

      const rawAlbumsMap = albumsRes.ok && albumsRes.data ? albumsRes.data : {};
      const albumEntries: Array<[string, any]> = Array.isArray(rawAlbumsMap)
        ? rawAlbumsMap.map((a, idx): [string, any] => [String(idx), a]).filter(([, a]) => Boolean(a))
        : Object.entries(rawAlbumsMap).filter(([, a]) => Boolean(a));

      const mode = req.body?.mode === 'updates' ? 'updates' : 'replace';
      const updatedSongIds: string[] = [];
      const patchedSongs: Array<{
        id: string;
        demoUrl?: string;
        mp3_128Url?: string;
        mp3Url?: string;
      }> = [];
      const patchedAlbumTracks: Array<{
        albumId: string;
        trackId: string;
        demoUrl?: string;
        mp3_128Url?: string;
        mp3Url?: string;
      }> = [];

      if (mode === 'replace') {
        const findText = typeof req.body?.findText === 'string' ? req.body.findText.trim() : '';
        const replaceText = typeof req.body?.replaceText === 'string' ? req.body.replaceText.trim() : '';
        const includeSongs = req.body?.includeSongs !== false;
        const includeAlbums = req.body?.includeAlbums !== false;
        const allowedFields = new Set(['demoUrl', 'mp3_128Url', 'mp3Url']);
        const targetFields: string[] = Array.isArray(req.body?.fields)
          ? req.body.fields.filter((f: any) => allowedFields.has(String(f)))
          : ['demoUrl', 'mp3_128Url', 'mp3Url'];

        if (!findText) {
          res.status(400).json({ success: false, error: 'Vui lòng nhập chuỗi link cũ cần tìm.' });
          return;
        }

        if (includeSongs) {
          for (const [key, raw] of entries) {
            const songId = raw?.id || key;
            const isPaid = (Number(raw?.price) || 0) > 0;
            const master = mastersMap[songId] || {};
            const songPatch: Record<string, any> = {};
            const masterPatch: Record<string, any> = {};
            let changed = false;

            for (const f of targetFields) {
              if (f === 'demoUrl') {
                const cur = String((raw as any)?.[f] || '');
                if (cur.includes(findText)) {
                  const next = cur.split(findText).join(replaceText);
                  songPatch[f] = next;
                  changed = true;
                }
              } else {
                const cur = String((master as any)?.[f] || (raw as any)?.[f] || '');
                if (cur.includes(findText)) {
                  const next = cur.split(findText).join(replaceText);
                  masterPatch[f] = next;
                  songPatch[f] = isPaid ? '' : next;
                  changed = true;
                }
              }
            }

            if (changed) {
              if (Object.keys(masterPatch).length > 0) {
                await writeRtdbJson(
                  `song_masters/${songId}`,
                  {
                    id: songId,
                    price: Math.max(0, Number(raw?.price) || 0),
                    ...masterPatch,
                    updatedAt: new Date().toISOString(),
                  },
                  idToken,
                  'PATCH'
                );
              }
              if (Object.keys(songPatch).length > 0) {
                await writeRtdbJson(`songs/${key}`, songPatch, idToken, 'PATCH');
              }
              updatedSongIds.push(songId);
              patchedSongs.push({ id: songId, ...songPatch, ...masterPatch });
            }
          }
        }

        if (includeAlbums) {
          for (const [albKey, alb] of albumEntries) {
            const albumId = String(alb?.id || albKey);
            const isSongsArray = Array.isArray(alb?.songs);
            const tracksList = isSongsArray
              ? [...alb.songs]
              : alb?.songs && typeof alb.songs === 'object'
              ? { ...alb.songs }
              : null;
            if (!tracksList) continue;

            let albumChanged = false;
            const iterKeys = isSongsArray
              ? tracksList.map((_: any, i: number) => i)
              : Object.keys(tracksList);

            for (const tKey of iterKeys) {
              const track = tracksList[tKey];
              if (!track || typeof track !== 'object') continue;
              const trackId = String(track.id || `${albumId}-track-${tKey}`);
              const trackPatch: Record<string, any> = {};
              let trackChanged = false;

              for (const f of targetFields) {
                const cur = String(track[f] || '');
                if (cur.includes(findText)) {
                  trackPatch[f] = cur.split(findText).join(replaceText);
                  trackChanged = true;
                }
              }

              if (trackChanged) {
                tracksList[tKey] = { ...track, ...trackPatch };
                albumChanged = true;
                patchedAlbumTracks.push({ albumId, trackId, ...trackPatch });
              }
            }

            if (albumChanged) {
              await writeRtdbJson(`exclusive_albums/${albKey}/songs`, tracksList, idToken, 'PUT');
            }
          }
        }
      } else {
        const updates: any[] = Array.isArray(req.body?.updates) ? req.body.updates : [];
        const albumUpdates: any[] = Array.isArray(req.body?.albumUpdates) ? req.body.albumUpdates : [];
        if (updates.length === 0 && albumUpdates.length === 0) {
          res.status(400).json({ success: false, error: 'Danh sách cập nhật trống.' });
          return;
        }

        const entryById = new Map<string, { key: string; raw: RawSong }>();
        for (const [k, r] of entries) {
          entryById.set(r?.id || k, { key: k, raw: r });
        }

        for (const item of updates) {
          const songId = typeof item?.songId === 'string' ? item.songId.trim() : '';
          const found = entryById.get(songId);
          if (!found) continue;
          const isPaid = (Number(found.raw?.price) || 0) > 0;
          const songPatch: Record<string, any> = {};
          const masterPatch: Record<string, any> = {};

          if (typeof item.demoUrl === 'string') songPatch.demoUrl = normalizeAudioUrl(item.demoUrl);
          if (typeof item.mp3_128Url === 'string') {
            const clean128 = normalizeAudioUrl(item.mp3_128Url);
            masterPatch.mp3_128Url = clean128;
            songPatch.mp3_128Url = isPaid ? '' : clean128;
          }
          if (typeof item.mp3Url === 'string') {
            const cleanMp3 = normalizeAudioUrl(item.mp3Url);
            masterPatch.mp3Url = cleanMp3;
            songPatch.mp3Url = isPaid ? '' : cleanMp3;
          }

          if (Object.keys(masterPatch).length > 0) {
            await writeRtdbJson(
              `song_masters/${songId}`,
              {
                id: songId,
                price: Math.max(0, Number(found.raw?.price) || 0),
                ...masterPatch,
                updatedAt: new Date().toISOString(),
              },
              idToken,
              'PATCH'
            );
          }
          if (Object.keys(songPatch).length > 0) {
            await writeRtdbJson(`songs/${found.key}`, songPatch, idToken, 'PATCH');
          }
          if (Object.keys(songPatch).length > 0 || Object.keys(masterPatch).length > 0) {
            updatedSongIds.push(songId);
            patchedSongs.push({ id: songId, ...songPatch, ...masterPatch });
          }
        }

        if (albumUpdates.length > 0) {
          const albumUpdatesByAlbum = new Map<string, any[]>();
          for (const au of albumUpdates) {
            const aId = String(au?.albumId || '').trim();
            if (!aId) continue;
            const arr = albumUpdatesByAlbum.get(aId) || [];
            arr.push(au);
            albumUpdatesByAlbum.set(aId, arr);
          }

          for (const [albKey, alb] of albumEntries) {
            const albumId = String(alb?.id || albKey);
            const targetUpdates = albumUpdatesByAlbum.get(albumId);
            if (!targetUpdates || targetUpdates.length === 0) continue;

            const isSongsArray = Array.isArray(alb?.songs);
            const tracksList = isSongsArray
              ? [...alb.songs]
              : alb?.songs && typeof alb.songs === 'object'
              ? { ...alb.songs }
              : null;
            if (!tracksList) continue;

            let albumChanged = false;
            const iterKeys = isSongsArray
              ? tracksList.map((_: any, i: number) => i)
              : Object.keys(tracksList);

            for (const au of targetUpdates) {
              const targetTrackId = String(au?.trackId || '').trim();
              if (!targetTrackId) continue;

              for (const tKey of iterKeys) {
                const track = tracksList[tKey];
                if (!track || typeof track !== 'object') continue;
                const trackId = String(track.id || `${albumId}-track-${tKey}`);
                if (trackId !== targetTrackId) continue;

                const trackPatch: Record<string, any> = {};
                if (typeof au.demoUrl === 'string') trackPatch.demoUrl = normalizeAudioUrl(au.demoUrl);
                if (typeof au.mp3_128Url === 'string') trackPatch.mp3_128Url = normalizeAudioUrl(au.mp3_128Url);
                if (typeof au.mp3Url === 'string') trackPatch.mp3Url = normalizeAudioUrl(au.mp3Url);

                if (Object.keys(trackPatch).length > 0) {
                  tracksList[tKey] = { ...track, ...trackPatch };
                  albumChanged = true;
                  patchedAlbumTracks.push({ albumId, trackId, ...trackPatch });
                }
              }
            }

            if (albumChanged) {
              await writeRtdbJson(`exclusive_albums/${albKey}/songs`, tracksList, idToken, 'PUT');
            }
          }
        }
      }

      catalogCache.clear();
      res.json({
        success: true,
        updatedCount: updatedSongIds.length + patchedAlbumTracks.length,
        updatedSongCount: updatedSongIds.length,
        updatedAlbumTrackCount: patchedAlbumTracks.length,
        updatedSongIds,
        patchedSongs,
        patchedAlbumTracks,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: err?.message || 'Lỗi cập nhật hàng loạt link bài hát.',
      });
    }
  });

  // -----------------------------------------------------------------
  // SIGNED AUDIO STREAM PROXY (SUPPORTS RANGE SEEKING FOR PLAYERS)
  // -----------------------------------------------------------------
  app.get(['/api/v1/stream/:id', '/api/stream/:id'], async (req: Request, res: Response) => {
    try {
      const songId = String(req.params.id || '').trim();
      const qualityRaw = String(req.query.q || 'demo').trim();
      const quality: StreamQuality =
        qualityRaw === '320' || qualityRaw === 'wav'
          ? '320'
          : qualityRaw === '128'
          ? '128'
          : 'demo';
      const uid = String(req.query.uid || 'guest');
      const grantId = String(req.query.g || '');
      const exp = Number(req.query.exp || 0);
      const sig = String(req.query.sig || '');
      const isDownload = req.query.download === '1' || req.query.download === 'true';

      if (!verifyStreamSignature(songId, quality, uid, grantId, exp, sig)) {
        res.status(403).json({
          success: false,
          code: 'STREAM_SIGNATURE_INVALID',
          error: 'Link phát nhạc không hợp lệ hoặc đã hết hạn. Vui lòng gọi GET /api/v1/songs/:id/stream để lấy link mới.',
        });
        return;
      }

      const grant = streamGrantCache.get(grantId);
      let targetUrl = grant && grant.songId === songId ? grant.url : '';
      let songTitle = grant?.title || songId;
      let songArtists = grant?.artists || 'XuanKen';
      let songData: RawSong | null = null;

      const loadSongRecord = async () => {
        if (songData) return songData;
        const songRes = await fetchRtdbJson<RawSong>(`songs/${songId}`);
        if (songRes.ok && songRes.data) {
          songData = songRes.data;
          songTitle = songData.title || songTitle;
          songArtists = songData.artists || songArtists;
        }
        return songData;
      };

      // Fallback if container restarted while signed URL is still valid (only resolve full links for free songs without grant)
      if (!targetUrl) {
        const raw = await loadSongRecord();
        if (raw) {
          const isFreeSong = (Number(raw.price) || 0) <= 0;
          if (quality === 'demo') {
            targetUrl = normalizeAudioUrl(raw.demoUrl);
          } else if (isFreeSong) {
            targetUrl =
              quality === '320'
                ? normalizeAudioUrl(raw.mp3Url || raw.wavUrl || raw.mp3_128Url || raw.demoUrl)
                : normalizeAudioUrl(raw.mp3_128Url || raw.mp3Url || raw.demoUrl);
          }
        }
      }

      if (!targetUrl) {
        res.status(404).json({
          success: false,
          error: 'Phiên phát nhạc đã hết hạn trên máy chủ. Vui lòng gọi lại /api/v1/songs/:id/stream.',
        });
        return;
      }

      const upstreamHeaders: Record<string, string> = {};
      if (typeof req.headers.range === 'string' && req.headers.range) {
        upstreamHeaders.Range = req.headers.range;
      }

      // Build ordered candidate list so a dead primary link (e.g. disabled Cloudinary) falls back gracefully
      const candidateUrls: string[] = [normalizeAudioUrl(targetUrl)].filter(Boolean);
      const raw = await loadSongRecord();
      if (raw) {
        const isFreeSong = (Number(raw.price) || 0) <= 0;
        const extraFallbacks = [normalizeAudioUrl(raw.demoUrl)];
        if (isFreeSong) {
          extraFallbacks.unshift(
            normalizeAudioUrl(raw.mp3Url || raw.wavUrl),
            normalizeAudioUrl(raw.mp3_128Url)
          );
        }
        for (const fb of extraFallbacks) {
          if (fb && !candidateUrls.includes(fb)) {
            candidateUrls.push(fb);
          }
        }
      }

      let upstreamRes: globalThis.Response | null = null;
      let lastUpstreamError = '';
      for (const candidate of candidateUrls) {
        try {
          const attempt = await fetch(candidate, {
            method: req.method === 'HEAD' ? 'HEAD' : 'GET',
            headers: upstreamHeaders,
          });
          const ct = (attempt.headers.get('content-type') || '').toLowerCase();
          const cldErr = attempt.headers.get('x-cld-error') || '';
          const isValidAudio =
            (attempt.ok || attempt.status === 206) &&
            !ct.includes('text/html') &&
            !ct.includes('image/gif');
          if (isValidAudio) {
            upstreamRes = attempt;
            break;
          }
          lastUpstreamError = cldErr
            ? `HTTP ${attempt.status}: ${cldErr}`
            : `HTTP ${attempt.status} (${ct || 'unknown'})`;
        } catch (err: any) {
          lastUpstreamError = err?.message || 'Fetch error';
        }
      }

      if (!upstreamRes) {
        res.status(502).json({
          success: false,
          code: 'UPSTREAM_AUDIO_UNAVAILABLE',
          error: `Link tệp âm thanh nguồn không khả dụng (${lastUpstreamError || '401/404'}).`,
        });
        return;
      }

      const ext = 'mp3';
      const defaultMime = 'audio/mpeg';
      const contentType = upstreamRes.headers.get('content-type') || defaultMime;
      const contentLength = upstreamRes.headers.get('content-length');
      const contentRange = upstreamRes.headers.get('content-range');
      const acceptRanges = upstreamRes.headers.get('accept-ranges') || 'bytes';

      res.status(upstreamRes.status);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', acceptRanges);
      res.setHeader('Cache-Control', 'private, max-age=300');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (contentRange) res.setHeader('Content-Range', contentRange);

      if (isDownload) {
        const cleanTitle = songTitle.replace(/[\\/:*?"<>|]/g, '').trim() || songId;
        const cleanArtists = songArtists.replace(/[\\/:*?"<>|]/g, '').trim() || 'XuanKen';
        const fileName = `[XuanKen Music] ${cleanTitle} - ${cleanArtists}.${ext}`;
        res.setHeader(
          'Content-Disposition',
          `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`
        );
      }

      if (req.method === 'HEAD' || !upstreamRes.body) {
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(upstreamRes.body as any);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
        else res.destroy();
      });
      nodeStream.pipe(res);
    } catch (err: any) {
      if (!res.headersSent) {
        res.status(500).json({ success: false, error: err?.message || 'Lỗi phát luồng âm thanh.' });
      }
    }
  });

  // -----------------------------------------------------------------
  // PUBLIC / MOBILE MUSIC API ROUTER (STRICTLY PROTECTED BY ADMIN API KEY)
  // -----------------------------------------------------------------
  const publicRouter = express.Router();
  publicRouter.use(requireApiKey);
  publicRouter.use(resolveOptionalUserContext);

  publicRouter.get(['/', '/info'], (req: AuthenticatedApiRequest, res: Response) => {
    res.json({
      success: true,
      service: 'XuanKen Music API (ZingMP3/NCT Compact Architecture)',
      version: '2.1.0',
      authenticatedAs: req.apiKeyMeta,
      userSession: req.userContext
        ? {
            authenticated: true,
            uid: req.userContext.uid,
            email: req.userContext.email,
            displayName: req.userContext.displayName,
            balance: req.userContext.balance,
            purchasedCount: req.userContext.purchasedSongIds.length,
            isAdmin: req.userContext.isAdmin,
          }
        : { authenticated: false },
      rules: {
        compactLists:
          'Các API danh sách (/home, /songs, /charts, /search) trả về dữ liệu gọn nhẹ và tự động ẩn link 128kbps & 320kbps của bài trả phí (chỉ trả demoUrl). Khi bấm nghe bài nào mới gọi GET /api/v1/songs/:id/stream để lấy link phát bảo mật có chữ ký (streamUrls: demo, mp3_128, mp3_320).',
        purchasedAudio:
          'Khi gửi kèm x-user-token (hoặc Bearer idToken cùng x-api-key) của tài khoản đã mua bài hát, /songs/:id/stream và /songs/:id/download tự động mở khóa chất lượng MP3 128kbps & MP3 320kbps.',
        personalPlaylists:
          'Playlist cá nhân riêng tư theo từng tài khoản. Không có tài khoản hoặc tài khoản khác không thể xem playlist cá nhân của người khác.',
        verifiedArtists:
          'Mỗi nghệ sĩ có trường isVerified (boolean). Mọi bài hát và album trả về đều kèm artistVerified (boolean), verifiedArtists (string[]), và artistDetails ([{ id, name, isVerified, avatarUrl }]). Ngoài ra /home và /artists trả về verifiedArtistNames (string[]) để app Android hiển thị dấu tích xanh cạnh tên ca sĩ.',
      },
      endpoints: [
        'GET  /api/v1/home',
        'GET  /api/v1/search?q=...',
        'POST /api/v1/auth/login',
        'POST /api/v1/auth/refresh',
        'GET|PATCH /api/v1/me',
        'GET|PATCH /api/v1/me/settings',
        'GET|POST /api/v1/me/checkin',
        'POST /api/v1/me/likes (song & album)',
        'POST /api/v1/me/album-likes',
        'GET|POST /api/v1/me/blocks & DELETE /api/v1/me/blocks/:songId',
        'GET  /api/v1/songs',
        'GET  /api/v1/songs/resolve-link?url=... (giải mã link bài hát /:slug/:code.html hoặc deep link)',
        'GET  /api/v1/songs/:id',
        'GET  /api/v1/songs/:id/share (lấy link chia sẻ chuẩn web & deep link app mobile)',
        'GET  /api/v1/songs/:id/stream',
        'GET  /api/v1/songs/:id/download',
        'POST /api/v1/songs/:id/play',
        'POST /api/v1/songs/:id/report',
        'POST /api/v1/songs/:id/purchase',
        'GET|POST /api/v1/purchases',
        'GET  /api/v1/vouchers',
        'GET  /api/v1/vouchers/validate',
        'GET|POST /api/v1/playlists',
        'GET|PATCH|DELETE /api/v1/playlists/:id',
        'GET  /api/v1/albums & /api/v1/albums/:id',
        'GET  /api/v1/artists (danh sách ca sĩ ?q=&verified=&following=&page=&limit=)',
        'GET  /api/v1/artists/detail?name=... (thông tin chi tiết ca sĩ theo tên hoặc id)',
        'GET  /api/v1/artists/:id & GET /api/v1/artists/:id/songs (chi tiết ca sĩ & bài hát)',
        'POST /api/v1/artists/:id/follow & GET /api/v1/me/following-artists (theo dõi ca sĩ)',
        'GET  /api/v1/charts',
        'GET  /api/v1/site',
      ],
    });
  });

  // -----------------------------------------------------------------
  // HOME BOOTSTRAP & UNIFIED SEARCH (1-CALL MOBILE ENTRYPOINTS)
  // -----------------------------------------------------------------
  publicRouter.get('/home', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const user = req.userContext;
      const { page, limit } = parsePaginationParams(req.query, 10, 100);
      const weekKey = getCurrentWeekKey();

      const [songs, albums, artists, settings, weeklyRaw, vouchersRaw] = await Promise.all([
        getAllSongsForUser(user),
        getAllAlbumsForUser(user),
        getAllPublicArtists(),
        fetchCachedRtdb<Record<string, unknown>>('site_settings'),
        fetchCachedRtdb<Record<string, number>>(`weekly_plays/${weekKey}`),
        fetchCachedRtdb<Record<string, any> | any[]>('vouchers'),
      ]);

      const artistMap = buildArtistLookup(artists);
      const verifiedArtistNames = artists.filter((a) => a.isVerified).map((a) => a.name);

      const blockedSet = new Set(user?.blockedSongIds || []);
      const visibleSongs = songs.filter((s) => !blockedSet.has(s.id));

      const alphabeticalSongsAll = [...visibleSongs]
        .sort((a, b) => a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' }))
        .map((s) => toCompactSong(s, false, artistMap));
      const songsPaged = paginateArray(alphabeticalSongsAll, page, limit);

      const newReleasesAll = [...visibleSongs]
        .sort((a, b) => (b.stt ?? 0) - (a.stt ?? 0))
        .map((s) => toCompactSong(s, false, artistMap));
      const newReleasesPaged = paginateArray(newReleasesAll, page, limit);

      const topChartsAll = [...visibleSongs]
        .sort((a, b) => b.playCount - a.playCount)
        .map((s) => toCompactSong(s, false, artistMap));
      const topChartsPaged = paginateArray(topChartsAll, page, limit);

      const weeklyMap = weeklyRaw && typeof weeklyRaw === 'object' ? weeklyRaw : {};
      const weeklyTopAll = [...visibleSongs]
        .map((s) => ({
          ...toCompactSong(s, false, artistMap),
          weeklyPlayCount: Number(weeklyMap[s.id] || 0),
        }))
        .sort((a, b) => b.weeklyPlayCount - a.weeklyPlayCount || b.playCount - a.playCount);
      const weeklyTopPaged = paginateArray(weeklyTopAll, page, limit);

      const freeSongsAll = visibleSongs
        .filter((s) => !s.isPaid)
        .map((s) => toCompactSong(s, false, artistMap));
      const freeSongsPaged = paginateArray(freeSongsAll, page, limit);

      const paidSongsAll = visibleSongs
        .filter((s) => s.isPaid)
        .map((s) => toCompactSong(s, false, artistMap));
      const paidSongsPaged = paginateArray(paidSongsAll, page, limit);

      const featuredAlbumsAll = albums.map((a) => ({
        id: a.id,
        title: a.title,
        artist: a.artist,
        ...resolveArtistsMeta(a.artist, artistMap),
        coverImage: a.coverImage,
        description: a.description,
        releaseYear: a.releaseYear,
        genre: a.genre,
        trackCount: a.trackCount,
        isLiked: Boolean(user?.likedAlbumIds.includes(a.id)),
      }));
      const featuredAlbumsPaged = paginateArray(featuredAlbumsAll, page, limit);

      const followedArtistSet = new Set(user?.followedArtists || []);
      const enrichedArtists = artists.map((a) =>
        formatPublicArtistProfile(a, followedArtistSet.has(normalizeArtistKey(a.name)))
      );
      const artistsPaged = paginateArray(enrichedArtists, page, limit);

      const voucherList: any[] = vouchersRaw
        ? Array.isArray(vouchersRaw)
          ? vouchersRaw.filter(Boolean)
          : Object.values(vouchersRaw).filter(Boolean)
        : [];
      const usedSet = new Set((user?.usedVoucherCodes || []).map((c) => c.toUpperCase()));
      const activeVouchers = voucherList
        .filter((v) => v && v.isActive !== false && v.code)
        .map((v) => ({
          id: v.id,
          code: String(v.code).toUpperCase(),
          discountType: v.discountType,
          discountValue: v.discountValue,
          minSpend: v.minSpend || 0,
          description: v.description || '',
          alreadyUsed: usedSet.has(String(v.code).toUpperCase()),
        }));

      res.json({
        success: true,
        authenticated: Boolean(user),
        weekKey,
        page,
        limit,
        total: songsPaged.meta.total,
        totalPages: songsPaged.meta.totalPages,
        hasMore: songsPaged.meta.hasMore,
        nextPage: songsPaged.meta.nextPage,
        verifiedArtistNames,
        site: {
          ...(normalizeSiteSettingsResponse(settings) || {
            siteName: '',
            siteSlogan: '',
          }),
          appDeepLinkConfig: extractAppDeepLinkConfig(settings),
        },
        user: user
          ? {
              uid: user.uid,
              email: user.email,
              displayName: user.displayName,
              avatarUrl: user.member?.avatarUrl || null,
              balance: user.balance,
              purchasedSongIds: user.purchasedSongIds,
              likedSongIds: user.likedSongIds,
              likedAlbumIds: user.likedAlbumIds,
              blockedSongIds: user.blockedSongIds,
              role: user.isAdmin ? 'admin' : 'user',
            }
          : null,
        pricingSummary: {
          totalSongs: visibleSongs.length,
          freeCount: freeSongsAll.length,
          paidCount: paidSongsAll.length,
        },
        songs: songsPaged.data,
        sections: {
          songs: songsPaged.data,
          featuredAlbums: featuredAlbumsPaged.data,
          newReleases: newReleasesPaged.data,
          topCharts: topChartsPaged.data,
          weeklyTop: weeklyTopPaged.data,
          freeSongs: freeSongsPaged.data,
          paidSongs: paidSongsPaged.data,
          artists: artistsPaged.data,
          activeVouchers,
        },
        pagination: {
          page,
          limit,
          total: songsPaged.meta.total,
          totalPages: songsPaged.meta.totalPages,
          hasMore: songsPaged.meta.hasMore,
          nextPage: songsPaged.meta.nextPage,
          sections: {
            songs: songsPaged.meta,
            featuredAlbums: featuredAlbumsPaged.meta,
            newReleases: newReleasesPaged.meta,
            topCharts: topChartsPaged.meta,
            weeklyTop: weeklyTopPaged.meta,
            freeSongs: freeSongsPaged.meta,
            paidSongs: paidSongsPaged.meta,
            artists: artistsPaged.meta,
          },
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tải dữ liệu Trang chủ.' });
    }
  });

  publicRouter.get('/search', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const { page, limit } = parsePaginationParams(req.query, 10, 100);
      const user = req.userContext;

      const [songs, albums, artists] = await Promise.all([
        getAllSongsForUser(user),
        getAllAlbumsForUser(user),
        getAllPublicArtists(),
      ]);

      const artistMap = buildArtistLookup(artists);
      const verifiedArtistNames = artists.filter((a) => a.isVerified).map((a) => a.name);

      const blockedSet = new Set(user?.blockedSongIds || []);
      const allMatchedSongs = songs
        .filter((s) => !blockedSet.has(s.id))
        .filter((s) =>
          !q
            ? true
            : s.title.toLowerCase().includes(q) ||
              s.artists.toLowerCase().includes(q) ||
              s.album.toLowerCase().includes(q) ||
              s.composer.toLowerCase().includes(q) ||
              s.genre.toLowerCase().includes(q)
        )
        .map((s) => toCompactSong(s, false, artistMap));
      const songsPaged = paginateArray(allMatchedSongs, page, limit);

      const allMatchedAlbums = albums
        .filter((a) =>
          !q
            ? true
            : a.title.toLowerCase().includes(q) ||
              a.artist.toLowerCase().includes(q) ||
              a.genre.toLowerCase().includes(q)
        )
        .map((a) => ({
          id: a.id,
          title: a.title,
          artist: a.artist,
          ...resolveArtistsMeta(a.artist, artistMap),
          coverImage: a.coverImage,
          genre: a.genre,
          releaseYear: a.releaseYear,
          trackCount: a.trackCount,
        }));
      const albumsPaged = paginateArray(allMatchedAlbums, page, limit);

      const allMatchedAlbumTracks = q
        ? albums
            .flatMap((a) =>
              a.songs.map((track) => ({
                ...track,
                albumTitle: a.title,
              }))
            )
            .filter(
              (t) =>
                !blockedSet.has(t.id) &&
                (t.title.toLowerCase().includes(q) || t.artists.toLowerCase().includes(q))
            )
            .map((t) => ({
              id: t.id,
              albumId: t.albumId,
              albumTitle: t.albumTitle,
              title: t.title,
              artists: t.artists,
              ...resolveArtistsMeta(t.artists, artistMap),
              duration: t.duration,
              coverImage: t.coverImage,
              price: t.price,
              isFree: t.isFree,
              isPaid: t.isPaid,
              pricingType: t.pricingType,
              isPurchased: t.isPurchased,
              requiresPurchase: t.requiresPurchase,
              demoUrl: t.demoUrl,
              mp3_128Url: t.mp3_128Url,
            }))
        : [];
      const albumTracksPaged = paginateArray(allMatchedAlbumTracks, page, limit);

      const followedArtistSet = new Set(req.userContext?.followedArtists || []);
      const allMatchedArtists = artists
        .filter((art: any) =>
          !q
            ? true
            : String(art?.name || '').toLowerCase().includes(q) ||
              String(art?.realName || '').toLowerCase().includes(q) ||
              String(art?.hometown || '').toLowerCase().includes(q)
        )
        .map((art) =>
          formatPublicArtistProfile(art, followedArtistSet.has(normalizeArtistKey(art.name)))
        );
      const artistsPaged = paginateArray(allMatchedArtists, page, limit);

      const hasMoreAny =
        songsPaged.meta.hasMore ||
        albumsPaged.meta.hasMore ||
        albumTracksPaged.meta.hasMore ||
        artistsPaged.meta.hasMore;

      res.json({
        success: true,
        query: q,
        page,
        limit,
        hasMore: hasMoreAny,
        nextPage: hasMoreAny ? page + 1 : null,
        verifiedArtistNames,
        data: {
          songs: songsPaged.data,
          albums: albumsPaged.data,
          albumTracks: albumTracksPaged.data,
          artists: artistsPaged.data,
        },
        totals: {
          songs: allMatchedSongs.length,
          albums: allMatchedAlbums.length,
          albumTracks: allMatchedAlbumTracks.length,
          artists: allMatchedArtists.length,
        },
        pagination: {
          page,
          limit,
          hasMore: hasMoreAny,
          nextPage: hasMoreAny ? page + 1 : null,
          songs: songsPaged.meta,
          albums: albumsPaged.meta,
          albumTracks: albumTracksPaged.meta,
          artists: artistsPaged.meta,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tìm kiếm tổng hợp.' });
    }
  });

  // -----------------------------------------------------------------
  // USER ACCOUNT SYNC (SHARED WITH WEB FIREBASE ACCOUNTS - LOGIN ONLY)
  // -----------------------------------------------------------------
  publicRouter.post('/auth/login', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!email || !password) {
        res.status(400).json({
          success: false,
          error: 'Vui lòng nhập đầy đủ email và mật khẩu.',
        });
        return;
      }

      const authRes = await signInFirebaseEmail(email, password);
      if (!authRes.ok) {
        res.status(authRes.status).json({
          success: false,
          code: authRes.code,
          error: authRes.error,
        });
        return;
      }

      const userCtx = await loadOrInitUserContext(
        authRes.uid,
        authRes.email,
        authRes.idToken,
        authRes.displayName
      );

      res.json({
        success: true,
        idToken: authRes.idToken,
        refreshToken: authRes.refreshToken,
        expiresIn: authRes.expiresIn,
        user: {
          uid: userCtx.uid,
          email: userCtx.email,
          displayName: userCtx.displayName,
          avatarUrl: userCtx.member?.avatarUrl || null,
          balance: userCtx.balance,
          purchasedSongIds: userCtx.purchasedSongIds,
          likedSongIds: userCtx.likedSongIds,
          likedAlbumIds: userCtx.likedAlbumIds,
          blockedSongIds: userCtx.blockedSongIds,
          usedVoucherCodes: userCtx.usedVoucherCodes,
          settings: {
            theme: userCtx.theme,
            crossfadeDuration: userCtx.crossfadeDuration,
            preferredAudioFormat: userCtx.preferredAudioFormat,
          },
          role: userCtx.isAdmin ? 'admin' : 'user',
          createdAt: userCtx.member?.createdAt || null,
        },
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: err?.message || 'Lỗi đăng nhập tài khoản.',
      });
    }
  });

  publicRouter.post('/auth/refresh', async (req: Request, res: Response) => {
    try {
      const refreshToken =
        typeof req.body?.refreshToken === 'string' ? req.body.refreshToken.trim() : '';
      if (!refreshToken) {
        res.status(400).json({
          success: false,
          error: 'Thiếu refreshToken.',
        });
        return;
      }
      const refreshed = await refreshFirebaseToken(refreshToken);
      if (!refreshed.ok) {
        res.status(refreshed.status).json({
          success: false,
          error: refreshed.error,
        });
        return;
      }
      res.json({
        success: true,
        idToken: refreshed.idToken,
        refreshToken: refreshed.refreshToken,
        expiresIn: refreshed.expiresIn,
        uid: refreshed.uid,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: err?.message || 'Lỗi làm mới phiên đăng nhập.',
      });
    }
  });

  publicRouter.get('/me', requireUserAuth, (req: AuthenticatedApiRequest, res: Response) => {
    const user = req.userContext!;
    res.json({
      success: true,
      user: {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        avatarUrl: user.member?.avatarUrl || null,
        balance: user.balance,
        purchasedSongIds: user.purchasedSongIds,
        likedSongIds: user.likedSongIds,
        likedAlbumIds: user.likedAlbumIds,
        blockedSongIds: user.blockedSongIds,
        followedArtists: user.followedArtists,
        usedVoucherCodes: user.usedVoucherCodes,
        settings: {
          theme: user.theme,
          crossfadeDuration: user.crossfadeDuration,
          preferredAudioFormat: user.preferredAudioFormat,
        },
        role: user.isAdmin ? 'admin' : 'user',
        createdAt: user.member?.createdAt || null,
      },
    });
  });

  publicRouter.patch('/me', requireUserAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const user = req.userContext!;
      const patch: Record<string, any> = {};

      if (typeof req.body?.displayName === 'string' && req.body.displayName.trim()) {
        patch.displayName = req.body.displayName.trim().slice(0, 60);
      }
      if (typeof req.body?.avatarUrl === 'string') {
        const avatar = req.body.avatarUrl.trim();
        if (Buffer.byteLength(avatar, 'utf-8') > 500000) {
          res.status(400).json({
            success: false,
            error: 'avatarUrl quá lớn (tối đa 500KB). Vui lòng dùng link ảnh hoặc nén ảnh nhỏ hơn.',
          });
          return;
        }
        patch.avatarUrl = avatar;
      }

      if (Object.keys(patch).length === 0) {
        res.status(400).json({
          success: false,
          error: 'Vui lòng truyền displayName hoặc avatarUrl cần cập nhật.',
        });
        return;
      }

      const saved = await writeRtdbJson(`members/${user.uid}`, patch, user.idToken, 'PATCH');
      if (!saved) {
        res.status(500).json({ success: false, error: 'Không thể cập nhật hồ sơ lên Firebase.' });
        return;
      }

      res.json({
        success: true,
        user: {
          uid: user.uid,
          email: user.email,
          displayName: patch.displayName ?? user.displayName,
          avatarUrl: patch.avatarUrl !== undefined ? patch.avatarUrl : user.member?.avatarUrl || null,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi cập nhật hồ sơ.' });
    }
  });

  publicRouter.get('/me/settings', requireUserAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const user = req.userContext!;
      const audioRes = await fetchRtdbJson<{
        preferredFormat?: string;
        formatMap?: Record<string, string>;
        crossfadeDuration?: number;
      }>(`users/${user.uid}/audio_settings`, user.idToken);

      const audio = audioRes.ok && audioRes.data ? audioRes.data : {};
      const normalizedMap: Record<string, AudioFormat> = {};
      if (audio.formatMap && typeof audio.formatMap === 'object') {
        Object.entries(audio.formatMap).forEach(([k, v]) => {
          normalizedMap[k] = normalizeAudioFormat(v);
        });
      }
      res.json({
        success: true,
        data: {
          theme: user.theme,
          preferredAudioFormat: normalizeAudioFormat(audio.preferredFormat || user.preferredAudioFormat),
          crossfadeDuration:
            typeof audio.crossfadeDuration === 'number'
              ? audio.crossfadeDuration
              : user.crossfadeDuration,
          formatMap: normalizedMap,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tải cài đặt cá nhân.' });
    }
  });

  publicRouter.patch('/me/settings', requireUserAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const user = req.userContext!;
      const memberPatch: Record<string, any> = {};
      const audioPatch: Record<string, any> = {
        updatedAt: new Date().toISOString(),
      };

      if (typeof req.body?.theme === 'string' && req.body.theme.trim()) {
        memberPatch.theme = req.body.theme.trim();
      }
      if (typeof req.body?.preferredAudioFormat === 'string') {
        const fmt = normalizeAudioFormat(req.body.preferredAudioFormat);
        memberPatch.preferredAudioFormat = fmt;
        audioPatch.preferredFormat = fmt;
      }
      if (typeof req.body?.crossfadeDuration === 'number' && Number.isFinite(req.body.crossfadeDuration)) {
        const cf = Math.min(12, Math.max(0, Math.round(req.body.crossfadeDuration)));
        memberPatch.crossfadeDuration = cf;
        audioPatch.crossfadeDuration = cf;
      }
      if (req.body?.formatMap && typeof req.body.formatMap === 'object') {
        const normalizedMap: Record<string, AudioFormat> = {};
        Object.entries(req.body.formatMap).forEach(([k, v]) => {
          normalizedMap[k] = normalizeAudioFormat(v);
        });
        audioPatch.formatMap = normalizedMap;
      }

      if (Object.keys(memberPatch).length > 0) {
        await writeRtdbJson(`members/${user.uid}`, memberPatch, user.idToken, 'PATCH');
      }
      if (Object.keys(audioPatch).length > 1) {
        await writeRtdbJson(`users/${user.uid}/audio_settings`, audioPatch, user.idToken, 'PATCH');
      }

      res.json({
        success: true,
        data: {
          theme: memberPatch.theme ?? user.theme,
          preferredAudioFormat: memberPatch.preferredAudioFormat ?? user.preferredAudioFormat,
          crossfadeDuration: memberPatch.crossfadeDuration ?? user.crossfadeDuration,
          formatMap: audioPatch.formatMap ?? undefined,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi lưu cài đặt cá nhân.' });
    }
  });

  publicRouter.get('/me/checkin', requireUserAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const user = req.userContext!;
      const [checkInRes, settings] = await Promise.all([
        fetchRtdbJson<Record<string, any>>(`users/${user.uid}/daily_checkin`, user.idToken),
        fetchCachedRtdb<{ dailyCheckInReward?: number; holidayCheckInBonus?: number }>('site_settings', 15000),
      ]);

      const now = new Date();
      const todayVn = getVietnamDateParts(now);
      const yesterdayKey = getYesterdayVietnamKey(now);
      const state = checkInRes.ok && checkInRes.data ? checkInRes.data : {};

      const lastDate = state.lastCheckInDate || user.member?.lastCheckInDate || null;
      const savedStreak = Number(state.streak ?? user.member?.checkInStreak ?? 0);
      const checkedInToday = lastDate === todayVn.dateKey;
      const effectiveStreak =
        checkedInToday || lastDate === yesterdayKey ? savedStreak : 0;
      const nextStreak = checkedInToday ? effectiveStreak : effectiveStreak + 1;

      const rewardOpts = {
        baseReward: settings?.dailyCheckInReward ?? 10000,
        holidayBonus: settings?.holidayCheckInBonus ?? 10000,
      };
      const preview = calculateDailyCheckInReward(now, nextStreak, rewardOpts);
      const upcomingHolidays = getUpcomingHolidays(now, 75, 4, {
        holidayBonus: rewardOpts.holidayBonus,
      });

      const pendingSync = Math.max(0, Number(state.pendingWalletSyncAmount ?? 0));

      res.json({
        success: true,
        data: {
          today: todayVn,
          checkedInToday,
          lastCheckInDate: lastDate,
          streak: effectiveStreak,
          nextStreak,
          totalCheckIns: Number(state.totalCheckIns ?? 0),
          totalEarned: Number(state.totalEarned ?? 0),
          balance: user.balance + pendingSync,
          rewardPreview: preview,
          upcomingHolidays,
          history: Array.isArray(state.history) ? state.history : [],
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tải thông tin điểm danh.' });
    }
  });

  publicRouter.post('/me/checkin', requireUserAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const user = req.userContext!;
      const [checkInRes, settings] = await Promise.all([
        fetchRtdbJson<Record<string, any>>(`users/${user.uid}/daily_checkin`, user.idToken),
        fetchCachedRtdb<{ dailyCheckInReward?: number; holidayCheckInBonus?: number }>('site_settings', 15000),
      ]);

      const now = new Date();
      const todayVn = getVietnamDateParts(now);
      const yesterdayKey = getYesterdayVietnamKey(now);
      const existing = checkInRes.ok && checkInRes.data ? checkInRes.data : {};

      const lastDate = existing.lastCheckInDate || user.member?.lastCheckInDate || '';
      if (lastDate === todayVn.dateKey) {
        res.status(409).json({
          success: false,
          error: 'Hôm nay bạn đã điểm danh rồi. Hãy quay lại vào ngày mai nhé!',
        });
        return;
      }

      const prevStreak = Number(existing.streak ?? user.member?.checkInStreak ?? 0);
      const newStreak = lastDate === yesterdayKey ? prevStreak + 1 : 1;
      const breakdown = calculateDailyCheckInReward(now, newStreak, {
        baseReward: settings?.dailyCheckInReward ?? 10000,
        holidayBonus: settings?.holidayCheckInBonus ?? 10000,
      });

      const prevPending = Math.max(0, Number(existing.pendingWalletSyncAmount ?? 0));
      const totalToSyncToMember = prevPending + breakdown.totalAmount;
      const memberSynced = await writeRtdbJson(
        `members/${user.uid}`,
        {
          balance: user.balance + totalToSyncToMember,
          lastCheckInDate: todayVn.dateKey,
          checkInStreak: newStreak,
        },
        user.idToken,
        'PATCH'
      );

      if (!memberSynced) {
        await writeRtdbJson(
          `members/${user.uid}`,
          {
            lastCheckInDate: todayVn.dateKey,
            checkInStreak: newStreak,
          },
          user.idToken,
          'PATCH'
        );
      }

      const newPending = memberSynced ? 0 : totalToSyncToMember;
      const newRecord = {
        dateKey: todayVn.dateKey,
        date: todayVn.dateKey,
        displayDate: todayVn.displayDate,
        lunarLabel: breakdown.holiday.lunarLabel,
        holidayName: breakdown.holiday.name,
        isHoliday: breakdown.holiday.isHoliday,
        isMajorHoliday: breakdown.holiday.isMajorHoliday,
        streak: newStreak,
        streakDay: newStreak,
        baseAmount: breakdown.baseAmount,
        streakBonus: breakdown.streakBonus,
        holidayBonus: breakdown.holidayBonus,
        totalAmount: breakdown.totalAmount,
        claimedAt: now.toISOString(),
      };

      const prevHistory = Array.isArray(existing.history) ? existing.history : [];
      const prevClaimed = Array.isArray(existing.claimedDates) ? existing.claimedDates : [];
      const nextClaimedDates = Array.from(
        new Set([...prevClaimed.filter((d: unknown) => typeof d === 'string'), todayVn.dateKey])
      )
        .sort()
        .slice(-45);
      const nextHistory = [
        newRecord,
        ...prevHistory.filter((h: any) => (h?.dateKey || h?.date) !== todayVn.dateKey),
      ].slice(0, 45);

      const nextState = {
        lastCheckInDate: todayVn.dateKey,
        streak: newStreak,
        totalCheckIns: Math.max(Number(existing.totalCheckIns ?? prevHistory.length) + 1, nextClaimedDates.length),
        totalEarned: Number(existing.totalEarned ?? 0) + breakdown.totalAmount,
        pendingWalletSyncAmount: newPending,
        claimedDates: nextClaimedDates,
        history: nextHistory,
        updatedAt: Date.now(),
      };

      const saved = await writeRtdbJson(
        `users/${user.uid}/daily_checkin`,
        nextState,
        user.idToken,
        'PUT'
      );
      if (!saved) {
        res.status(500).json({ success: false, error: 'Không thể lưu lịch sử điểm danh.' });
        return;
      }

      res.json({
        success: true,
        message: breakdown.holiday.name
          ? `Điểm danh ${breakdown.holiday.name} thành công (+${breakdown.totalAmount.toLocaleString('vi-VN')}đ)!`
          : `Điểm danh ngày thứ ${newStreak} thành công (+${breakdown.totalAmount.toLocaleString('vi-VN')}đ)!`,
        data: {
          record: newRecord,
          streak: newStreak,
          balance: user.balance + totalToSyncToMember,
          memberSynced,
          state: nextState,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi điểm danh hằng ngày.' });
    }
  });

  async function handleLikeToggle(req: AuthenticatedApiRequest, res: Response, forceAlbum = false) {
    try {
      const user = req.userContext!;
      const isAlbum =
        forceAlbum || req.body?.type === 'album' || (Boolean(req.body?.albumId) && !req.body?.songId);
      const targetId = isAlbum
        ? typeof (req.body?.albumId || req.body?.id) === 'string'
          ? String(req.body?.albumId || req.body?.id).trim()
          : ''
        : typeof (req.body?.songId || req.body?.id) === 'string'
        ? String(req.body?.songId || req.body?.id).trim()
        : '';

      if (!targetId) {
        res.status(400).json({
          success: false,
          error: isAlbum ? 'Thiếu albumId.' : 'Thiếu songId.',
        });
        return;
      }

      if (isAlbum) {
        const currentSet = new Set(user.likedAlbumIds);
        const shouldLike =
          typeof req.body?.liked === 'boolean' ? req.body.liked : !currentSet.has(targetId);
        if (shouldLike) currentSet.add(targetId);
        else currentSet.delete(targetId);
        const nextAlbumLikes = Array.from(currentSet);

        const savedMember = await writeRtdbJson(
          `members/${user.uid}`,
          { likedAlbumIds: nextAlbumLikes },
          user.idToken,
          'PATCH'
        );
        await writeRtdbJson(
          `users/${user.uid}/liked_albums`,
          { likedAlbumIds: nextAlbumLikes, updatedAt: Date.now() },
          user.idToken,
          'PUT'
        );

        res.json({
          success: savedMember,
          type: 'album',
          albumId: targetId,
          liked: shouldLike,
          likedAlbumIds: nextAlbumLikes,
        });
        return;
      }

      const currentSet = new Set(user.likedSongIds);
      const wasLiked = currentSet.has(targetId);
      const shouldLike =
        typeof req.body?.liked === 'boolean' ? req.body.liked : !wasLiked;
      if (shouldLike) currentSet.add(targetId);
      else currentSet.delete(targetId);
      const nextLikes = Array.from(currentSet);

      const savedMember = await writeRtdbJson(
        `members/${user.uid}`,
        { likedSongIds: nextLikes },
        user.idToken,
        'PATCH'
      );
      await writeRtdbJson(
        `users/${user.uid}/liked_songs`,
        { likedSongIds: nextLikes, updatedAt: Date.now() },
        user.idToken,
        'PUT'
      );

      let updatedSongLikesCount: number | undefined;
      if (shouldLike !== wasLiked) {
        const existingSongResp = await fetchRtdbJson<RawSong | null>(`songs/${targetId}`, user.idToken);
        const existingSong = existingSongResp.ok ? existingSongResp.data : null;
        if (existingSong && typeof existingSong === 'object') {
          const curCount = typeof existingSong.likesCount === 'number' ? existingSong.likesCount : Number(existingSong.likesCount) || 0;
          updatedSongLikesCount = shouldLike ? curCount + 1 : Math.max(0, curCount - 1);
          await writeRtdbJson(
            `songs/${targetId}`,
            { likesCount: updatedSongLikesCount },
            user.idToken,
            'PATCH'
          );
        }
      }

      res.json({
        success: savedMember,
        type: 'song',
        songId: targetId,
        liked: shouldLike,
        likedSongIds: nextLikes,
        ...(typeof updatedSongLikesCount === 'number' ? { likesCount: updatedSongLikesCount } : {}),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi cập nhật danh sách yêu thích.' });
    }
  }

  publicRouter.post('/me/likes', requireUserAuth, (req: AuthenticatedApiRequest, res: Response) => {
    void handleLikeToggle(req, res, false);
  });

  publicRouter.post('/me/album-likes', requireUserAuth, (req: AuthenticatedApiRequest, res: Response) => {
    void handleLikeToggle(req, res, true);
  });

  // Blocked songs management
  publicRouter.get('/me/blocks', requireUserAuth, (req: AuthenticatedApiRequest, res: Response) => {
    res.json({
      success: true,
      blockedSongIds: req.userContext!.blockedSongIds,
    });
  });

  publicRouter.post('/me/blocks', requireUserAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const user = req.userContext!;
      const songId = typeof req.body?.songId === 'string' ? req.body.songId.trim() : '';
      if (!songId) {
        res.status(400).json({ success: false, error: 'Thiếu songId.' });
        return;
      }
      const next = Array.from(new Set([...user.blockedSongIds, songId]));
      const saved = await writeRtdbJson(
        `members/${user.uid}`,
        { blockedSongIds: next },
        user.idToken,
        'PATCH'
      );
      res.json({ success: saved, blockedSongIds: next });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi chặn bài hát.' });
    }
  });

  publicRouter.delete('/me/blocks/:songId', requireUserAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const user = req.userContext!;
      const songId = String(req.params.songId || '').trim();
      const next = user.blockedSongIds.filter((id) => id !== songId);
      const saved = await writeRtdbJson(
        `members/${user.uid}`,
        { blockedSongIds: next },
        user.idToken,
        'PATCH'
      );
      res.json({ success: saved, blockedSongIds: next });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi bỏ chặn bài hát.' });
    }
  });

  // -----------------------------------------------------------------
  // SONGS, STREAMING, DOWNLOAD, PLAY COUNT & REPORTS
  // -----------------------------------------------------------------
  publicRouter.get('/songs', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const user = req.userContext;
      const [songsRaw, artists] = await Promise.all([
        getAllSongsForUser(user),
        getAllPublicArtists(),
      ]);
      const artistMap = buildArtistLookup(artists);
      let songs = songsRaw;

      const includeBlocked = req.query.includeBlocked === '1' || req.query.includeBlocked === 'true';
      if (user && !includeBlocked && user.blockedSongIds.length > 0) {
        const blocked = new Set(user.blockedSongIds);
        songs = songs.filter((s) => !blocked.has(s.id));
      }

      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const genre = typeof req.query.genre === 'string' ? req.query.genre.trim().toLowerCase() : '';
      const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().toLowerCase() : '';
      const paidFilter = typeof req.query.paid === 'string' ? req.query.paid.trim().toLowerCase() : '';
      const isFreeFilter = typeof req.query.isFree === 'string' ? req.query.isFree.trim().toLowerCase() : '';
      const pricingFilter = typeof req.query.pricing === 'string' ? req.query.pricing.trim().toLowerCase() : '';
      const purchasedFilter = typeof req.query.purchased === 'string' ? req.query.purchased.trim().toLowerCase() : '';
      const sort = typeof req.query.sort === 'string' ? req.query.sort.trim().toLowerCase() : 'stt';
      const includeLinks = req.query.includeLinks === '1' || req.query.includeLinks === 'true';

      if (q) {
        songs = songs.filter(
          (s) =>
            s.title.toLowerCase().includes(q) ||
            s.artists.toLowerCase().includes(q) ||
            s.album.toLowerCase().includes(q) ||
            s.composer.toLowerCase().includes(q)
        );
      }
      if (genre) {
        songs = songs.filter((s) => s.genre.toLowerCase().includes(genre));
      }
      if (artist) {
        songs = songs.filter((s) => s.artists.toLowerCase().includes(artist));
      }

      const totalMatchedBeforePricing = songs.length;
      const totalMatchedFree = songs.filter((s) => !s.isPaid).length;
      const totalMatchedPaid = Math.max(0, totalMatchedBeforePricing - totalMatchedFree);

      if (pricingFilter === 'free' || isFreeFilter === 'true' || isFreeFilter === '1' || paidFilter === 'false' || paidFilter === '0') {
        songs = songs.filter((s) => !s.isPaid);
      } else if (pricingFilter === 'paid' || isFreeFilter === 'false' || isFreeFilter === '0' || paidFilter === 'true' || paidFilter === '1') {
        songs = songs.filter((s) => s.isPaid);
      }
      if (purchasedFilter === 'true' || purchasedFilter === '1') {
        songs = songs.filter((s) => s.isPaid && s.isPurchased);
      }

      if (sort === 'popular' || sort === 'plays') {
        songs.sort((a, b) => b.playCount - a.playCount);
      } else if (sort === 'likes') {
        songs.sort((a, b) => b.likesCount - a.likesCount);
      } else if (sort === 'title') {
        songs.sort((a, b) => a.title.localeCompare(b.title, 'vi'));
      }

      const { page, limit } = parsePaginationParams(req.query, 10, 200);
      const compactSongs = songs.map((s) => toCompactSong(s, includeLinks, artistMap));
      const paged = paginateArray(compactSongs, page, limit);

      res.json({
        success: true,
        authenticated: Boolean(user),
        userId: user?.uid || null,
        total: paged.meta.total,
        page: paged.meta.page,
        limit: paged.meta.limit,
        totalPages: paged.meta.totalPages,
        hasMore: paged.meta.hasMore,
        nextPage: paged.meta.nextPage,
        summary: {
          totalAll: totalMatchedBeforePricing,
          totalFree: totalMatchedFree,
          totalPaid: totalMatchedPaid,
        },
        pagination: paged.meta,
        data: paged.data,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tải danh sách bài hát' });
    }
  });

  async function findSongOrAlbumTrack(
    identifier: string,
    userCtx?: UserContext,
    slugHint?: string | null
  ) {
    const cleanId = String(identifier || '').trim();
    const [songs, albums] = await Promise.all([
      getAllSongsForUser(userCtx),
      getAllAlbumsForUser(userCtx),
    ]);

    if (cleanId) {
      const catalogMatch = songs.find((s) => matchesSongPermalinkIdentifier(s, cleanId));
      if (catalogMatch) {
        return {
          song: catalogMatch,
          isAlbumTrack: false,
          album: null as any,
          matchedBy: catalogMatch.id.toLowerCase() === cleanId.toLowerCase() ? 'id' : 'shareId',
        };
      }

      for (const alb of albums) {
        const track = (alb.songs || []).find((t) => matchesSongPermalinkIdentifier(t, cleanId));
        if (track) {
          return {
            song: {
              ...track,
              album: alb.title,
              releaseDate: alb.releaseYear || '2026',
              composer: track.artists || alb.artist,
              genre: alb.genre || 'V-Pop',
              provider: 'XuanKen Official',
              coverGradient: 'from-purple-900 to-indigo-950',
              likesCount: 0,
              isAlbumTrack: true,
              albumId: alb.id,
            } as any,
            isAlbumTrack: true,
            album: alb,
            matchedBy: track.id.toLowerCase() === cleanId.toLowerCase() ? 'id' : 'shareId',
          };
        }
      }
    }

    const cleanSlug = String(slugHint || '').trim().toLowerCase();
    if (cleanSlug) {
      const bySlugCatalog = songs.find((s) => s.slug.toLowerCase() === cleanSlug);
      if (bySlugCatalog) {
        return {
          song: bySlugCatalog,
          isAlbumTrack: false,
          album: null as any,
          matchedBy: 'slug',
        };
      }
      for (const alb of albums) {
        const bySlugTrack = (alb.songs || []).find((t) => t.slug.toLowerCase() === cleanSlug);
        if (bySlugTrack) {
          return {
            song: {
              ...bySlugTrack,
              album: alb.title,
              releaseDate: alb.releaseYear || '2026',
              composer: bySlugTrack.artists || alb.artist,
              genre: alb.genre || 'V-Pop',
              provider: 'XuanKen Official',
              coverGradient: 'from-purple-900 to-indigo-950',
              likesCount: 0,
              isAlbumTrack: true,
              albumId: alb.id,
            } as any,
            isAlbumTrack: true,
            album: alb,
            matchedBy: 'slug',
          };
        }
      }
    }

    return null;
  }

  publicRouter.get('/songs/resolve-link', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      const rawPath = typeof req.query.path === 'string' ? req.query.path.trim() : '';
      const rawCode = typeof req.query.code === 'string' ? req.query.code.trim() : '';
      const rawId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
      const rawInput = rawUrl || rawPath || rawCode || rawId;

      if (!rawInput) {
        res.status(400).json({
          success: false,
          error: 'Thiếu tham số ?url=, ?path=, ?code= hoặc ?id= để giải mã liên kết bài hát.',
        });
        return;
      }

      const parsedPermalink = parseSongPermalinkPath(rawInput);
      const identifier = parsedPermalink?.code || extractSongIdentifierFromInput(rawInput) || rawInput;
      const [resolved, artists, settings] = await Promise.all([
        findSongOrAlbumTrack(identifier, req.userContext, parsedPermalink?.slug),
        getAllPublicArtists(),
        fetchCachedRtdb<Record<string, unknown>>('site_settings', 10000),
      ]);

      if (!resolved) {
        res.status(404).json({
          success: false,
          error: 'Không tìm thấy bài hát tương ứng với liên kết này.',
        });
        return;
      }

      const found = resolved.song;
      const artistMap = buildArtistLookup(artists);
      const deepLinkConfig = extractAppDeepLinkConfig(settings);
      const baseUrl = getRequestBaseUrl(req);
      const shareUrl = `${baseUrl}${found.sharePath}`;
      const appDeepLink = buildSongAppDeepLink(found, deepLinkConfig.appCustomScheme);
      const androidIntentUrl = buildAndroidIntentUrl(found, {
        customScheme: deepLinkConfig.appCustomScheme,
        androidPackageName: deepLinkConfig.androidPackageName,
        fallbackWebUrl: shareUrl,
      });
      const streamUrls = buildStreamUrlsForSong(req, found, req.userContext?.uid);

      res.json({
        success: true,
        authenticated: Boolean(req.userContext),
        matchedBy: resolved.matchedBy,
        isAlbumTrack: resolved.isAlbumTrack,
        album: resolved.album
          ? { id: resolved.album.id, title: resolved.album.title, artist: resolved.album.artist }
          : null,
        link: {
          shareId: found.shareId,
          slug: found.slug,
          sharePath: found.sharePath,
          shareUrl,
          appDeepLink,
          androidIntentUrl,
        },
        appConfig: deepLinkConfig,
        data: {
          ...found,
          shareUrl,
          appDeepLink,
          ...resolveArtistsMeta(found.artists, artistMap),
          streamEndpoint: `/api/v1/songs/${found.id}/stream`,
          streamUrls,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi giải mã liên kết bài hát' });
    }
  });

  publicRouter.get('/songs/:id/share', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const [resolved, settings] = await Promise.all([
        findSongOrAlbumTrack(req.params.id, req.userContext),
        fetchCachedRtdb<Record<string, unknown>>('site_settings', 10000),
      ]);
      if (!resolved) {
        res.status(404).json({ success: false, error: 'Không tìm thấy bài hát.' });
        return;
      }
      const found = resolved.song;
      const deepLinkConfig = extractAppDeepLinkConfig(settings);
      const baseUrl = getRequestBaseUrl(req);
      const shareUrl = `${baseUrl}${found.sharePath}`;
      const appDeepLink = buildSongAppDeepLink(found, deepLinkConfig.appCustomScheme);
      const androidIntentUrl = buildAndroidIntentUrl(found, {
        customScheme: deepLinkConfig.appCustomScheme,
        androidPackageName: deepLinkConfig.androidPackageName,
        fallbackWebUrl: shareUrl,
      });

      res.json({
        success: true,
        data: {
          songId: found.id,
          title: found.title,
          artists: found.artists,
          coverImage: found.coverImage || OFFICIAL_LOGO_URL,
          isAlbumTrack: resolved.isAlbumTrack,
          albumId: resolved.album?.id || null,
          shareId: found.shareId,
          slug: found.slug,
          sharePath: found.sharePath,
          shareUrl,
          appDeepLink,
          androidIntentUrl,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tạo link chia sẻ bài hát' });
    }
  });

  publicRouter.get('/songs/:id', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const [resolved, artists] = await Promise.all([
        findSongOrAlbumTrack(req.params.id, req.userContext),
        getAllPublicArtists(),
      ]);
      if (!resolved) {
        res.status(404).json({ success: false, error: 'Không tìm thấy bài hát.' });
        return;
      }
      const found = resolved.song;
      const artistMap = buildArtistLookup(artists);
      const streamUrls = buildStreamUrlsForSong(req, found, req.userContext?.uid);
      res.json({
        success: true,
        authenticated: Boolean(req.userContext),
        isAlbumTrack: resolved.isAlbumTrack,
        data: {
          ...found,
          ...resolveArtistsMeta(found.artists, artistMap),
          streamUrls,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tải chi tiết bài hát' });
    }
  });

  publicRouter.get('/songs/:id/stream', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const [resolved, artists] = await Promise.all([
        findSongOrAlbumTrack(req.params.id, req.userContext),
        getAllPublicArtists(),
      ]);
      if (!resolved) {
        res.status(404).json({ success: false, error: 'Không tìm thấy bài hát.' });
        return;
      }
      const found = resolved.song;

      const artistMap = buildArtistLookup(artists);
      const streamUrls = buildStreamUrlsForSong(req, found, req.userContext?.uid);
      res.json({
        success: true,
        authenticated: Boolean(req.userContext),
        data: {
          songId: found.id,
          shareId: found.shareId,
          shareUrl: found.shareUrl,
          appDeepLink: found.appDeepLink,
          title: found.title,
          artists: found.artists,
          ...resolveArtistsMeta(found.artists, artistMap),
          duration: found.duration,
          price: found.price,
          isFree: found.isFree,
          isPaid: found.isPaid,
          isScheduledFree: Boolean((found as any).isScheduledFree),
          freeListenStartAt: (found as any).freeListenStartAt ?? null,
          freeListenEndAt: (found as any).freeListenEndAt ?? null,
          pricingType: found.pricingType,
          isPurchased: found.isPurchased,
          requiresPurchase: found.requiresPurchase,
          hasFullAccess: found.hasFullAccess,
          streamType: found.availableStreamType,
          expiresInSeconds: Math.round(STREAM_TTL_MS / 1000),
          streamUrls,
          demoUrl: found.demoUrl,
          mp3_128Url: found.mp3_128Url,
          mp3Url: found.mp3Url,
          audioUrl: found.audioUrl,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi lấy luồng phát nhạc' });
    }
  });

  publicRouter.get('/songs/:id/download', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const resolved = await findSongOrAlbumTrack(req.params.id, req.userContext);
      const found = resolved?.song;
      if (!found) {
        res.status(404).json({ success: false, error: 'Không tìm thấy bài hát.' });
        return;
      }
      const canDownloadPaidOrFree =
        !found.isPaid || Boolean(found.isPurchased) || Boolean(req.userContext?.isAdmin);
      if (!canDownloadPaidOrFree) {
        res.status(req.userContext ? 403 : 401).json({
          success: false,
          code: 'PURCHASE_REQUIRED',
          error: 'Bạn cần mua bản quyền bài hát này trước khi tải chất lượng cao (128kbps / 320kbps).',
        });
        return;
      }

      const requestedFormat = normalizeAudioFormat(req.query.format || found.audioFormat || '320');
      const targetUrl =
        requestedFormat === '320'
          ? found.mp3Url || found.mp3_128Url || found.demoUrl
          : found.mp3_128Url || found.mp3Url || found.demoUrl;
      if (!targetUrl) {
        res.status(404).json({ success: false, error: 'Bài hát chưa có file tải về.' });
        return;
      }

      const quality: StreamQuality =
        targetUrl === found.mp3Url
          ? '320'
          : targetUrl === found.mp3_128Url
          ? '128'
          : 'demo';

      const signedDownloadUrl = createSignedStreamUrl(req, {
        songId: found.id,
        quality,
        targetUrl,
        title: found.title,
        artists: found.artists,
        uid: req.userContext?.uid,
        download: true,
      });

      if (req.query.mode === 'stream') {
        res.redirect(302, signedDownloadUrl);
        return;
      }

      const cleanTitle = found.title.replace(/[\\/:*?"<>|]/g, '').trim() || found.id;
      const cleanArtists = found.artists.replace(/[\\/:*?"<>|]/g, '').trim() || 'XuanKen';
      const formatLabel = quality === '320' ? '320' : quality === '128' ? '128' : '128';

      res.json({
        success: true,
        data: {
          songId: found.id,
          title: found.title,
          format: formatLabel,
          fileName: `[XuanKen Music] ${cleanTitle} - ${cleanArtists} (${formatLabel}kbps).mp3`,
          expiresInSeconds: Math.round(STREAM_TTL_MS / 1000),
          downloadUrl: signedDownloadUrl,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tạo link tải nhạc.' });
    }
  });

  publicRouter.post('/songs/:id/play', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const songId = String(req.params.id || '').trim();
      const found = await findRawSongById(songId);
      if (!found) {
        res.status(404).json({ success: false, error: 'Không tìm thấy bài hát.' });
        return;
      }

      const currentCount = typeof found.raw.playCount === 'number' ? found.raw.playCount : 0;
      const nextPlayCount = currentCount + 1;
      await writeRtdbJson(`songs/${found.id}/playCount`, nextPlayCount, req.userContext?.idToken, 'PUT');

      const weekKey = getCurrentWeekKey();
      let nextWeeklyCount: number | null = null;
      if (req.userContext?.idToken) {
        const weeklyRes = await fetchRtdbJson<number>(
          `weekly_plays/${weekKey}/${found.id}`,
          req.userContext.idToken
        );
        const curWeekly = weeklyRes.ok && typeof weeklyRes.data === 'number' ? weeklyRes.data : 0;
        nextWeeklyCount = curWeekly + 1;
        await writeRtdbJson(
          `weekly_plays/${weekKey}/${found.id}`,
          nextWeeklyCount,
          req.userContext.idToken,
          'PUT'
        );
      }

      // Invalidate cached songs & weekly_plays so charts stay fresh
      catalogCache.delete('songs');
      catalogCache.delete(`weekly_plays/${weekKey}`);

      res.json({
        success: true,
        songId: found.id,
        playCount: nextPlayCount,
        weekKey,
        weeklyPlayCount: nextWeeklyCount,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi ghi nhận lượt nghe.' });
    }
  });

  publicRouter.post('/songs/:id/report', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const songId = String(req.params.id || '').trim();
      const issue = typeof req.body?.issue === 'string' ? req.body.issue.trim() : '';
      if (!songId || !issue) {
        res.status(400).json({ success: false, error: 'Vui lòng nhập nội dung báo lỗi (issue).' });
        return;
      }

      const reportId = `${songId}_${Date.now()}`;
      const payload = {
        songId,
        issue: issue.slice(0, 500),
        userEmail: req.userContext?.email || 'Khách API',
        userId: req.userContext?.uid || null,
        source: 'api',
        createdAt: new Date().toISOString(),
      };
      const saved = await writeRtdbJson(`song_reports/${reportId}`, payload, req.userContext?.idToken, 'PUT');
      if (!saved) {
        res.status(500).json({ success: false, error: 'Không thể gửi báo lỗi lên Firebase.' });
        return;
      }

      res.status(201).json({
        success: true,
        message: 'Đã gửi báo cáo lỗi bài hát thành công!',
        reportId,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi gửi báo cáo bài hát.' });
    }
  });

  // -----------------------------------------------------------------
  // VOUCHERS & SONG PURCHASE API (FOR MOBILE APP)
  // -----------------------------------------------------------------
  async function findRawSongById(songId: string): Promise<{ id: string; raw: RawSong } | null> {
    const direct = await fetchRtdbJson<RawSong>(`songs/${songId}`);
    if (direct.ok && direct.data) {
      return { id: direct.data.id || songId, raw: direct.data };
    }
    const allRaw = await fetchRtdbJson<Record<string, RawSong> | RawSong[]>('songs');
    if (allRaw.ok && allRaw.data) {
      const entries: Array<[string, RawSong]> = Array.isArray(allRaw.data)
        ? allRaw.data.map((s, idx): [string, RawSong] => [s?.id || `song-${idx + 1}`, s]).filter(([, s]) => Boolean(s))
        : Object.entries(allRaw.data);
      const matched = entries.find(
        ([k, v]) =>
          k === songId ||
          v?.id === songId ||
          matchesSongPermalinkIdentifier({ id: v?.id || k, shareId: v?.shareId }, songId)
      );
      if (matched) {
        return { id: matched[1]?.id || matched[0], raw: matched[1] };
      }
    }
    return null;
  }

  async function evaluateVoucher(
    codeInput: string,
    originalPrice: number,
    usedVoucherCodes: string[] = []
  ): Promise<{
    valid: boolean;
    error?: string;
    voucher?: any;
    discountAmount: number;
    finalPrice: number;
  }> {
    const normalized = codeInput.trim().toUpperCase();
    if (!normalized) {
      return { valid: true, discountAmount: 0, finalPrice: originalPrice };
    }
    if (usedVoucherCodes.map((c) => c.toUpperCase()).includes(normalized)) {
      return {
        valid: false,
        error: `Bạn đã sử dụng mã giảm giá "${normalized}" trước đó rồi.`,
        discountAmount: 0,
        finalPrice: originalPrice,
      };
    }

    const vouchersRes = await fetchRtdbJson<Record<string, any> | any[]>('vouchers');
    const list: any[] = vouchersRes.ok && vouchersRes.data
      ? Array.isArray(vouchersRes.data)
        ? vouchersRes.data.filter(Boolean)
        : Object.values(vouchersRes.data).filter(Boolean)
      : [];

    const voucher = list.find(
      (v) => String(v?.code || '').trim().toUpperCase() === normalized && v?.isActive !== false
    );
    if (!voucher) {
      return {
        valid: false,
        error: `Mã giảm giá "${normalized}" không tồn tại hoặc đã hết hạn.`,
        discountAmount: 0,
        finalPrice: originalPrice,
      };
    }

    const minSpend = typeof voucher.minSpend === 'number' ? voucher.minSpend : 0;
    if (originalPrice < minSpend) {
      return {
        valid: false,
        error: `Mã "${normalized}" yêu cầu đơn tối thiểu ${minSpend.toLocaleString('vi-VN')}đ.`,
        discountAmount: 0,
        finalPrice: originalPrice,
      };
    }

    const discountVal = Number(voucher.discountValue) || 0;
    let discountAmount = 0;
    if (voucher.discountType === 'percent') {
      discountAmount = Math.round((originalPrice * discountVal) / 100);
    } else {
      discountAmount = discountVal;
    }
    discountAmount = Math.min(originalPrice, Math.max(0, discountAmount));
    const finalPrice = Math.max(0, originalPrice - discountAmount);

    return {
      valid: true,
      voucher,
      discountAmount,
      finalPrice,
    };
  }

  publicRouter.get('/vouchers', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const vouchersRes = await fetchRtdbJson<Record<string, any> | any[]>('vouchers');
      const list: any[] =
        vouchersRes.ok && vouchersRes.data
          ? Array.isArray(vouchersRes.data)
            ? vouchersRes.data.filter(Boolean)
            : Object.values(vouchersRes.data).filter(Boolean)
          : [];
      const usedSet = new Set(
        (req.userContext?.usedVoucherCodes || []).map((c) => c.toUpperCase())
      );

      const active = list
        .filter((v) => v && v.isActive !== false && v.code)
        .map((v) => ({
          id: v.id,
          code: String(v.code).toUpperCase(),
          discountType: v.discountType,
          discountValue: v.discountValue,
          minSpend: typeof v.minSpend === 'number' ? v.minSpend : 0,
          description: v.description || '',
          alreadyUsed: usedSet.has(String(v.code).toUpperCase()),
        }));

      res.json({
        success: true,
        total: active.length,
        data: active,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tải danh sách voucher.' });
    }
  });

  publicRouter.get('/vouchers/validate', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
      const songId = typeof req.query.songId === 'string' ? req.query.songId.trim() : '';
      if (!code) {
        res.status(400).json({ success: false, error: 'Vui lòng truyền tham số ?code=...' });
        return;
      }

      let originalPrice = Number(req.query.amount) || 0;
      if (songId) {
        const found = await findRawSongById(songId);
        if (!found) {
          res.status(404).json({ success: false, error: 'Không tìm thấy bài hát.' });
          return;
        }
        originalPrice =
          typeof found.raw.price === 'number'
            ? found.raw.price
            : Number(found.raw.price) || 0;
      }

      const result = await evaluateVoucher(
        code,
        originalPrice,
        req.userContext?.usedVoucherCodes || []
      );
      if (!result.valid) {
        res.status(400).json({ success: false, error: result.error });
        return;
      }

      res.json({
        success: true,
        code: result.voucher?.code,
        discountType: result.voucher?.discountType,
        discountValue: result.voucher?.discountValue,
        description: result.voucher?.description || '',
        originalPrice,
        discountAmount: result.discountAmount,
        finalPrice: result.finalPrice,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi kiểm tra voucher.' });
    }
  });

  async function handleSongPurchase(req: AuthenticatedApiRequest, res: Response, targetSongId: string) {
    try {
      const user = req.userContext!;
      const songId = targetSongId.trim();
      if (!songId) {
        res.status(400).json({ success: false, error: 'Thiếu songId để mua bài hát.' });
        return;
      }

      const found = await findRawSongById(songId);
      if (!found) {
        res.status(404).json({ success: false, error: 'Không tìm thấy bài hát.' });
        return;
      }

      const rawSong = found.raw;
      const originalPrice =
        typeof rawSong.price === 'number' ? rawSong.price : Number(rawSong.price) || 0;

      // Already owned or free
      if (originalPrice <= 0 || user.purchasedSongIds.includes(found.id)) {
        const masterRes = await fetchRtdbJson<SongMasterRecord>(
          `song_masters/${found.id}`,
          user.idToken
        );
        const unlockedSong = sanitizeSongForUser(
          rawSong,
          found.id,
          user,
          masterRes.ok ? masterRes.data : null
        );
        res.json({
          success: true,
          alreadyPurchased: true,
          message:
            originalPrice <= 0
              ? 'Bài hát này miễn phí, bạn đã có quyền nghe toàn bộ.'
              : 'Tài khoản của bạn đã mua bài hát này rồi.',
          balance: user.balance,
          purchasedSongIds: user.purchasedSongIds,
          song: unlockedSong,
        });
        return;
      }

      // Optional voucher
      const voucherCode =
        typeof req.body?.voucherCode === 'string' ? req.body.voucherCode.trim() : '';
      const voucherCheck = await evaluateVoucher(
        voucherCode,
        originalPrice,
        user.usedVoucherCodes
      );
      if (!voucherCheck.valid) {
        res.status(400).json({ success: false, error: voucherCheck.error });
        return;
      }

      const finalPrice = voucherCheck.finalPrice;
      if (user.balance < finalPrice) {
        res.status(402).json({
          success: false,
          code: 'INSUFFICIENT_BALANCE',
          error: `Số dư tài khoản không đủ (${user.balance.toLocaleString('vi-VN')}đ < ${finalPrice.toLocaleString('vi-VN')}đ). Vui lòng nạp thêm tiền.`,
          currentBalance: user.balance,
          requiredAmount: finalPrice,
          shortfall: finalPrice - user.balance,
        });
        return;
      }

      const newBalance = user.balance - finalPrice;
      const nextPurchased = Array.from(new Set([...user.purchasedSongIds, found.id]));
      const nextUsedVouchers =
        voucherCheck.voucher?.code
          ? Array.from(new Set([...user.usedVoucherCodes, String(voucherCheck.voucher.code).toUpperCase()]))
          : user.usedVoucherCodes;

      const memberPatch: Record<string, any> = {
        balance: newBalance,
        purchasedSongIds: nextPurchased,
      };
      if (nextUsedVouchers.length > 0) {
        memberPatch.usedVoucherCodes = nextUsedVouchers;
      }

      const memberUpdated = await writeRtdbJson(
        `members/${user.uid}`,
        memberPatch,
        user.idToken,
        'PATCH'
      );
      if (!memberUpdated) {
        res.status(500).json({
          success: false,
          error: 'Không thể cập nhật số dư thành viên trên Firebase. Vui lòng kiểm tra Firebase Rules.',
        });
        return;
      }

      const purchaseId = `pur_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const timestamp = new Date().toISOString();
      const purchaseRecord = {
        id: purchaseId,
        userId: user.uid,
        userEmail: user.email,
        songId: found.id,
        songTitle: rawSong.title || 'Bài hát',
        price: finalPrice,
        originalPrice,
        discountAmount: voucherCheck.discountAmount,
        voucherCode: voucherCheck.voucher?.code || null,
        source: 'mobile_api',
        timestamp,
      };

      // Write user_purchases entitlement first so song_masters/{id} unlocks immediately for this user
      await writeRtdbJson(
        `user_purchases/${user.uid}/${found.id}`,
        {
          songId: found.id,
          purchaseId,
          price: finalPrice,
          purchasedAt: timestamp,
        },
        user.idToken,
        'PUT'
      );
      await writeRtdbJson(`purchases/${purchaseId}`, purchaseRecord, user.idToken, 'PUT');

      // Update local user context and fetch protected master links
      user.balance = newBalance;
      user.purchasedSongIds = nextPurchased;
      user.usedVoucherCodes = nextUsedVouchers;

      const masterRes = await fetchRtdbJson<SongMasterRecord>(
        `song_masters/${found.id}`,
        user.idToken
      );
      const unlockedSong = sanitizeSongForUser(
        rawSong,
        found.id,
        user,
        masterRes.ok ? masterRes.data : null
      );

      res.status(201).json({
        success: true,
        alreadyPurchased: false,
        message: `Mua thành công bài hát "${unlockedSong.title}"! Đã mở khóa link chất lượng cao (128kbps / 320kbps).`,
        purchase: purchaseRecord,
        balance: newBalance,
        purchasedSongIds: nextPurchased,
        song: unlockedSong,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi mua bài hát qua API.' });
    }
  }

  publicRouter.post('/songs/:id/purchase', requireUserAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    await handleSongPurchase(req, res, String(req.params.id || ''));
  });

  publicRouter.post('/purchases', requireUserAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    const songId = typeof req.body?.songId === 'string' ? req.body.songId : '';
    await handleSongPurchase(req, res, songId);
  });

  publicRouter.get('/purchases', requireUserAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const user = req.userContext!;
      const { page, limit } = parsePaginationParams(req.query, 10, 200);
      const entRes = await fetchRtdbJson<Record<string, any>>(
        `user_purchases/${user.uid}`,
        user.idToken
      );
      const entitlements =
        entRes.ok && entRes.data && typeof entRes.data === 'object'
          ? Object.values(entRes.data).filter(Boolean)
          : [];
      const entitlementsPaged = paginateArray(entitlements, page, limit);

      // Resolve detailed purchase records referenced by current page's entitlements
      const purchaseIds = entitlementsPaged.data
        .map((e: any) => e?.purchaseId)
        .filter((pid: any): pid is string => typeof pid === 'string' && pid !== 'synced');

      const detailList = await Promise.all(
        purchaseIds.map(async (pid) => {
          const pRes = await fetchRtdbJson<any>(`purchases/${pid}`, user.idToken);
          return pRes.ok ? pRes.data : null;
        })
      );

      res.json({
        success: true,
        uid: user.uid,
        balance: user.balance,
        purchasedSongIds: user.purchasedSongIds,
        total: entitlementsPaged.meta.total,
        page: entitlementsPaged.meta.page,
        limit: entitlementsPaged.meta.limit,
        totalPages: entitlementsPaged.meta.totalPages,
        hasMore: entitlementsPaged.meta.hasMore,
        nextPage: entitlementsPaged.meta.nextPage,
        pagination: entitlementsPaged.meta,
        entitlements: entitlementsPaged.data,
        purchases: detailList.filter(Boolean),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tải lịch sử mua bài hát.' });
    }
  });

  // -----------------------------------------------------------------
  // ALBUMS, ARTISTS, CHARTS
  // -----------------------------------------------------------------
  publicRouter.get('/albums', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const [albumsRaw, artists] = await Promise.all([
        getAllAlbumsForUser(req.userContext),
        getAllPublicArtists(),
      ]);
      const artistMap = buildArtistLookup(artists);
      let albums = albumsRaw.map((a) => ({
        ...a,
        ...resolveArtistsMeta(a.artist, artistMap),
        songs: (a.songs || []).map((s: any) => ({
          ...s,
          ...resolveArtistsMeta(s.artists, artistMap),
        })),
      }));
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      if (q) {
        albums = albums.filter(
          (a) =>
            a.title.toLowerCase().includes(q) ||
            a.artist.toLowerCase().includes(q) ||
            a.genre.toLowerCase().includes(q)
        );
      }
      const { page, limit } = parsePaginationParams(req.query, 10, 100);
      const paged = paginateArray(albums, page, limit);

      res.json({
        success: true,
        authenticated: Boolean(req.userContext),
        total: paged.meta.total,
        page: paged.meta.page,
        limit: paged.meta.limit,
        totalPages: paged.meta.totalPages,
        hasMore: paged.meta.hasMore,
        nextPage: paged.meta.nextPage,
        pagination: paged.meta,
        data: paged.data,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tải danh sách album' });
    }
  });

  publicRouter.get('/albums/:id', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const [albums, artists] = await Promise.all([
        getAllAlbumsForUser(req.userContext),
        getAllPublicArtists(),
      ]);
      const found = albums.find((a) => a.id === req.params.id);
      if (!found) {
        res.status(404).json({ success: false, error: 'Không tìm thấy album.' });
        return;
      }
      const artistMap = buildArtistLookup(artists);
      const { page, limit } = parsePaginationParams(req.query, 10, 200);
      const allSongs = (Array.isArray(found.songs) ? found.songs : []).map((s: any) => ({
        ...s,
        ...resolveArtistsMeta(s.artists, artistMap),
      }));
      const songsPaged = paginateArray(allSongs, page, limit);

      res.json({
        success: true,
        authenticated: Boolean(req.userContext),
        total: songsPaged.meta.total,
        page: songsPaged.meta.page,
        limit: songsPaged.meta.limit,
        totalPages: songsPaged.meta.totalPages,
        hasMore: songsPaged.meta.hasMore,
        nextPage: songsPaged.meta.nextPage,
        pagination: songsPaged.meta,
        data: {
          ...found,
          ...resolveArtistsMeta(found.artist, artistMap),
          trackCount: allSongs.length,
          songs: songsPaged.data,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tải chi tiết album' });
    }
  });

  async function buildArtistDetailPayload(
    artist: PublicArtistRecord,
    allArtists: PublicArtistRecord[],
    userCtx?: UserContext,
    includeLinks = false,
    page = 1,
    limit = 10
  ) {
    const artistMap = buildArtistLookup(allArtists);
    const [songs, albums] = await Promise.all([
      getAllSongsForUser(userCtx),
      getAllAlbumsForUser(userCtx),
    ]);
    const artistKey = normalizeArtistKey(artist.name);
    const catalogArtistSongs = songs
      .filter((s) => parseArtistNames(s.artists).some((n) => normalizeArtistKey(n) === artistKey))
      .map((s) => ({
        ...toCompactSong(s, includeLinks, artistMap),
        isAlbumTrack: false,
      }));

    const artistAlbumTracks = albums
      .flatMap((alb) =>
        (alb.songs || []).map((t: any) => ({
          ...t,
          album: t.album || alb.title,
          albumId: alb.id,
          albumTitle: alb.title,
          isAlbumTrack: true,
          likesCount: typeof t?.likesCount === 'number' ? t.likesCount : 0,
          ...resolveArtistsMeta(t.artists, artistMap),
        }))
      )
      .filter((t: any) =>
        parseArtistNames(t.artists).some((n) => normalizeArtistKey(n) === artistKey)
      );

    // Unified list of catalog songs + album tracks (deduplicated by id, matching Web UI)
    const seenSongIds = new Set<string>();
    const combinedSongs: any[] = [];
    for (const s of catalogArtistSongs) {
      if (!seenSongIds.has(s.id)) {
        seenSongIds.add(s.id);
        combinedSongs.push(s);
      }
    }
    for (const t of artistAlbumTracks) {
      if (!seenSongIds.has(t.id)) {
        seenSongIds.add(t.id);
        combinedSongs.push(t);
      }
    }

    const totalPlays = combinedSongs.reduce(
      (sum, item) => sum + (Number(item?.playCount) || 0),
      0
    );
    const totalLikes = combinedSongs.reduce(
      (sum, item) => sum + (Number(item?.likesCount) || 0),
      0
    );
    const isFollowing = Boolean(
      userCtx && userCtx.followedArtists.includes(artistKey)
    );
    const songsPaged = paginateArray(combinedSongs, page, limit);

    return {
      songsPaged,
      data: {
        ...formatPublicArtistProfile(artist, isFollowing, {
          totalSongs: combinedSongs.length,
          totalCatalogSongs: catalogArtistSongs.length,
          totalAlbumTracks: artistAlbumTracks.length,
          totalPlays,
          totalLikes,
        }),
        songs: songsPaged.data,
        albumTracks: artistAlbumTracks,
      },
    };
  }

  function findArtistByIdOrName(
    artists: PublicArtistRecord[],
    rawIdentifier?: string | null
  ): PublicArtistRecord | undefined {
    if (!rawIdentifier) return undefined;
    let decoded = String(rawIdentifier).trim();
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      // Keep raw string if already decoded or malformed
    }
    const targetIdLower = decoded.toLowerCase();
    const targetKey = normalizeArtistKey(decoded);
    return artists.find(
      (a: any) =>
        String(a?.id || '').toLowerCase() === targetIdLower ||
        normalizeArtistKey(a?.name) === targetKey
    );
  }

  publicRouter.get('/me/following-artists', requireUserAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const user = req.userContext!;
      const allArtists = await getAllPublicArtists();
      const followedSet = new Set(user.followedArtists);
      const followedList = allArtists
        .filter((a) => followedSet.has(normalizeArtistKey(a.name)))
        .map((a) => formatPublicArtistProfile(a, true));

      res.json({
        success: true,
        total: followedList.length,
        artistKeys: user.followedArtists,
        data: followedList,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tải danh sách ca sĩ đang theo dõi.' });
    }
  });

  publicRouter.get('/artists', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const user = req.userContext;
      const allArtists = await getAllPublicArtists();
      const verifiedArtistNames = allArtists.filter((a) => a.isVerified).map((a) => a.name);
      const followedSet = new Set(user?.followedArtists || []);
      let artists = allArtists;

      const verifiedFilter = typeof req.query.verified === 'string' ? req.query.verified.trim().toLowerCase() : '';
      if (verifiedFilter === 'true' || verifiedFilter === '1') {
        artists = artists.filter((a) => Boolean(a.isVerified));
      } else if (verifiedFilter === 'false' || verifiedFilter === '0') {
        artists = artists.filter((a) => !a.isVerified);
      }

      const followingFilter = typeof req.query.following === 'string' ? req.query.following.trim().toLowerCase() : '';
      if (followingFilter === 'true' || followingFilter === '1') {
        artists = artists.filter((a) => followedSet.has(normalizeArtistKey(a.name)));
      }

      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      if (q) {
        artists = artists.filter(
          (a: any) =>
            String(a?.name || '').toLowerCase().includes(q) ||
            String(a?.realName || '').toLowerCase().includes(q) ||
            String(a?.hometown || '').toLowerCase().includes(q) ||
            (Array.isArray(a?.genres) && a.genres.some((g: any) => String(g || '').toLowerCase().includes(q)))
        );
      }
      const { page, limit } = parsePaginationParams(req.query, 10, 100);
      const paged = paginateArray(artists, page, limit);
      const enrichedData = paged.data.map((a) =>
        formatPublicArtistProfile(a, followedSet.has(normalizeArtistKey(a.name)))
      );

      res.json({
        success: true,
        total: paged.meta.total,
        page: paged.meta.page,
        limit: paged.meta.limit,
        totalPages: paged.meta.totalPages,
        hasMore: paged.meta.hasMore,
        nextPage: paged.meta.nextPage,
        verifiedArtistNames,
        followedArtistKeys: user?.followedArtists || [],
        pagination: paged.meta,
        data: enrichedData,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tải danh sách nghệ sĩ' });
    }
  });

  // Safe query-based Artist Detail endpoint for mobile (handles spaces, accents, slashes cleanly)
  publicRouter.get('/artists/detail', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const lookup =
        (typeof req.query.id === 'string' && req.query.id.trim()) ||
        (typeof req.query.name === 'string' && req.query.name.trim()) ||
        '';
      if (!lookup) {
        res.status(400).json({
          success: false,
          error: 'Vui lòng truyền tham số ?name=... hoặc ?id=... để lấy thông tin ca sĩ.',
        });
        return;
      }

      const allArtists = await getAllPublicArtists();
      const artist = findArtistByIdOrName(allArtists, lookup);
      if (!artist) {
        res.status(404).json({ success: false, error: 'Không tìm thấy nghệ sĩ.' });
        return;
      }

      const includeLinks = req.query.includeLinks === '1' || req.query.includeLinks === 'true';
      const { page, limit } = parsePaginationParams(req.query, 10, 200);
      const result = await buildArtistDetailPayload(
        artist,
        allArtists,
        req.userContext,
        includeLinks,
        page,
        limit
      );

      res.json({
        success: true,
        total: result.songsPaged.meta.total,
        page: result.songsPaged.meta.page,
        limit: result.songsPaged.meta.limit,
        totalPages: result.songsPaged.meta.totalPages,
        hasMore: result.songsPaged.meta.hasMore,
        nextPage: result.songsPaged.meta.nextPage,
        pagination: result.songsPaged.meta,
        data: result.data,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tải thông tin ca sĩ' });
    }
  });

  publicRouter.get('/artists/:id/songs', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const allArtists = await getAllPublicArtists();
      const artist = findArtistByIdOrName(allArtists, req.params.id);
      if (!artist) {
        res.status(404).json({ success: false, error: 'Không tìm thấy nghệ sĩ.' });
        return;
      }

      const includeLinks = req.query.includeLinks === '1' || req.query.includeLinks === 'true';
      const { page, limit } = parsePaginationParams(req.query, 10, 200);
      const result = await buildArtistDetailPayload(
        artist,
        allArtists,
        req.userContext,
        includeLinks,
        page,
        limit
      );

      const { songs: _songsList, albumTracks: _albumTracksList, ...artistProfile } = result.data;
      res.json({
        success: true,
        artist: artistProfile,
        total: result.songsPaged.meta.total,
        page: result.songsPaged.meta.page,
        limit: result.songsPaged.meta.limit,
        totalPages: result.songsPaged.meta.totalPages,
        hasMore: result.songsPaged.meta.hasMore,
        nextPage: result.songsPaged.meta.nextPage,
        pagination: result.songsPaged.meta,
        data: result.data.songs,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tải bài hát của nghệ sĩ' });
    }
  });

  publicRouter.post('/artists/:id/follow', requireUserAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const user = req.userContext!;
      const allArtists = await getAllPublicArtists();
      const rawParam = req.params.id || (typeof req.body?.artistName === 'string' ? req.body.artistName : '');
      const foundArtist = findArtistByIdOrName(allArtists, rawParam);
      const artistName = foundArtist?.name || String(req.body?.artistName || decodeURIComponent(req.params.id || '')).trim();
      const artistKey = normalizeArtistKey(artistName);

      if (!artistKey) {
        res.status(400).json({ success: false, error: 'Tên hoặc ID ca sĩ không hợp lệ.' });
        return;
      }

      const currentSet = new Set(user.followedArtists);
      const shouldFollow =
        typeof req.body?.follow === 'boolean' ? req.body.follow : !currentSet.has(artistKey);
      if (shouldFollow) currentSet.add(artistKey);
      else currentSet.delete(artistKey);

      const nextFollowed = Array.from(currentSet);
      const savedMember = await writeRtdbJson(
        `members/${user.uid}`,
        { followedArtists: nextFollowed },
        user.idToken,
        'PATCH'
      );
      await writeRtdbJson(
        `users/${user.uid}/followed_artists`,
        { followedArtists: nextFollowed, updatedAt: Date.now() },
        user.idToken,
        'PUT'
      );

      res.json({
        success: savedMember,
        artistId: foundArtist?.id || makeAutoArtistId(artistName),
        artistName,
        artistKey,
        isFollowing: shouldFollow,
        followedArtists: nextFollowed,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi cập nhật theo dõi ca sĩ' });
    }
  });

  publicRouter.get('/artists/:id', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const allArtists = await getAllPublicArtists();
      const artist = findArtistByIdOrName(allArtists, req.params.id);
      if (!artist) {
        res.status(404).json({ success: false, error: 'Không tìm thấy nghệ sĩ.' });
        return;
      }

      const includeLinks = req.query.includeLinks === '1' || req.query.includeLinks === 'true';
      const { page, limit } = parsePaginationParams(req.query, 10, 200);
      const result = await buildArtistDetailPayload(
        artist,
        allArtists,
        req.userContext,
        includeLinks,
        page,
        limit
      );

      res.json({
        success: true,
        total: result.songsPaged.meta.total,
        page: result.songsPaged.meta.page,
        limit: result.songsPaged.meta.limit,
        totalPages: result.songsPaged.meta.totalPages,
        hasMore: result.songsPaged.meta.hasMore,
        nextPage: result.songsPaged.meta.nextPage,
        pagination: result.songsPaged.meta,
        data: result.data,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tải thông tin nghệ sĩ' });
    }
  });

  publicRouter.get('/charts', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const { page, limit } = parsePaginationParams(req.query, 10, 100);
      const includeLinks = req.query.includeLinks === '1' || req.query.includeLinks === 'true';
      const weekKey = getCurrentWeekKey();

      const [songs, weekly, artists] = await Promise.all([
        getAllSongsForUser(req.userContext),
        fetchCachedRtdb<Record<string, number>>(`weekly_plays/${weekKey}`),
        getAllPublicArtists(),
      ]);
      const artistMap = buildArtistLookup(artists);

      const topAllTime = [...songs]
        .sort((a, b) => b.playCount - a.playCount)
        .map((s) => toCompactSong(s, includeLinks, artistMap));
      const topPaged = paginateArray(topAllTime, page, limit);

      const weeklyMap = weekly && typeof weekly === 'object' ? weekly : {};
      const topWeekly = [...songs]
        .map((s) => ({
          ...toCompactSong(s, includeLinks, artistMap),
          weeklyPlayCount: Number(weeklyMap[s.id] || 0),
        }))
        .sort((a, b) => b.weeklyPlayCount - a.weeklyPlayCount || b.playCount - a.playCount);
      const weeklyPaged = paginateArray(topWeekly, page, limit);

      const hasMoreAny = topPaged.meta.hasMore || weeklyPaged.meta.hasMore;

      res.json({
        success: true,
        weekKey,
        page,
        limit,
        total: topPaged.meta.total,
        totalPages: topPaged.meta.totalPages,
        hasMore: hasMoreAny,
        nextPage: hasMoreAny ? page + 1 : null,
        pagination: {
          page,
          limit,
          hasMore: hasMoreAny,
          nextPage: hasMoreAny ? page + 1 : null,
          topSongs: topPaged.meta,
          weeklyTopSongs: weeklyPaged.meta,
        },
        data: {
          topSongs: topPaged.data,
          weeklyTopSongs: weeklyPaged.data,
          weeklyPlays: weekly || null,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tải bảng xếp hạng' });
    }
  });

  // -----------------------------------------------------------------
  // PERSONAL PLAYLISTS (STRICTLY PRIVATE PER USER ACCOUNT)
  // -----------------------------------------------------------------
  publicRouter.get('/playlists', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const user = req.userContext;
      // Guest / unauthenticated API calls MUST NOT see anyone's personal playlists
      if (!user) {
        res.json({
          success: true,
          authenticated: false,
          total: 0,
          page: 1,
          limit: 10,
          totalPages: 1,
          hasMore: false,
          nextPage: null,
          data: [],
          message:
            'Playlist cá nhân là dữ liệu riêng tư theo tài khoản. Vui lòng truyền x-user-token (hoặc Bearer idToken cùng x-api-key) để xem danh sách playlist của tài khoản đang đăng nhập.',
        });
        return;
      }

      const { page, limit } = parsePaginationParams(req.query, 10, 100);
      const includeAllAsAdmin = user.isAdmin && req.query.scope === 'all';
      const playlistsRes = includeAllAsAdmin
        ? await fetchRtdbJson<Record<string, any> | any[]>('playlists', user.idToken)
        : await fetchRtdbJson<Record<string, any> | any[]>(
            'playlists',
            user.idToken,
            {
              orderBy: '"userId"',
              equalTo: JSON.stringify(user.uid),
            }
          );

      const rawList =
        playlistsRes.ok && playlistsRes.data
          ? Array.isArray(playlistsRes.data)
            ? playlistsRes.data.filter(Boolean)
            : Object.values(playlistsRes.data).filter(Boolean)
          : [];

      const scoped = includeAllAsAdmin
        ? rawList
        : rawList.filter((p: any) => p && p.userId === user.uid);

      const formatted = scoped.map((p: any) => ({
        ...p,
        songIds: Array.isArray(p.songIds) ? p.songIds : [],
      }));

      const paged = paginateArray(formatted, page, limit);

      const expandSongs =
        req.query.expand === 'songs' || req.query.expand === 'true' || req.query.expand === '1';
      if (expandSongs && paged.data.length > 0) {
        const [allSongs, artists] = await Promise.all([
          getAllSongsForUser(user),
          getAllPublicArtists(),
        ]);
        const artistMap = buildArtistLookup(artists);
        const byId = new Map(allSongs.map((s) => [s.id, toCompactSong(s, false, artistMap)]));
        for (const pl of paged.data) {
          pl.songs = pl.songIds
            .map((sid: string) => byId.get(sid))
            .filter(Boolean);
        }
      }

      res.json({
        success: true,
        authenticated: true,
        userId: user.uid,
        total: paged.meta.total,
        page: paged.meta.page,
        limit: paged.meta.limit,
        totalPages: paged.meta.totalPages,
        hasMore: paged.meta.hasMore,
        nextPage: paged.meta.nextPage,
        pagination: paged.meta,
        data: paged.data,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tải danh sách playlist cá nhân' });
    }
  });

  publicRouter.get('/playlists/:id', async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const playlistRes = await fetchRtdbJson<any>(
        `playlists/${req.params.id}`,
        req.userContext?.idToken
      );
      if (!playlistRes.ok || !playlistRes.data) {
        if (playlistRes.status === 401 || playlistRes.status === 403) {
          res.status(req.userContext ? 403 : 401).json({
            success: false,
            error: 'Bạn không có quyền truy cập playlist cá nhân này.',
          });
          return;
        }
        res.status(404).json({ success: false, error: 'Không tìm thấy playlist.' });
        return;
      }

      const pl = playlistRes.data;
      const isOwnerOrAdmin = Boolean(
        req.userContext && (pl.userId === req.userContext.uid || req.userContext.isAdmin)
      );
      if (!pl.isPublic && !isOwnerOrAdmin) {
        res.status(req.userContext ? 403 : 401).json({
          success: false,
          error: 'Playlist cá nhân này thuộc về tài khoản khác.',
        });
        return;
      }

      const { page, limit } = parsePaginationParams(req.query, 10, 200);
      const songIds = Array.isArray(pl.songIds) ? pl.songIds : [];
      const [allSongs, artists] = await Promise.all([
        getAllSongsForUser(req.userContext),
        getAllPublicArtists(),
      ]);
      const artistMap = buildArtistLookup(artists);
      const byId = new Map(allSongs.map((s) => [s.id, toCompactSong(s, false, artistMap)]));
      const resolvedSongs = songIds.map((sid: string) => byId.get(sid)).filter(Boolean);
      const songsPaged = paginateArray(resolvedSongs, page, limit);

      res.json({
        success: true,
        total: songsPaged.meta.total,
        page: songsPaged.meta.page,
        limit: songsPaged.meta.limit,
        totalPages: songsPaged.meta.totalPages,
        hasMore: songsPaged.meta.hasMore,
        nextPage: songsPaged.meta.nextPage,
        pagination: songsPaged.meta,
        data: {
          ...pl,
          songIds,
          totalSongs: resolvedSongs.length,
          songs: songsPaged.data,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tải chi tiết playlist' });
    }
  });

  publicRouter.post('/playlists', requireUserAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const user = req.userContext!;
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      if (!name) {
        res.status(400).json({ success: false, error: 'Vui lòng nhập tên playlist.' });
        return;
      }

      const id = `pl_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const playlist = {
        id,
        name: name.slice(0, 100),
        description:
          typeof req.body?.description === 'string'
            ? req.body.description.trim().slice(0, 300)
            : '',
        userId: user.uid,
        songIds: Array.isArray(req.body?.songIds)
          ? Array.from(new Set(req.body.songIds.filter((s: any) => typeof s === 'string')))
          : [],
        isPublic: Boolean(req.body?.isPublic),
        createdAt: new Date().toISOString(),
      };

      const saved = await writeRtdbJson(`playlists/${id}`, playlist, user.idToken, 'PUT');
      if (!saved) {
        res.status(500).json({ success: false, error: 'Không thể lưu playlist lên Firebase.' });
        return;
      }

      res.status(201).json({ success: true, data: playlist });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tạo playlist cá nhân' });
    }
  });

  publicRouter.patch('/playlists/:id', requireUserAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const user = req.userContext!;
      const { id } = req.params;
      const existingRes = await fetchRtdbJson<any>(`playlists/${id}`, user.idToken);
      if (!existingRes.ok || !existingRes.data) {
        res.status(existingRes.status === 401 || existingRes.status === 403 ? 403 : 404).json({
          success: false,
          error:
            existingRes.status === 401 || existingRes.status === 403
              ? 'Bạn không có quyền chỉnh sửa playlist này.'
              : 'Không tìm thấy playlist.',
        });
        return;
      }

      const existing = existingRes.data;
      if (existing.userId !== user.uid && !user.isAdmin) {
        res.status(403).json({
          success: false,
          error: 'Chỉ chủ sở hữu mới được chỉnh sửa playlist này.',
        });
        return;
      }

      let songIds: string[] = Array.isArray(existing.songIds) ? [...existing.songIds] : [];
      if (Array.isArray(req.body?.songIds)) {
        songIds = Array.from(new Set(req.body.songIds.filter((s: any) => typeof s === 'string')));
      }
      if (typeof req.body?.addSongId === 'string' && req.body.addSongId.trim()) {
        const sid = req.body.addSongId.trim();
        if (!songIds.includes(sid)) songIds.push(sid);
      }
      if (typeof req.body?.removeSongId === 'string' && req.body.removeSongId.trim()) {
        const sid = req.body.removeSongId.trim();
        songIds = songIds.filter((s) => s !== sid);
      }

      const updated = {
        ...existing,
        name:
          typeof req.body?.name === 'string' && req.body.name.trim()
            ? req.body.name.trim().slice(0, 100)
            : existing.name,
        description:
          typeof req.body?.description === 'string'
            ? req.body.description.trim().slice(0, 300)
            : existing.description || '',
        isPublic:
          typeof req.body?.isPublic === 'boolean' ? req.body.isPublic : Boolean(existing.isPublic),
        songIds,
      };

      const saved = await writeRtdbJson(`playlists/${id}`, updated, user.idToken, 'PUT');
      if (!saved) {
        res.status(500).json({ success: false, error: 'Không thể cập nhật playlist.' });
        return;
      }

      res.json({ success: true, data: updated });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi cập nhật playlist' });
    }
  });

  publicRouter.delete('/playlists/:id', requireUserAuth, async (req: AuthenticatedApiRequest, res: Response) => {
    try {
      const user = req.userContext!;
      const { id } = req.params;
      const existingRes = await fetchRtdbJson<any>(`playlists/${id}`, user.idToken);
      if (!existingRes.ok || !existingRes.data) {
        res.status(existingRes.status === 401 || existingRes.status === 403 ? 403 : 404).json({
          success: false,
          error:
            existingRes.status === 401 || existingRes.status === 403
              ? 'Bạn không có quyền xóa playlist này.'
              : 'Không tìm thấy playlist.',
        });
        return;
      }

      if (existingRes.data.userId !== user.uid && !user.isAdmin) {
        res.status(403).json({
          success: false,
          error: 'Chỉ chủ sở hữu mới được xóa playlist này.',
        });
        return;
      }

      await writeRtdbJson(`playlists/${id}`, null, user.idToken, 'DELETE');
      res.json({ success: true, deletedId: id });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi xóa playlist' });
    }
  });

  publicRouter.get('/site', async (_req: Request, res: Response) => {
    try {
      const settings = await fetchCachedRtdb<Record<string, unknown>>('site_settings');
      res.json({
        success: true,
        data: {
          ...(normalizeSiteSettingsResponse(settings) || {
            siteName: '',
            siteSlogan: '',
          }),
          appDeepLinkConfig: extractAppDeepLinkConfig(settings),
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Lỗi tải thông tin trang web' });
    }
  });

  // Mount public router on both /api/v1 and /api (while /api/admin/* is already registered above)
  app.use('/api/v1', publicRouter);
  app.use('/api', publicRouter);

  // Unknown /api/* routes return JSON 404 instead of SPA HTML
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      success: false,
      error: 'API endpoint không tồn tại.',
    });
  });

  // -----------------------------------------------------------------
  // ANDROID APP LINKS & iOS UNIVERSAL LINKS (.well-known)
  // -----------------------------------------------------------------
  app.get('/.well-known/assetlinks.json', async (_req: Request, res: Response) => {
    try {
      const settings = await fetchCachedRtdb<Record<string, unknown>>('site_settings', 10000);
      const cfg = extractAppDeepLinkConfig(settings);
      const pkg = cfg.androidPackageName || DEFAULT_ANDROID_PACKAGE;
      const fingerprints = cfg.androidSha256
        ? cfg.androidSha256
            .split(/[\s,;]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json([
        {
          relation: ['delegate_permission/common.handle_all_urls'],
          target: {
            namespace: 'android_app',
            package_name: pkg,
            sha256_cert_fingerprints: fingerprints,
          },
        },
      ]);
    } catch {
      res.status(200).json([]);
    }
  });

  app.get(
    ['/.well-known/apple-app-site-association', '/apple-app-site-association'],
    async (_req: Request, res: Response) => {
      try {
        const settings = await fetchCachedRtdb<Record<string, unknown>>('site_settings', 10000);
        const cfg = extractAppDeepLinkConfig(settings);
        const details = cfg.iosBundleId
          ? [
              {
                appID: cfg.iosBundleId,
                paths: ['/*/*.html', '/bai-hat/*/*.html'],
              },
            ]
          : [];
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.json({
          applinks: {
            apps: [],
            details,
          },
        });
      } catch {
        res.status(200).json({ applinks: { apps: [], details: [] } });
      }
    }
  );

  // -----------------------------------------------------------------
  // SONG PERMALINK SSR META & SMART MOBILE APP LAUNCHER
  // -----------------------------------------------------------------
  const RESERVED_PERMALINK_SLUGS = new Set([
    'api',
    'assets',
    '.well-known',
    'src',
    'node_modules',
    '@vite',
    '@fs',
    'public',
    'dist',
  ]);

  async function renderPermalinkHtml(
    req: Request,
    res: Response,
    next: NextFunction,
    viteServer?: { transformIndexHtml: (url: string, html: string) => Promise<string> }
  ) {
    try {
      const slugParam = String(req.params.slug || '').trim().toLowerCase();
      const codeParam = String(req.params.code || '').trim();
      if (!slugParam || !codeParam || RESERVED_PERMALINK_SLUGS.has(slugParam)) {
        next();
        return;
      }

      const baseUrl = getRequestBaseUrl(req);
      let html = await loadBaseIndexHtml(baseUrl);
      if (!html) {
        next();
        return;
      }

      const [resolved, settings] = await Promise.all([
        findSongOrAlbumTrack(codeParam, undefined, slugParam).catch(() => null),
        fetchCachedRtdb<Record<string, unknown>>('site_settings', 10000).catch(() => null),
      ]);

      const siteCfg = normalizeSiteSettingsResponse(settings) as Record<string, any> | null;
      const siteName = String(siteCfg?.siteName || 'XuanKen Music').trim() || 'XuanKen Music';
      const deepLinkCfg = extractAppDeepLinkConfig(settings);

      if (resolved?.song) {
        const song = resolved.song;
        const pageTitle = `${song.title} - ${song.artists} | ${siteName}`;
        const pageDesc = `Nghe bài hát ${song.title} do ${song.artists} thể hiện trên ${siteName}.`;
        const ogImage = song.coverImage || siteCfg?.logoUrl || OFFICIAL_LOGO_URL;
        const canonicalUrl = `${baseUrl}${song.sharePath}`;
        const appDeepLink = buildSongAppDeepLink(song, deepLinkCfg.appCustomScheme);
        const androidIntentUrl = buildAndroidIntentUrl(song, {
          customScheme: deepLinkCfg.appCustomScheme,
          androidPackageName: deepLinkCfg.androidPackageName,
          fallbackWebUrl: canonicalUrl,
        });

        html = html
          .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlAttr(pageTitle)}</title>`)
          .replace(
            /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
            `<meta name="description" content="${escapeHtmlAttr(pageDesc)}" />`
          )
          .replace(
            /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
            `<meta property="og:title" content="${escapeHtmlAttr(pageTitle)}" />`
          )
          .replace(
            /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
            `<meta property="og:description" content="${escapeHtmlAttr(pageDesc)}" />`
          );

        const launcherPayload = JSON.stringify({
          songId: song.id,
          shareId: song.shareId,
          slug: song.slug,
          appDeepLink,
          androidIntentUrl,
          androidPackageName: deepLinkCfg.androidPackageName,
          autoOpenMobileApp: deepLinkCfg.autoOpenMobileApp,
        }).replace(/</g, '\\u003c');

        const injectedHeadTags = [
          `<link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`,
          `<meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`,
          `<meta property="og:image" content="${escapeHtmlAttr(ogImage)}" />`,
          `<meta name="twitter:title" content="${escapeHtmlAttr(pageTitle)}" />`,
          `<meta name="twitter:description" content="${escapeHtmlAttr(pageDesc)}" />`,
          `<meta name="twitter:image" content="${escapeHtmlAttr(ogImage)}" />`,
          `<meta name="xuanken:song-id" content="${escapeHtmlAttr(song.id)}" />`,
          `<meta name="xuanken:share-code" content="${escapeHtmlAttr(song.shareId)}" />`,
          `<meta property="al:android:url" content="${escapeHtmlAttr(appDeepLink)}" />`,
          ...(deepLinkCfg.androidPackageName
            ? [
                `<meta property="al:android:package" content="${escapeHtmlAttr(deepLinkCfg.androidPackageName)}" />`,
                `<meta property="al:android:app_name" content="${escapeHtmlAttr(siteName)}" />`,
              ]
            : []),
          `<meta property="al:ios:url" content="${escapeHtmlAttr(appDeepLink)}" />`,
          ...(deepLinkCfg.iosBundleId
            ? [
                `<meta property="al:ios:app_store_id" content="${escapeHtmlAttr(deepLinkCfg.iosBundleId)}" />`,
                `<meta property="al:ios:app_name" content="${escapeHtmlAttr(siteName)}" />`,
              ]
            : []),
          `<script>(function(){try{var cfg=${launcherPayload};window.__XUANKEN_SHARED_SONG__=cfg;var ua=navigator.userAgent||'';var isMobile=/Android|iPhone|iPad|iPod|Mobile/i.test(ua);if(!isMobile)return;if(!cfg.autoOpenMobileApp||!cfg.androidIntentUrl||!cfg.androidPackageName)return;if(/[?&]web=1(?:&|$)/i.test(window.location.search))return;var isAndroid=/Android/i.test(ua);if(!isAndroid)return;var key='xk_app_try_'+(cfg.shareId||cfg.songId);if(window.sessionStorage&&sessionStorage.getItem(key))return;if(window.sessionStorage)sessionStorage.setItem(key,'1');window.location.replace(cfg.androidIntentUrl);}catch(e){}})();</script>`,
        ].join('\n    ');

        html = html.replace('</head>', `    ${injectedHeadTags}\n  </head>`);
      }

      if (viteServer) {
        html = await viteServer.transformIndexHtml(req.originalUrl, html);
      }

      res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(html);
    } catch {
      next();
    }
  }

  app.get(['/:slug/:code.html', '/bai-hat/:slug/:code.html'], (req, res, next) =>
    renderPermalinkHtml(req, res, next, options?.viteServer)
  );

  if (IS_VERCEL) {
    app.use(async (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/.well-known')) {
        next();
        return;
      }
      const html = await loadBaseIndexHtml(getRequestBaseUrl(req));
      if (!html) {
        next();
        return;
      }
      res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(html);
    });
  }

  return app;
}

export async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    const app = await createServerApp({ viteServer: vite });
    app.use(vite.middlewares);
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Server running on http://0.0.0.0:${PORT} (development)`);
    });
  } else {
    const app = await createServerApp();
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Server running on http://0.0.0.0:${PORT} (production)`);
    });
  }
}

if (!IS_VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
