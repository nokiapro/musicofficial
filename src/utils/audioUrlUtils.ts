import { isSongInScheduledFreeListen } from './freeListenUtils';

export function normalizeAudioUrl(url?: unknown): string {
  if (typeof url !== 'string') return '';
  let trimmed = url.trim();
  if (!trimmed) return '';

  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:text/html')) {
    return '';
  }

  // Upgrade http:// to https:// on external hosts to prevent HTTPS Mixed Content blocking
  if (
    lower.startsWith('http://') &&
    !lower.startsWith('http://localhost') &&
    !lower.startsWith('http://127.0.0.1')
  ) {
    trimmed = 'https://' + trimmed.slice(7);
  }

  // Convert GitHub web blob URL to raw CDN URL
  // Example: https://github.com/user/repo/blob/main/file.mp3 -> https://raw.githubusercontent.com/user/repo/main/file.mp3
  const ghBlobMatch = trimmed.match(
    /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/i
  );
  if (ghBlobMatch) {
    trimmed = `https://raw.githubusercontent.com/${ghBlobMatch[1]}/${ghBlobMatch[2]}/${ghBlobMatch[3]}`;
  }

  // Convert Google Drive share URL to direct download/stream URL
  const gdriveFileMatch = trimmed.match(
    /^https?:\/\/drive\.google\.com\/file\/d\/([^/?#]+)/i
  );
  if (gdriveFileMatch) {
    trimmed = `https://drive.google.com/uc?export=download&id=${gdriveFileMatch[1]}`;
  } else {
    const gdriveOpenMatch = trimmed.match(
      /^https?:\/\/drive\.google\.com\/open\?id=([^&#]+)/i
    );
    if (gdriveOpenMatch) {
      trimmed = `https://drive.google.com/uc?export=download&id=${gdriveOpenMatch[1]}`;
    }
  }

  // Convert Dropbox share URLs to direct raw stream URL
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

  // Encode raw spaces safely
  if (/\s/.test(trimmed)) {
    trimmed = trimmed.replace(/ /g, '%20');
  }

  return trimmed;
}

export function isPlaceholderAudioUrl(url?: string | null): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  return (
    trimmed.includes('/demo1.mp3') ||
    trimmed.includes('/demo2.mp3') ||
    trimmed.includes('/demo3.mp3')
  );
}

export function normalizeAudioFormat(val?: unknown): '128' | '320' {
  if (typeof val !== 'string') return '128';
  const upper = val.trim().toUpperCase();
  if (upper === '320' || upper === '320KBPS' || upper === 'WAV' || upper === 'LOSSLESS') {
    return '320';
  }
  return '128';
}

export interface AudioCandidateSongLike {
  id: string;
  audioFormat?: string;
  isAlbumTrack?: boolean;
  freeListenStartAt?: number | string | null;
  freeListenEndAt?: number | string | null;
  freeListenMp3_128Url?: string;
  freeListenMp3Url?: string;
  demoUrl?: string;
  mp3_128Url?: string;
  mp3Url?: string;
  wavUrl?: string;
}

/**
 * Builds an ordered, deduplicated list of playable URLs for a song so the audio engine
 * can seamlessly fall back across formats/sources on the SAME song before failing.
 * Note: Both 128kbps (mp3_128Url) and 320kbps (mp3Url) are protected for paid songs.
 */
export function buildAudioCandidateUrls(opts: {
  song: AudioCandidateSongLike | null | undefined;
  preferredFormat: '128' | '320' | 'MP3' | 'WAV';
  hasFullAccess: boolean;
  masterOverride?: { mp3_128Url?: string; mp3Url?: string; wavUrl?: string } | null;
}): string[] {
  const { song, preferredFormat, hasFullAccess, masterOverride } = opts;
  if (!song) return [];

  const scheduledFreeActive = isSongInScheduledFreeListen(song);
  const demo = normalizeAudioUrl(song.demoUrl);
  const mp3128 = normalizeAudioUrl(
    masterOverride?.mp3_128Url ||
      song.mp3_128Url ||
      (scheduledFreeActive ? song.freeListenMp3_128Url : '')
  );
  const mp3320 = normalizeAudioUrl(
    masterOverride?.mp3Url ||
      song.mp3Url ||
      masterOverride?.wavUrl ||
      song.wavUrl ||
      (scheduledFreeActive ? song.freeListenMp3Url : '')
  );

  const rawOrder: string[] = [];

  if (!hasFullAccess) {
    // Public guest / non-buyer: ONLY public 60s demoUrl (128kbps & 320kbps are secured)
    if (demo) rawOrder.push(demo);
  } else {
    const resolvedPref = normalizeAudioFormat(preferredFormat);
    if (resolvedPref === '320') {
      if (mp3320) rawOrder.push(mp3320);
      if (mp3128) rawOrder.push(mp3128);
      if (demo) rawOrder.push(demo);
    } else {
      if (mp3128) rawOrder.push(mp3128);
      if (mp3320) rawOrder.push(mp3320);
      if (demo) rawOrder.push(demo);
    }
  }

  const seen = new Set<string>();
  const validCandidates: string[] = [];
  for (const candidate of rawOrder) {
    if (!candidate || isPlaceholderAudioUrl(candidate) || seen.has(candidate)) continue;
    seen.add(candidate);
    validCandidates.push(candidate);
  }

  return validCandidates;
}
