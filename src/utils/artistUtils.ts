import type { ArtistBio, ExclusiveAlbum, Song } from '../types/music';

/**
 * Utilities for formatting and normalizing artist names across the app
 */

/**
 * Capitalizes the first letter of each word in an artist's name (e.g. "an clock" -> "An Clock")
 * Handles Vietnamese diacritics, hyphens, and preserves acronyms (e.g. "m-tp" -> "M-TP", "vũ." -> "Vũ.")
 */
export function formatArtistName(name?: string | null): string {
  if (!name) return '';
  const trimmed = name.trim();
  if (!trimmed) return '';

  return trimmed
    .split(' ')
    .map((word) => {
      if (!word) return '';

      // Preserve special tokens like "ft.", "feat."
      const lower = word.toLowerCase();
      if (lower === 'ft.' || lower === 'feat.') {
        return 'ft.';
      }

      // If word has parentheses like "(J97)" or "(JayTee)"
      if (word.startsWith('(') && word.endsWith(')') && word.length > 2) {
        const inner = word.slice(1, -1);
        return `(${formatArtistName(inner)})`;
      }

      // If word contains hyphen like "m-tp" -> "M-TP"
      if (word.includes('-')) {
        return word
          .split('-')
          .map((part) => {
            if (!part) return '';
            // If already all-caps acronym like "TP"
            if (part.length <= 2 && part === part.toUpperCase()) return part;
            return part.charAt(0).toUpperCase() + part.slice(1);
          })
          .join('-');
      }

      // If word is completely lowercase, capitalize first letter
      if (word === word.toLowerCase()) {
        return word.charAt(0).toUpperCase() + word.slice(1);
      }

      // If word is already mixed case (like XuanKen, JustaTee, DJ), keep its casing but ensure first char is capitalized
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

export const ARTIST_DEFAULT_COVER_URL =
  'https://res.cloudinary.com/karaokenbpro-ga/image/upload/v1795941777/IMAGE/LOGOOFFICIAL.webp';

const LEGACY_LOGO_PREFIX =
  'https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/logoofficial.png';

/**
 * Normalizes artist name for case-insensitive matching
 */
export function normalizeArtistKey(name?: string | null): string {
  return (name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Splits a comma-separated artists string into unique individual artist names (preserving order)
 */
export function parseArtistNames(artistsStr?: string | null): string[] {
  if (!artistsStr) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of artistsStr.split(',')) {
    const cleaned = part.trim().replace(/\s+/g, ' ');
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }

  return result;
}

/**
 * Generates a deterministic, Firebase RTDB-safe ID (no '.', '#', '$', '[', ']', '/') from an artist name
 */
export function makeAutoArtistId(artistName: string): string {
  const key = normalizeArtistKey(artistName) || 'ca-si';
  const asciiSlug = key
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);

  // Deterministic FNV-1a 32-bit hash so names with different accents/punctuation never collide
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const shortHash = (hash >>> 0).toString(36).slice(0, 6);

  return `artist-${asciiSlug || 'singer'}-${shortHash}`;
}

export interface CatalogArtistSummary {
  key: string;
  name: string;
  songCount: number;
  sampleCover: string;
}

function sanitizeSampleCover(cover?: string | null): string {
  if (!cover || typeof cover !== 'string') return '';
  const trimmed = cover.trim();
  if (!trimmed) return '';
  if (trimmed.toLowerCase().startsWith(LEGACY_LOGO_PREFIX)) {
    return ARTIST_DEFAULT_COVER_URL;
  }
  return trimmed;
}

/**
 * Extracts every unique singer appearing across songs and exclusive albums
 */
export function extractCatalogArtists(
  songs: Song[] = [],
  exclusiveAlbums: ExclusiveAlbum[] = []
): CatalogArtistSummary[] {
  const artistMap = new Map<string, CatalogArtistSummary>();

  const recordArtistString = (artistsStr?: string | null, coverImage?: string | null) => {
    const names = parseArtistNames(artistsStr);
    const cover = sanitizeSampleCover(coverImage);
    for (const rawName of names) {
      const key = normalizeArtistKey(rawName);
      if (!key) continue;
      const existing = artistMap.get(key);
      if (existing) {
        existing.songCount += 1;
        if (!existing.sampleCover && cover) {
          existing.sampleCover = cover;
        }
      } else {
        artistMap.set(key, {
          key,
          name: rawName,
          songCount: 1,
          sampleCover: cover,
        });
      }
    }
  };

  for (const s of songs) {
    recordArtistString(s?.artists, s?.coverImage);
  }

  for (const alb of exclusiveAlbums) {
    const albumTracks = Array.isArray(alb?.songs) ? alb.songs : [];
    for (const track of albumTracks) {
      recordArtistString(track?.artists, track?.coverImage || alb?.coverImage);
    }
  }

  return Array.from(artistMap.values());
}

/**
 * Checks whether a comma-separated artists string includes the given artist name (exact token match)
 */
export function songHasArtist(artistsStr: string | undefined | null, targetArtistName: string): boolean {
  const targetKey = normalizeArtistKey(targetArtistName);
  if (!targetKey || !artistsStr) return false;
  return parseArtistNames(artistsStr).some((a) => normalizeArtistKey(a) === targetKey);
}

/**
 * Builds a clean, real ArtistBio object for a singer found on the website
 */
export function buildAutoArtistBio(artistName: string, sampleCover?: string): ArtistBio {
  const cleanName = artistName.trim().replace(/\s+/g, ' ');
  const displayName = formatArtistName(cleanName) || cleanName;
  const cover = sanitizeSampleCover(sampleCover) || ARTIST_DEFAULT_COVER_URL;

  return {
    id: makeAutoArtistId(cleanName),
    name: cleanName,
    avatarUrl: cover,
    genres: ['V-Pop'],
    isVerified: false,
    bio: `${displayName} là ca sĩ có các tác phẩm âm nhạc trên hệ thống XuanKen Music.`,
  };
}

/**
 * Formats a comma-separated list of artists (e.g. "an clock, justatee" -> "An Clock, JustaTee")
 */
export function formatArtistsString(artistsStr?: string | null): string {
  if (!artistsStr) return '';
  return artistsStr
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean)
    .map((a) => formatArtistName(a))
    .join(', ');
}
