export const DEFAULT_APP_CUSTOM_SCHEME = 'xuankenmusic';
export const DEFAULT_ANDROID_PACKAGE = 'com.xuanken.music';

const RESERVED_TOP_SEGMENTS = new Set([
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

export function sanitizeAppCustomScheme(scheme?: string | null): string {
  const raw = String(scheme || '').trim().toLowerCase();
  const cleaned = raw.replace(/[^a-z0-9+.-]/g, '');
  if (!cleaned || !/^[a-z]/.test(cleaned)) {
    return DEFAULT_APP_CUSTOM_SCHEME;
  }
  return cleaned;
}

export function slugifyVietnamese(input?: string | null): string {
  const raw = String(input || '').trim();
  if (!raw) return 'bai-hat';
  const slug = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
  return slug || 'bai-hat';
}

export function buildSongSlug(
  title?: string | null,
  artists?: string | null
): string {
  const titleSlug = slugifyVietnamese(title || 'bai-hat');
  const rawArtists = String(artists || '').trim();
  if (!rawArtists) return titleSlug.slice(0, 96);

  const artistSlug = slugifyVietnamese(rawArtists);
  if (!artistSlug || artistSlug === 'bai-hat') return titleSlug.slice(0, 96);

  // Avoid duplicating artist slug if already at the end of titleSlug
  const combined =
    titleSlug === artistSlug || titleSlug.endsWith(`-${artistSlug}`)
      ? titleSlug
      : `${titleSlug}-${artistSlug}`;
  return combined.slice(0, 96).replace(/-+$/g, '') || 'bai-hat';
}

function fnv1aHash(str: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function getSongShareCode(
  songId?: string | null,
  customShareId?: string | null
): string {
  const explicit = String(customShareId || '').trim();
  if (explicit && /^[A-Za-z0-9_-]{4,32}$/.test(explicit)) {
    return explicit.toLowerCase();
  }
  const cleanId = String(songId || 'song').trim() || 'song';
  const h1 = fnv1aHash(cleanId, 0x811c9dc5);
  const h2 = fnv1aHash(`${cleanId}#xk`, 0x9e3779b1);
  const combined = (BigInt(h1) << 16n) ^ BigInt(h2);
  const codeBody = combined.toString(36).toLowerCase().padStart(6, '0').slice(-6);
  return `xk${codeBody}`;
}

export interface SongPermalinkLike {
  id: string;
  title?: string | null;
  artists?: string | null;
  shareId?: string | null;
}

export function buildSongPermalinkPath(song: SongPermalinkLike): string {
  const slug = buildSongSlug(song.title, song.artists);
  const code = getSongShareCode(song.id, song.shareId);
  return `/${slug}/${code}.html`;
}

export function buildSongPermalinkUrl(
  origin: string,
  song: SongPermalinkLike
): string {
  const cleanOrigin = String(origin || '').trim().replace(/\/+$/, '');
  const path = buildSongPermalinkPath(song);
  return cleanOrigin ? `${cleanOrigin}${path}` : path;
}

export function buildSongAppDeepLink(
  song: SongPermalinkLike,
  customScheme?: string | null
): string {
  const scheme = sanitizeAppCustomScheme(customScheme);
  const slug = buildSongSlug(song.title, song.artists);
  const code = getSongShareCode(song.id, song.shareId);
  return `${scheme}://song/${encodeURIComponent(song.id)}?code=${encodeURIComponent(code)}&slug=${encodeURIComponent(slug)}`;
}

export function buildAndroidIntentUrl(
  song: SongPermalinkLike,
  opts: {
    customScheme?: string | null;
    androidPackageName?: string | null;
    fallbackWebUrl: string;
  }
): string {
  const scheme = sanitizeAppCustomScheme(opts.customScheme);
  const pkg = String(opts.androidPackageName || '').trim();
  const slug = buildSongSlug(song.title, song.artists);
  const code = getSongShareCode(song.id, song.shareId);
  const fallback = String(opts.fallbackWebUrl || '').trim();

  if (!pkg) {
    return buildSongAppDeepLink(song, scheme);
  }

  let safeFallback = fallback;
  if (safeFallback && !/[?&]web=1(?:&|$)/i.test(safeFallback)) {
    safeFallback += safeFallback.includes('?') ? '&web=1' : '?web=1';
  }

  return (
    `intent://song/${encodeURIComponent(song.id)}?code=${encodeURIComponent(code)}&slug=${encodeURIComponent(slug)}` +
    `#Intent;scheme=${scheme};package=${encodeURIComponent(pkg)};` +
    (safeFallback ? `S.browser_fallback_url=${encodeURIComponent(safeFallback)};` : '') +
    `end`
  );
}

export interface ParsedSongPermalink {
  slug: string;
  code: string;
  rawPath: string;
}

export function parseSongPermalinkPath(input?: string | null): ParsedSongPermalink | null {
  const raw = String(input || '').trim();
  if (!raw) return null;

  let pathname = raw;
  try {
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw)) {
      const parsed = new URL(raw);
      // Handle custom app scheme: xuankenmusic://song/<songId>?code=...&slug=...
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        const hostPart = parsed.hostname.toLowerCase();
        const seg = parsed.pathname.replace(/^\/+|\/+$/g, '');
        if (hostPart === 'song' && seg) {
          return {
            slug: parsed.searchParams.get('slug') || 'song',
            code: parsed.searchParams.get('code') || seg,
            rawPath: raw,
          };
        }
      }
      pathname = parsed.pathname;
    }
  } catch {
    // fallback to raw string parsing
  }

  const cleanPath = pathname.split(/[?#]/)[0].trim();
  const match = cleanPath.match(
    /^\/(?:bai-hat\/)?([a-z0-9][a-z0-9-]*)\/([A-Za-z0-9_-]{3,80})\.html$/i
  );
  if (!match) return null;

  const slug = match[1].toLowerCase();
  if (RESERVED_TOP_SEGMENTS.has(slug)) return null;

  return {
    slug,
    code: match[2],
    rawPath: cleanPath,
  };
}

export function extractSongIdentifierFromInput(input?: string | null): string | null {
  const raw = String(input || '').trim();
  if (!raw) return null;

  const parsedPermalink = parseSongPermalinkPath(raw);
  if (parsedPermalink) {
    return parsedPermalink.code;
  }

  try {
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw) || raw.includes('?')) {
      const urlObj = new URL(
        raw.startsWith('http') || raw.includes('://') ? raw : `https://local.invalid${raw.startsWith('/') ? '' : '/'}${raw}`
      );
      const songQ = urlObj.searchParams.get('song') || urlObj.searchParams.get('code') || urlObj.searchParams.get('id');
      if (songQ && songQ.trim()) return songQ.trim();
    }
  } catch {
    // ignore URL parse error
  }

  // Fallback raw code / song ID
  return raw;
}

export function matchesSongPermalinkIdentifier(
  song: SongPermalinkLike,
  codeOrId?: string | null
): boolean {
  const target = String(codeOrId || '').trim().toLowerCase();
  if (!target || !song?.id) return false;

  const idLower = song.id.toLowerCase();
  if (
    idLower === target ||
    `song-${idLower}` === target ||
    idLower === `song-${target}`
  ) {
    return true;
  }

  if (song.shareId && song.shareId.trim().toLowerCase() === target) {
    return true;
  }

  const computedCode = getSongShareCode(song.id, song.shareId).toLowerCase();
  return computedCode === target;
}
