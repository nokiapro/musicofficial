import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Disc3,
  Edit3,
  ExternalLink,
  Github,
  Link2,
  Music2,
  RefreshCw,
  Replace,
  Save,
  Search,
  Sparkles,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { get, ref, update } from 'firebase/database';
import { auth, rtdb } from '../../services/firebase';
import { useMusic } from '../../context/MusicContext';
import { normalizeAudioUrl } from '../../utils/audioUrlUtils';
import type { Song } from '../../types/music';

interface ProbeResult {
  url: string;
  ok: boolean;
  status: number | 'ERR';
  reason: string;
  contentType?: string;
  host?: string;
}

interface AudioFieldsSet {
  demoUrl: string;
  mp3_128Url: string;
  mp3Url: string;
}

interface AudioProbesSet {
  demoUrl: ProbeResult | null;
  mp3_128Url: ProbeResult | null;
  mp3Url: ProbeResult | null;
}

interface TierStat {
  total: number;
  ok: number;
  broken: number;
  empty: number;
}

interface SongLinkReport {
  id: string;
  stt: number;
  title: string;
  artists: string;
  price: number;
  fields: AudioFieldsSet;
  probes: AudioProbesSet;
  hasAnyWorking: boolean;
  hasAnyBroken: boolean;
  isEmpty: boolean;
  githubBackup: { fileName: string; url: string } | null;
}

interface AlbumTrackLinkReport {
  id: string;
  albumId: string;
  albumTitle: string;
  stt: number;
  title: string;
  artists: string;
  fields: AudioFieldsSet;
  probes: AudioProbesSet;
  hasAnyWorking: boolean;
  hasAnyBroken: boolean;
  isEmpty: boolean;
  githubBackup: { fileName: string; url: string } | null;
}

interface LinkCheckResponse {
  success: boolean;
  checkedAt: string;
  fallbackMode?: boolean;
  summary: {
    totalSongs: number;
    healthySongs: number;
    brokenSongs: number;
    emptySongs: number;
    totalAlbums?: number;
    totalAlbumTracks: number;
    healthyAlbumTracks?: number;
    brokenAlbumTracks: number;
    emptyAlbumTracks?: number;
    githubFilesCount: number;
    githubMatchedCount: number;
    githubAlbumMatchedCount?: number;
    hostErrors: Record<string, number>;
    linkStats?: {
      songs: {
        demo: TierStat;
        mp3_128: TierStat;
        mp3_320: TierStat;
      };
      albums: {
        totalAlbums: number;
        totalTracks: number;
        healthyTracks: number;
        brokenTracks: number;
        emptyTracks: number;
        demo: TierStat;
        mp3_128: TierStat;
        mp3_320: TierStat;
      };
    };
  };
  songs: SongLinkReport[];
  albumTracks?: AlbumTrackLinkReport[];
}

interface AdminAudioLinksModalProps {
  isOpen: boolean;
  onClose: () => void;
  onEditSong: (song: Song) => void;
}

type CategoryTab = 'all' | 'demo' | '128' | '320' | 'albums';
type FilterMode = 'broken' | 'empty' | 'github' | 'healthy' | 'all';

function normalizeTitleMatchKey(str: string): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function computeTierStats(
  items: Array<{ fields: AudioFieldsSet; probes: AudioProbesSet }>
): { demo: TierStat; mp3_128: TierStat; mp3_320: TierStat } {
  const countField = (field: keyof AudioFieldsSet): TierStat => {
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
}

async function readJsonSafe(res: Response): Promise<{
  ok: boolean;
  status: number;
  isNonJsonBackendMissing: boolean;
  data: any;
  errorText?: string;
}> {
  const rawText = await res.text();
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const trimmed = rawText.trim();
  const looksJson =
    ct.includes('application/json') ||
    trimmed.startsWith('{') ||
    trimmed.startsWith('[');

  if (looksJson && trimmed) {
    try {
      const parsed = JSON.parse(trimmed);
      return {
        ok: res.ok && parsed?.success !== false,
        status: res.status,
        isNonJsonBackendMissing: false,
        data: parsed,
        errorText: parsed?.error,
      };
    } catch {
      // Fall through to non-JSON handling
    }
  }

  return {
    ok: false,
    status: res.status,
    isNonJsonBackendMissing: res.status === 404 || res.status === 405 || !looksJson,
    data: null,
    errorText: trimmed ? trimmed.slice(0, 140) : `HTTP ${res.status}`,
  };
}

function probeAudioElementMetadata(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof Audio === 'undefined') {
      resolve(false);
      return;
    }
    const audio = new Audio();
    let settled = false;
    const cleanup = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      audio.onloadedmetadata = null;
      audio.oncanplay = null;
      audio.onerror = null;
      audio.src = '';
      resolve(ok);
    };
    const timer = setTimeout(() => cleanup(false), 6000);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => cleanup(true);
    audio.oncanplay = () => cleanup(true);
    audio.onerror = () => cleanup(false);
    audio.src = url;
  });
}

async function probeAudioUrlBrowser(rawUrl: string): Promise<ProbeResult> {
  const normalized = normalizeAudioUrl(rawUrl);
  if (!normalized) {
    return { url: rawUrl, ok: false, status: 'ERR', reason: 'Link trống' };
  }
  let host = 'unknown';
  try {
    host = new URL(normalized).hostname;
  } catch {
    return { url: normalized, ok: false, status: 'ERR', reason: 'Định dạng URL không hợp lệ' };
  }

  const doFetchProbe = async (method: 'HEAD' | 'GET') => {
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
    let r = await doFetchProbe('HEAD');
    if (r.status === 405 || r.status === 501 || r.status === 403) {
      r = await doFetchProbe('GET');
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
    if (err?.name !== 'AbortError') {
      const canPlay = await probeAudioElementMetadata(normalized);
      if (canPlay) {
        return { url: normalized, ok: true, status: 200, reason: 'OK (Audio)', host };
      }
    }
    return {
      url: normalized,
      ok: false,
      status: 'ERR',
      reason: err?.name === 'AbortError' ? 'Timeout (>7s)' : 'Lỗi tải hoặc link không phát được',
      host,
    };
  }
}

export const AdminAudioLinksModal: React.FC<AdminAudioLinksModalProps> = ({
  isOpen,
  onClose,
  onEditSong,
}) => {
  const { songs, editSong, exclusiveAlbums, updateSongInAlbum } = useMusic();

  const [isChecking, setIsChecking] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [report, setReport] = useState<LinkCheckResponse | null>(null);

  const [categoryTab, setCategoryTab] = useState<CategoryTab>('all');
  const [filterMode, setFilterMode] = useState<FilterMode>('broken');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAlbumFilter, setSelectedAlbumFilter] = useState<string>('all');

  // Bulk Find & Replace controls
  const [findText, setFindText] = useState('https://res.cloudinary.com/drm0qanb5/');
  const [replaceText, setReplaceText] = useState('');
  const [replaceFields, setReplaceFields] = useState<Record<string, boolean>>({
    demoUrl: true,
    mp3_128Url: true,
    mp3Url: true,
  });
  const [replaceIncludeSongs, setReplaceIncludeSongs] = useState(true);
  const [replaceIncludeAlbums, setReplaceIncludeAlbums] = useState(true);

  // GitHub restore target fields
  const [ghApplyToDemo, setGhApplyToDemo] = useState(true);
  const [ghApplyTo128, setGhApplyTo128] = useState(false);
  const [ghApplyToMp3, setGhApplyToMp3] = useState(true);
  const [ghIncludeAlbums, setGhIncludeAlbums] = useState(true);

  // Inline quick link edit state
  const [quickEditKey, setQuickEditKey] = useState<string | null>(null);
  const [quickDemo, setQuickDemo] = useState('');
  const [quick128, setQuick128] = useState('');
  const [quick320, setQuick320] = useState('');

  const runBrowserFallbackCheck = async (): Promise<LinkCheckResponse> => {
    const [songsSnap, mastersSnap, albumsSnap] = await Promise.all([
      get(ref(rtdb, 'songs')),
      get(ref(rtdb, 'song_masters')).catch(() => null),
      get(ref(rtdb, 'exclusive_albums')).catch(() => null),
    ]);

    const rawSongsMap = songsSnap.exists() ? songsSnap.val() : {};
    const mastersMap: Record<string, any> = mastersSnap?.exists() ? mastersSnap.val() || {} : {};
    const rawAlbumsData = albumsSnap?.exists() ? albumsSnap.val() : exclusiveAlbums;

    const songEntries: Array<[string, any]> = Array.isArray(rawSongsMap)
      ? rawSongsMap.map((s, idx): [string, any] => [s?.id || `song-${idx + 1}`, s]).filter(([, s]) => Boolean(s))
      : Object.entries(rawSongsMap || {}).filter(([, s]) => Boolean(s));

    if (songEntries.length === 0 && songs.length > 0) {
      for (const s of songs) {
        songEntries.push([s.id, s]);
      }
    }

    let githubFiles: Array<{ name: string; cleanKey: string; url: string }> = [];
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 5000);
      const ghResp = await fetch(
        'https://api.github.com/repos/nokiapro/xuankenofficial/contents/musicofficial',
        { signal: ctrl.signal }
      );
      clearTimeout(t);
      if (ghResp.ok) {
        const items = await ghResp.json();
        if (Array.isArray(items)) {
          githubFiles = items
            .filter((f) => f && typeof f.name === 'string' && /\.mp3$/i.test(f.name))
            .map((f) => ({
              name: f.name,
              cleanKey: normalizeTitleMatchKey(
                f.name.replace(/\.mp3$/i, '').replace(/-XUANKEN$/i, '')
              ),
              url: `https://raw.githubusercontent.com/nokiapro/xuankenofficial/main/musicofficial/${encodeURIComponent(f.name)}`,
            }));
        }
      }
    } catch {
      // Ignore optional GitHub API error
    }

    const uniqueUrls = new Set<string>();
    for (const [key, raw] of songEntries) {
      const id = raw?.id || key;
      const m = mastersMap[id];
      for (const u of [raw?.demoUrl, m?.mp3_128Url || raw?.mp3_128Url, m?.mp3Url || raw?.mp3Url]) {
        if (typeof u === 'string' && u.trim()) uniqueUrls.add(u.trim());
      }
    }

    const rawAlbumsEntries: Array<[string, any]> = rawAlbumsData
      ? Array.isArray(rawAlbumsData)
        ? rawAlbumsData.map((a, idx): [string, any] => [String(idx), a]).filter(([, a]) => Boolean(a))
        : Object.entries(rawAlbumsData).filter(([, a]) => Boolean(a))
      : [];

    for (const [, alb] of rawAlbumsEntries) {
      const tracks = Array.isArray(alb?.songs)
        ? alb.songs.filter(Boolean)
        : alb?.songs && typeof alb.songs === 'object'
        ? Object.values(alb.songs).filter(Boolean)
        : [];
      for (const t of tracks as any[]) {
        for (const u of [t?.demoUrl, t?.mp3_128Url, t?.mp3Url, t?.wavUrl]) {
          if (typeof u === 'string' && u.trim()) uniqueUrls.add(u.trim());
        }
      }
    }

    const probeMap = new Map<string, ProbeResult>();
    const allUrls = Array.from(uniqueUrls);
    for (let i = 0; i < allUrls.length; i += 10) {
      const batch = allUrls.slice(i, i + 10);
      const results = await Promise.all(batch.map((u) => probeAudioUrlBrowser(u)));
      batch.forEach((rawU, idx) => {
        probeMap.set(rawU, results[idx]);
      });
    }

    const hostErrorCounts: Record<string, number> = {};
    let healthySongs = 0;
    let brokenSongs = 0;
    let emptySongs = 0;

    const songReports: SongLinkReport[] = songEntries
      .map(([key, raw]) => {
        const id = raw?.id || key;
        const m = mastersMap[id];
        const fields: AudioFieldsSet = {
          demoUrl: String(raw?.demoUrl || '').trim(),
          mp3_128Url: String(m?.mp3_128Url || raw?.mp3_128Url || '').trim(),
          mp3Url: String(m?.mp3Url || raw?.mp3Url || '').trim(),
        };
        const probes: AudioProbesSet = {
          demoUrl: fields.demoUrl ? probeMap.get(fields.demoUrl) || null : null,
          mp3_128Url: fields.mp3_128Url ? probeMap.get(fields.mp3_128Url) || null : null,
          mp3Url: fields.mp3Url ? probeMap.get(fields.mp3Url) || null : null,
        };

        const presentProbes = Object.values(probes).filter(Boolean) as ProbeResult[];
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
    const albumTrackReports: AlbumTrackLinkReport[] = [];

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
        const fields: AudioFieldsSet = {
          demoUrl: String(t?.demoUrl || '').trim(),
          mp3_128Url: String(t?.mp3_128Url || '').trim(),
          mp3Url: String(t?.mp3Url || t?.wavUrl || '').trim(),
        };
        const probes: AudioProbesSet = {
          demoUrl: fields.demoUrl ? probeMap.get(fields.demoUrl) || null : null,
          mp3_128Url: fields.mp3_128Url ? probeMap.get(fields.mp3_128Url) || null : null,
          mp3Url: fields.mp3Url ? probeMap.get(fields.mp3Url) || null : null,
        };

        const presentProbes = Object.values(probes).filter(Boolean) as ProbeResult[];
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

    const songsTierStats = computeTierStats(songReports);
    const albumsTierStats = computeTierStats(albumTrackReports);

    return {
      success: true,
      fallbackMode: true,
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
    };
  };

  const runBrowserFallbackBulkReplace = async (payload: {
    mode: 'replace' | 'updates';
    findText?: string;
    replaceText?: string;
    fields?: string[];
    includeSongs?: boolean;
    includeAlbums?: boolean;
    updates?: Array<{
      songId: string;
      demoUrl?: string;
      mp3_128Url?: string;
      mp3Url?: string;
    }>;
    albumUpdates?: Array<{
      albumId: string;
      trackId: string;
      demoUrl?: string;
      mp3_128Url?: string;
      mp3Url?: string;
    }>;
  }) => {
    const [songsSnap, mastersSnap, albumsSnap] = await Promise.all([
      get(ref(rtdb, 'songs')),
      get(ref(rtdb, 'song_masters')).catch(() => null),
      get(ref(rtdb, 'exclusive_albums')).catch(() => null),
    ]);
    const rawSongsMap = songsSnap.exists() ? songsSnap.val() : {};
    const mastersMap: Record<string, any> = mastersSnap?.exists() ? mastersSnap.val() || {} : {};
    const entries: Array<[string, any]> = Array.isArray(rawSongsMap)
      ? rawSongsMap.map((s, idx): [string, any] => [String(idx), s]).filter(([, s]) => Boolean(s))
      : Object.entries(rawSongsMap || {}).filter(([, s]) => Boolean(s));

    const rawAlbumsMap = albumsSnap?.exists() ? albumsSnap.val() : {};
    const albumEntries: Array<[string, any]> = Array.isArray(rawAlbumsMap)
      ? rawAlbumsMap.map((a, idx): [string, any] => [String(idx), a]).filter(([, a]) => Boolean(a))
      : Object.entries(rawAlbumsMap || {}).filter(([, a]) => Boolean(a));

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

    if (payload.mode === 'replace') {
      const findStr = (payload.findText || '').trim();
      const replaceStr = (payload.replaceText || '').trim();
      const includeSongs = payload.includeSongs !== false;
      const includeAlbums = payload.includeAlbums !== false;
      const targetFields = (payload.fields || ['demoUrl', 'mp3_128Url', 'mp3Url']).filter((f) =>
        ['demoUrl', 'mp3_128Url', 'mp3Url'].includes(f)
      );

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
              const cur = String(raw?.[f] || '');
              if (cur.includes(findStr)) {
                songPatch[f] = cur.split(findStr).join(replaceStr);
                changed = true;
              }
            } else {
              const cur = String(master?.[f] || raw?.[f] || '');
              if (cur.includes(findStr)) {
                const next = cur.split(findStr).join(replaceStr);
                masterPatch[f] = next;
                songPatch[f] = isPaid ? '' : next;
                changed = true;
              }
            }
          }

          if (changed) {
            if (Object.keys(masterPatch).length > 0) {
              await update(ref(rtdb, `song_masters/${songId}`), {
                id: songId,
                price: Math.max(0, Number(raw?.price) || 0),
                ...masterPatch,
                updatedAt: new Date().toISOString(),
              });
            }
            if (Object.keys(songPatch).length > 0) {
              await update(ref(rtdb, `songs/${key}`), songPatch);
            }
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
          const iterKeys = isSongsArray ? tracksList.map((_: any, i: number) => i) : Object.keys(tracksList);

          for (const tKey of iterKeys) {
            const track = tracksList[tKey];
            if (!track || typeof track !== 'object') continue;
            const trackId = String(track.id || `${albumId}-track-${tKey}`);
            const trackPatch: Record<string, any> = {};
            let trackChanged = false;

            for (const f of targetFields) {
              const cur = String(track[f] || '');
              if (cur.includes(findStr)) {
                trackPatch[f] = cur.split(findStr).join(replaceStr);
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
            await update(ref(rtdb, `exclusive_albums/${albKey}`), { songs: tracksList });
          }
        }
      }
    } else {
      const entryById = new Map<string, { key: string; raw: any }>();
      for (const [k, r] of entries) {
        entryById.set(r?.id || k, { key: k, raw: r });
      }
      for (const item of payload.updates || []) {
        const found = entryById.get(item.songId);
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
          await update(ref(rtdb, `song_masters/${item.songId}`), {
            id: item.songId,
            price: Math.max(0, Number(found.raw?.price) || 0),
            ...masterPatch,
            updatedAt: new Date().toISOString(),
          });
        }
        if (Object.keys(songPatch).length > 0) {
          await update(ref(rtdb, `songs/${found.key}`), songPatch);
        }
        if (Object.keys(songPatch).length > 0 || Object.keys(masterPatch).length > 0) {
          patchedSongs.push({ id: item.songId, ...songPatch, ...masterPatch });
        }
      }

      const albumUpdates = payload.albumUpdates || [];
      if (albumUpdates.length > 0) {
        const albumUpdatesByAlbum = new Map<string, typeof albumUpdates>();
        for (const au of albumUpdates) {
          const arr = albumUpdatesByAlbum.get(au.albumId) || [];
          arr.push(au);
          albumUpdatesByAlbum.set(au.albumId, arr);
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
          const iterKeys = isSongsArray ? tracksList.map((_: any, i: number) => i) : Object.keys(tracksList);

          for (const au of targetUpdates) {
            for (const tKey of iterKeys) {
              const track = tracksList[tKey];
              if (!track || typeof track !== 'object') continue;
              const trackId = String(track.id || `${albumId}-track-${tKey}`);
              if (trackId !== au.trackId) continue;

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
            await update(ref(rtdb, `exclusive_albums/${albKey}`), { songs: tracksList });
          }
        }
      }
    }

    return {
      success: true,
      updatedCount: patchedSongs.length + patchedAlbumTracks.length,
      updatedSongCount: patchedSongs.length,
      updatedAlbumTrackCount: patchedAlbumTracks.length,
      patchedSongs,
      patchedAlbumTracks,
    };
  };

  const runCheck = async () => {
    setIsChecking(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        setErrorMsg('Vui lòng đăng nhập lại tài khoản Admin trước khi kiểm tra.');
        return;
      }

      let data: LinkCheckResponse | null = null;
      let shouldUseBrowserFallback = false;

      try {
        const res = await fetch('/api/admin/audio-links/check', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
        });
        const parsed = await readJsonSafe(res);
        if (parsed.ok && parsed.data?.success) {
          data = parsed.data;
        } else if (parsed.isNonJsonBackendMissing || res.status >= 500) {
          shouldUseBrowserFallback = true;
        } else {
          throw new Error(parsed.errorText || `HTTP ${res.status}`);
        }
      } catch (fetchErr: any) {
        if (!fetchErr?.message || fetchErr instanceof TypeError) {
          shouldUseBrowserFallback = true;
        } else {
          throw fetchErr;
        }
      }

      if (shouldUseBrowserFallback || !data) {
        data = await runBrowserFallbackCheck();
      }

      setReport(data);

      const hostEntries = Object.keys(data?.summary?.hostErrors || {});
      if (hostEntries.length > 0 && hostEntries[0].includes('drm0qanb5')) {
        setFindText('https://res.cloudinary.com/drm0qanb5/');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Không thể kiểm tra link nhạc.');
    } finally {
      setIsChecking(false);
    }
  };

  useEffect(() => {
    if (isOpen && !report && !isChecking) {
      void runCheck();
    }
  }, [isOpen]);

  const syncPatchedResultsLocally = async (
    patchedSongs: Array<{
      id: string;
      demoUrl?: string;
      mp3_128Url?: string;
      mp3Url?: string;
    }> = [],
    patchedAlbumTracks: Array<{
      albumId: string;
      trackId: string;
      demoUrl?: string;
      mp3_128Url?: string;
      mp3Url?: string;
    }> = []
  ) => {
    for (const patch of patchedSongs) {
      const existing = songs.find((s) => s.id === patch.id);
      if (existing) {
        await editSong({
          ...existing,
          ...(patch.demoUrl !== undefined ? { demoUrl: patch.demoUrl } : {}),
          ...(patch.mp3_128Url !== undefined ? { mp3_128Url: patch.mp3_128Url } : {}),
          ...(patch.mp3Url !== undefined ? { mp3Url: patch.mp3Url } : {}),
        });
      }
    }
    for (const ap of patchedAlbumTracks) {
      await updateSongInAlbum(ap.albumId, ap.trackId, {
        ...(ap.demoUrl !== undefined ? { demoUrl: ap.demoUrl } : {}),
        ...(ap.mp3_128Url !== undefined ? { mp3_128Url: ap.mp3_128Url } : {}),
        ...(ap.mp3Url !== undefined ? { mp3Url: ap.mp3Url } : {}),
      });
    }
  };

  const submitBulkReplacePayload = async (payload: {
    mode: 'replace' | 'updates';
    findText?: string;
    replaceText?: string;
    fields?: string[];
    includeSongs?: boolean;
    includeAlbums?: boolean;
    updates?: Array<{
      songId: string;
      demoUrl?: string;
      mp3_128Url?: string;
      mp3Url?: string;
    }>;
    albumUpdates?: Array<{
      albumId: string;
      trackId: string;
      demoUrl?: string;
      mp3_128Url?: string;
      mp3Url?: string;
    }>;
  }) => {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) throw new Error('Thiếu phiên đăng nhập Admin.');

    let shouldUseFallback = Boolean(report?.fallbackMode);
    if (!shouldUseFallback) {
      try {
        const res = await fetch('/api/admin/audio-links/bulk-replace', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify(payload),
        });
        const parsed = await readJsonSafe(res);
        if (parsed.ok && parsed.data?.success) {
          return parsed.data;
        }
        if (parsed.isNonJsonBackendMissing || res.status >= 500) {
          shouldUseFallback = true;
        } else {
          throw new Error(parsed.errorText || `HTTP ${res.status}`);
        }
      } catch (err: any) {
        if (!err?.message || err instanceof TypeError) {
          shouldUseFallback = true;
        } else {
          throw err;
        }
      }
    }

    return await runBrowserFallbackBulkReplace(payload);
  };

  const handleBulkReplace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!findText.trim()) {
      setErrorMsg('Vui lòng nhập đoạn link cũ cần tìm.');
      return;
    }
    const selectedFields = Object.entries(replaceFields)
      .filter(([, checked]) => checked)
      .map(([k]) => k);
    if (selectedFields.length === 0) {
      setErrorMsg('Vui lòng chọn ít nhất 1 loại link (Demo, 128 hoặc 320) để thay thế.');
      return;
    }
    if (!replaceIncludeSongs && !replaceIncludeAlbums) {
      setErrorMsg('Vui lòng chọn ít nhất Kho Bài Hát hoặc Album Nhạc Hay.');
      return;
    }

    setIsApplying(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const data = await submitBulkReplacePayload({
        mode: 'replace',
        findText: findText.trim(),
        replaceText: replaceText.trim(),
        fields: selectedFields,
        includeSongs: replaceIncludeSongs,
        includeAlbums: replaceIncludeAlbums,
      });
      await syncPatchedResultsLocally(data.patchedSongs || [], data.patchedAlbumTracks || []);
      const songCount = data.updatedSongCount ?? (data.patchedSongs?.length || 0);
      const albCount = data.updatedAlbumTrackCount ?? (data.patchedAlbumTracks?.length || 0);
      setSuccessMsg(
        `Đã cập nhật thành công ${songCount} bài hát & ${albCount} track Album Nhạc Hay trên Firebase!`
      );
      await runCheck();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi thay thế hàng loạt link nhạc.');
    } finally {
      setIsApplying(false);
    }
  };

  const handleApplyGithubBackups = async (
    targetSongs?: SongLinkReport[],
    targetAlbumTracks?: AlbumTrackLinkReport[]
  ) => {
    if (!report) return;
    if (!ghApplyToDemo && !ghApplyTo128 && !ghApplyToMp3) {
      setErrorMsg('Vui lòng chọn ghi vào Link Demo, Link 128kbps hoặc Link 320kbps.');
      return;
    }

    const songCandidates = (targetSongs ?? (categoryTab === 'albums' ? [] : report.songs)).filter(
      (s) => s.githubBackup && (s.hasAnyBroken || s.isEmpty)
    );
    const albumCandidates = (
      targetAlbumTracks ??
      (ghIncludeAlbums || categoryTab === 'albums' ? report.albumTracks || [] : [])
    ).filter((t) => t.githubBackup && (t.hasAnyBroken || t.isEmpty));

    if (songCandidates.length === 0 && albumCandidates.length === 0) {
      setErrorMsg('Không có bài hát hoặc track album lỗi nào khớp tên file trên GitHub.');
      return;
    }

    setIsApplying(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updates = songCandidates.map((s) => ({
        songId: s.id,
        ...(ghApplyToDemo ? { demoUrl: s.githubBackup!.url } : {}),
        ...(ghApplyTo128 ? { mp3_128Url: s.githubBackup!.url } : {}),
        ...(ghApplyToMp3 ? { mp3Url: s.githubBackup!.url } : {}),
      }));
      const albumUpdates = albumCandidates.map((t) => ({
        albumId: t.albumId,
        trackId: t.id,
        ...(ghApplyToDemo ? { demoUrl: t.githubBackup!.url } : {}),
        ...(ghApplyTo128 ? { mp3_128Url: t.githubBackup!.url } : {}),
        ...(ghApplyToMp3 ? { mp3Url: t.githubBackup!.url } : {}),
      }));

      const data = await submitBulkReplacePayload({
        mode: 'updates',
        updates,
        albumUpdates,
      });
      await syncPatchedResultsLocally(data.patchedSongs || [], data.patchedAlbumTracks || []);
      setSuccessMsg(
        `Đã khôi phục link MP3 từ GitHub cho ${data.updatedCount || 0} mục trùng tên!`
      );
      await runCheck();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi áp dụng link GitHub.');
    } finally {
      setIsApplying(false);
    }
  };

  const openQuickEdit = (key: string, fields: AudioFieldsSet) => {
    if (quickEditKey === key) {
      setQuickEditKey(null);
      return;
    }
    setQuickEditKey(key);
    setQuickDemo(fields.demoUrl || '');
    setQuick128(fields.mp3_128Url || '');
    setQuick320(fields.mp3Url || '');
  };

  const handleSaveQuickEdit = async (
    target:
      | { kind: 'song'; id: string }
      | { kind: 'album'; albumId: string; trackId: string }
  ) => {
    setIsApplying(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const payload =
        target.kind === 'song'
          ? {
              mode: 'updates' as const,
              updates: [
                {
                  songId: target.id,
                  demoUrl: quickDemo.trim(),
                  mp3_128Url: quick128.trim(),
                  mp3Url: quick320.trim(),
                },
              ],
            }
          : {
              mode: 'updates' as const,
              albumUpdates: [
                {
                  albumId: target.albumId,
                  trackId: target.trackId,
                  demoUrl: quickDemo.trim(),
                  mp3_128Url: quick128.trim(),
                  mp3Url: quick320.trim(),
                },
              ],
            };

      const data = await submitBulkReplacePayload(payload);
      await syncPatchedResultsLocally(data.patchedSongs || [], data.patchedAlbumTracks || []);
      setQuickEditKey(null);
      setSuccessMsg('Đã lưu link nhạc mới và đang quét kiểm tra lại...');
      await runCheck();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi lưu link nhạc.');
    } finally {
      setIsApplying(false);
    }
  };

  // Compute tier stats (uses backend linkStats or computes cleanly client-side)
  const tierSummary = useMemo(() => {
    if (!report) return null;
    if (report.summary.linkStats) return report.summary.linkStats;
    const songsStats = computeTierStats(report.songs || []);
    const albumTracks = report.albumTracks || [];
    const albumsStats = computeTierStats(albumTracks);
    return {
      songs: songsStats,
      albums: {
        totalAlbums: report.summary.totalAlbums || 0,
        totalTracks: report.summary.totalAlbumTracks || albumTracks.length,
        healthyTracks:
          report.summary.healthyAlbumTracks ??
          albumTracks.filter((t) => t.hasAnyWorking && !t.hasAnyBroken).length,
        brokenTracks: albumTracks.filter((t) => t.hasAnyBroken).length,
        emptyTracks:
          report.summary.emptyAlbumTracks ?? albumTracks.filter((t) => t.isEmpty).length,
        ...albumsStats,
      },
    };
  }, [report]);

  const albumOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of report?.albumTracks || []) {
      if (!map.has(t.albumId)) map.set(t.albumId, t.albumTitle);
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  }, [report]);

  const activeTierField: keyof AudioFieldsSet | null =
    categoryTab === 'demo'
      ? 'demoUrl'
      : categoryTab === '128'
      ? 'mp3_128Url'
      : categoryTab === '320'
      ? 'mp3Url'
      : null;

  const filteredSongs = useMemo(() => {
    if (!report || categoryTab === 'albums') return [];
    const q = searchQuery.trim().toLowerCase();

    return report.songs.filter((s) => {
      if (activeTierField) {
        const url = s.fields[activeTierField];
        const probe = s.probes[activeTierField];
        if (filterMode === 'broken' && (!url || probe?.ok)) return false;
        if (filterMode === 'empty' && Boolean(url)) return false;
        if (filterMode === 'healthy' && !probe?.ok) return false;
        if (filterMode === 'github' && !s.githubBackup) return false;
      } else {
        if (filterMode === 'broken' && !s.hasAnyBroken && !s.isEmpty) return false;
        if (filterMode === 'empty' && !s.isEmpty) return false;
        if (filterMode === 'healthy' && (!s.hasAnyWorking || s.hasAnyBroken)) return false;
        if (filterMode === 'github' && !s.githubBackup) return false;
      }

      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.artists.toLowerCase().includes(q) ||
        s.fields.demoUrl.toLowerCase().includes(q) ||
        s.fields.mp3_128Url.toLowerCase().includes(q) ||
        s.fields.mp3Url.toLowerCase().includes(q)
      );
    });
  }, [report, categoryTab, activeTierField, filterMode, searchQuery]);

  const filteredAlbumTracks = useMemo(() => {
    if (!report || categoryTab !== 'albums') return [];
    const q = searchQuery.trim().toLowerCase();
    return (report.albumTracks || []).filter((t) => {
      if (selectedAlbumFilter !== 'all' && t.albumId !== selectedAlbumFilter) return false;
      if (filterMode === 'broken' && !t.hasAnyBroken && !t.isEmpty) return false;
      if (filterMode === 'empty' && !t.isEmpty) return false;
      if (filterMode === 'healthy' && (!t.hasAnyWorking || t.hasAnyBroken)) return false;
      if (filterMode === 'github' && !t.githubBackup) return false;

      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.artists.toLowerCase().includes(q) ||
        t.albumTitle.toLowerCase().includes(q) ||
        t.fields.demoUrl.toLowerCase().includes(q) ||
        t.fields.mp3_128Url.toLowerCase().includes(q) ||
        t.fields.mp3Url.toLowerCase().includes(q)
      );
    });
  }, [report, categoryTab, selectedAlbumFilter, filterMode, searchQuery]);

  const subFilterCounts = useMemo(() => {
    if (!report) return { broken: 0, empty: 0, github: 0, healthy: 0, all: 0 };
    if (categoryTab === 'albums') {
      const pool = (report.albumTracks || []).filter(
        (t) => selectedAlbumFilter === 'all' || t.albumId === selectedAlbumFilter
      );
      return {
        broken: pool.filter((t) => t.hasAnyBroken || t.isEmpty).length,
        empty: pool.filter((t) => t.isEmpty).length,
        github: pool.filter((t) => Boolean(t.githubBackup)).length,
        healthy: pool.filter((t) => t.hasAnyWorking && !t.hasAnyBroken).length,
        all: pool.length,
      };
    }
    if (activeTierField) {
      return {
        broken: report.songs.filter((s) => Boolean(s.fields[activeTierField]) && !s.probes[activeTierField]?.ok).length,
        empty: report.songs.filter((s) => !s.fields[activeTierField]).length,
        github: report.songs.filter((s) => Boolean(s.githubBackup)).length,
        healthy: report.songs.filter((s) => Boolean(s.probes[activeTierField]?.ok)).length,
        all: report.songs.length,
      };
    }
    return {
      broken: report.summary.brokenSongs + report.summary.emptySongs,
      empty: report.summary.emptySongs,
      github: report.summary.githubMatchedCount,
      healthy: report.summary.healthySongs,
      all: report.summary.totalSongs,
    };
  }, [report, categoryTab, activeTierField, selectedAlbumFilter]);

  if (!isOpen) return null;

  const renderProbeBadge = (
    label: string,
    url: string,
    probe: ProbeResult | null,
    highlight = false
  ) => {
    if (!url) {
      return (
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] ${
            highlight
              ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30 font-bold'
              : 'bg-white/5 text-white/35'
          }`}
        >
          {label}: Trống
        </span>
      );
    }
    if (probe?.ok) {
      return (
        <span
          title={url}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border text-[10px] font-bold ${
            highlight ? 'border-emerald-400 ring-1 ring-emerald-400/40' : 'border-emerald-500/30'
          }`}
        >
          <CheckCircle2 className="w-3 h-3" />
          {label}: OK ({probe.status})
        </span>
      );
    }
    return (
      <span
        title={`${url}\nLỗi: ${probe?.reason || 'Unknown'}`}
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-500/20 text-red-300 border text-[10px] font-bold ${
          highlight ? 'border-red-400 ring-1 ring-red-400/40' : 'border-red-500/35'
        }`}
      >
        <XCircle className="w-3 h-3 shrink-0" />
        <span className="truncate max-w-[190px]">
          {label}: {probe?.reason || 'Lỗi'}
        </span>
      </span>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-md">
      <div className="w-full max-w-5xl max-h-[92vh] rounded-2xl bg-[#170f23] border border-white/15 shadow-2xl flex flex-col overflow-hidden text-white">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-white/10 flex items-center justify-between gap-3 bg-white/[0.03]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/35 flex items-center justify-center text-amber-300 shrink-0">
              <Wrench className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-white truncate">
                Kiểm Tra &amp; Sửa Link Nhạc Toàn Hệ Thống
              </h2>
              <p className="text-[11px] text-white/55 truncate">
                Phân chia chi tiết Link Demo, 128kbps, 320kbps và Album Nhạc Hay • Sửa nhanh &amp; đổi domain hàng loạt
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={runCheck}
              disabled={isChecking || isApplying}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#9b4de0] hover:bg-[#8539c9] text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
              <span>{isChecking ? 'Đang quét...' : 'Quét Lại Link'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/15 text-white/70 hover:text-white cursor-pointer"
              aria-label="Đóng"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-500/20 border border-red-500/40 text-red-200 text-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                <span>{errorMsg}</span>
              </div>
              <button type="button" onClick={() => setErrorMsg(null)} className="text-white/60 hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 text-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="font-bold">{successMsg}</span>
              </div>
              <button type="button" onClick={() => setSuccessMsg(null)} className="text-white/60 hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {isChecking && !report ? (
            <div className="py-14 text-center space-y-3">
              <RefreshCw className="w-8 h-8 text-[#c273ed] animate-spin mx-auto" />
              <p className="text-xs text-white/75 font-semibold">
                Đang kiểm tra trực tiếp Link Demo, 128kbps, 320kbps &amp; Album Nhạc Hay...
              </p>
            </div>
          ) : report && tierSummary ? (
            <>
              {/* 4 Categorized Summary Cards (Demo, 128, 320, Album Nhạc Hay) */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setCategoryTab('demo');
                    setFilterMode(tierSummary.songs.demo.broken > 0 ? 'broken' : 'all');
                  }}
                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    categoryTab === 'demo'
                      ? 'bg-sky-500/20 border-sky-400/60 ring-1 ring-sky-400/30'
                      : 'bg-sky-500/10 border-sky-500/25 hover:border-sky-400/45'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-[10px] text-sky-300 uppercase font-extrabold">Link Demo</p>
                    <span className="text-[10px] font-mono text-white/55">
                      {tierSummary.songs.demo.ok}/{tierSummary.songs.demo.total} OK
                    </span>
                  </div>
                  <p className="text-lg font-extrabold text-white mt-0.5 tabular-nums">
                    {tierSummary.songs.demo.ok} <span className="text-xs font-semibold text-white/55">hoạt động</span>
                  </p>
                  <div className="mt-1 flex items-center gap-2 text-[10px]">
                    <span className="text-red-300 font-bold">{tierSummary.songs.demo.broken} lỗi</span>
                    <span className="text-white/45">•</span>
                    <span className="text-amber-300/90 font-semibold">{tierSummary.songs.demo.empty} trống</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCategoryTab('128');
                    setFilterMode(tierSummary.songs.mp3_128.broken > 0 ? 'broken' : 'all');
                  }}
                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    categoryTab === '128'
                      ? 'bg-emerald-500/20 border-emerald-400/60 ring-1 ring-emerald-400/30'
                      : 'bg-emerald-500/10 border-emerald-500/25 hover:border-emerald-400/45'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-[10px] text-emerald-300 uppercase font-extrabold">Link 128kbps</p>
                    <span className="text-[10px] font-mono text-white/55">
                      {tierSummary.songs.mp3_128.ok}/{tierSummary.songs.mp3_128.total} OK
                    </span>
                  </div>
                  <p className="text-lg font-extrabold text-white mt-0.5 tabular-nums">
                    {tierSummary.songs.mp3_128.ok} <span className="text-xs font-semibold text-white/55">hoạt động</span>
                  </p>
                  <div className="mt-1 flex items-center gap-2 text-[10px]">
                    <span className="text-red-300 font-bold">{tierSummary.songs.mp3_128.broken} lỗi</span>
                    <span className="text-white/45">•</span>
                    <span className="text-amber-300/90 font-semibold">{tierSummary.songs.mp3_128.empty} trống</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCategoryTab('320');
                    setFilterMode(tierSummary.songs.mp3_320.broken > 0 ? 'broken' : 'all');
                  }}
                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    categoryTab === '320'
                      ? 'bg-amber-500/20 border-amber-400/60 ring-1 ring-amber-400/30'
                      : 'bg-amber-500/10 border-amber-500/25 hover:border-amber-400/45'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-[10px] text-amber-300 uppercase font-extrabold">Link 320kbps</p>
                    <span className="text-[10px] font-mono text-white/55">
                      {tierSummary.songs.mp3_320.ok}/{tierSummary.songs.mp3_320.total} OK
                    </span>
                  </div>
                  <p className="text-lg font-extrabold text-white mt-0.5 tabular-nums">
                    {tierSummary.songs.mp3_320.ok} <span className="text-xs font-semibold text-white/55">hoạt động</span>
                  </p>
                  <div className="mt-1 flex items-center gap-2 text-[10px]">
                    <span className="text-red-300 font-bold">{tierSummary.songs.mp3_320.broken} lỗi</span>
                    <span className="text-white/45">•</span>
                    <span className="text-amber-300/90 font-semibold">{tierSummary.songs.mp3_320.empty} trống</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCategoryTab('albums');
                    setFilterMode(
                      tierSummary.albums.brokenTracks + tierSummary.albums.emptyTracks > 0 ? 'broken' : 'all'
                    );
                  }}
                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    categoryTab === 'albums'
                      ? 'bg-purple-500/25 border-purple-400/70 ring-1 ring-purple-400/35'
                      : 'bg-purple-500/10 border-purple-500/25 hover:border-purple-400/45'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-[10px] text-purple-300 uppercase font-extrabold">Album Nhạc Hay</p>
                    <span className="text-[10px] font-mono text-white/55">
                      {tierSummary.albums.totalAlbums} album
                    </span>
                  </div>
                  <p className="text-lg font-extrabold text-white mt-0.5 tabular-nums">
                    {tierSummary.albums.healthyTracks}/{tierSummary.albums.totalTracks}{' '}
                    <span className="text-xs font-semibold text-white/55">track OK</span>
                  </p>
                  <div className="mt-1 flex items-center gap-1.5 text-[10px] text-white/65 truncate">
                    <span className="text-red-300 font-bold">
                      {tierSummary.albums.brokenTracks + tierSummary.albums.emptyTracks} lỗi/trống
                    </span>
                    <span>•</span>
                    <span>320: {tierSummary.albums.mp3_320.ok} OK</span>
                  </div>
                </button>
              </div>

              {/* Host Error Diagnosis */}
              {Object.keys(report.summary.hostErrors).length > 0 && (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1.5">
                  <p className="text-xs font-extrabold text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Nguyên nhân link chết được phát hiện:</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(report.summary.hostErrors).map(([reason, count]) => (
                      <span
                        key={reason}
                        className="px-2.5 py-1 rounded-lg bg-black/40 border border-amber-500/30 text-[11px] font-mono text-amber-200"
                      >
                        {count} link → {reason}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Quick Tools Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {/* Tool 1: Bulk Find & Replace Domain */}
                <form
                  onSubmit={handleBulkReplace}
                  className="p-3.5 rounded-xl bg-white/5 border border-white/10 space-y-2.5"
                >
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-white">
                    <Replace className="w-4 h-4 text-[#c273ed]" />
                    <span>Đổi Domain / Tiền Tố Link Hàng Loạt</span>
                  </div>
                  <div className="space-y-2 text-xs">
                    <div>
                      <label className="block text-[10px] text-white/55 mb-1">Chuỗi link cũ cần tìm</label>
                      <input
                        type="text"
                        value={findText}
                        onChange={(e) => setFindText(e.target.value)}
                        placeholder="https://res.cloudinary.com/drm0qanb5/"
                        className="w-full bg-black/40 border border-white/15 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-white focus:outline-none focus:border-[#9b4de0]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-white/55 mb-1">Thay thế bằng đường dẫn mới</label>
                      <input
                        type="text"
                        value={replaceText}
                        onChange={(e) => setReplaceText(e.target.value)}
                        placeholder="https://res.cloudinary.com/karaokenbpro-ga/"
                        className="w-full bg-black/40 border border-white/15 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-white focus:outline-none focus:border-[#9b4de0]"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-white/80">
                      {[
                        { key: 'demoUrl', label: 'Demo' },
                        { key: 'mp3_128Url', label: '128kbps' },
                        { key: 'mp3Url', label: '320kbps' },
                      ].map((f) => (
                        <label key={f.key} className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(replaceFields[f.key])}
                            onChange={(e) =>
                              setReplaceFields((prev) => ({ ...prev, [f.key]: e.target.checked }))
                            }
                            className="accent-[#9b4de0]"
                          />
                          <span>{f.label}</span>
                        </label>
                      ))}
                      <span className="text-white/25">|</span>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={replaceIncludeSongs}
                          onChange={(e) => setReplaceIncludeSongs(e.target.checked)}
                          className="accent-[#9b4de0]"
                        />
                        <span>Kho bài hát</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={replaceIncludeAlbums}
                          onChange={(e) => setReplaceIncludeAlbums(e.target.checked)}
                          className="accent-[#9b4de0]"
                        />
                        <span>Album Nhạc Hay</span>
                      </label>
                    </div>
                    <button
                      type="submit"
                      disabled={isApplying}
                      className="w-full py-2 rounded-lg bg-[#9b4de0] hover:bg-[#8539c9] text-white font-bold text-xs transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      {isApplying ? 'Đang cập nhật...' : 'Tìm & Thay Thế Link Đã Chọn'}
                    </button>
                  </div>
                </form>

                {/* Tool 2: Restore matched songs & album tracks from GitHub Backup */}
                <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 space-y-2.5 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold text-white">
                        <Github className="w-4 h-4 text-emerald-400" />
                        <span>Khôi Phục Link MP3 Từ GitHub Backup</span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                        Khớp {report.summary.githubMatchedCount} bài
                        {(report.summary.githubAlbumMatchedCount || 0) > 0
                          ? ` + ${report.summary.githubAlbumMatchedCount} track`
                          : ''}
                      </span>
                    </div>
                    <p className="text-[11px] text-white/65 leading-relaxed">
                      Tìm thấy <strong>{report.summary.githubFilesCount}</strong> file MP3 tại kho{' '}
                      <code className="text-emerald-300">nokiapro/xuankenofficial/musicofficial</code>. Có thể gán tự động cho bài hát &amp; Album Nhạc Hay trùng tên.
                    </p>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-white/80 pt-1">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ghApplyToDemo}
                          onChange={(e) => setGhApplyToDemo(e.target.checked)}
                          className="accent-emerald-500"
                        />
                        <span>Demo</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ghApplyTo128}
                          onChange={(e) => setGhApplyTo128(e.target.checked)}
                          className="accent-emerald-500"
                        />
                        <span>128kbps</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ghApplyToMp3}
                          onChange={(e) => setGhApplyToMp3(e.target.checked)}
                          className="accent-emerald-500"
                        />
                        <span>320kbps</span>
                      </label>
                      <span className="text-white/25">|</span>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ghIncludeAlbums}
                          onChange={(e) => setGhIncludeAlbums(e.target.checked)}
                          className="accent-emerald-500"
                        />
                        <span>Cả Album Nhạc Hay</span>
                      </label>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={
                      isApplying ||
                      (report.summary.githubMatchedCount === 0 &&
                        (report.summary.githubAlbumMatchedCount || 0) === 0)
                    }
                    onClick={() => handleApplyGithubBackups()}
                    className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition-colors disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Áp Dụng Link GitHub Cho Các Mục Lỗi Khớp Tên</span>
                  </button>
                </div>
              </div>

              {/* Primary Section Switcher Tabs: All Songs | Demo | 128 | 320 | Album Nhạc Hay */}
              <div className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-black/40 border border-white/10">
                {[
                  {
                    id: 'all' as CategoryTab,
                    label: `Kho Bài Hát (${report.summary.totalSongs})`,
                    icon: Music2,
                    activeClass: 'bg-[#9b4de0] text-white',
                  },
                  {
                    id: 'demo' as CategoryTab,
                    label: `Link Demo (${tierSummary.songs.demo.broken} lỗi / ${tierSummary.songs.demo.ok} OK)`,
                    icon: Link2,
                    activeClass: 'bg-sky-600 text-white',
                  },
                  {
                    id: '128' as CategoryTab,
                    label: `Link 128 (${tierSummary.songs.mp3_128.broken} lỗi / ${tierSummary.songs.mp3_128.ok} OK)`,
                    icon: Link2,
                    activeClass: 'bg-emerald-600 text-white',
                  },
                  {
                    id: '320' as CategoryTab,
                    label: `Link 320 (${tierSummary.songs.mp3_320.broken} lỗi / ${tierSummary.songs.mp3_320.ok} OK)`,
                    icon: Link2,
                    activeClass: 'bg-amber-600 text-white',
                  },
                  {
                    id: 'albums' as CategoryTab,
                    label: `Album Nhạc Hay (${tierSummary.albums.totalTracks} track)`,
                    icon: Disc3,
                    activeClass: 'bg-purple-600 text-white',
                  },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = categoryTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setCategoryTab(tab.id);
                        setQuickEditKey(null);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-extrabold transition-colors cursor-pointer ${
                        active ? tab.activeClass : 'text-white/65 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Search + Sub-filter Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex flex-1 items-center gap-2">
                  <div className="relative flex-1 sm:max-w-xs">
                    <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={
                        categoryTab === 'albums'
                          ? 'Tìm tên album, bài hát hoặc link...'
                          : 'Tìm tên bài hát, ca sĩ hoặc link...'
                      }
                      className="w-full bg-white/5 border border-white/10 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-white/40 focus:outline-none focus:border-[#9b4de0]"
                    />
                  </div>
                  {categoryTab === 'albums' && albumOptions.length > 0 && (
                    <select
                      value={selectedAlbumFilter}
                      onChange={(e) => setSelectedAlbumFilter(e.target.value)}
                      className="bg-white/5 border border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#9b4de0] max-w-[180px]"
                    >
                      <option value="all" className="bg-[#170f23]">
                        Tất cả Album ({albumOptions.length})
                      </option>
                      {albumOptions.map((a) => (
                        <option key={a.id} value={a.id} className="bg-[#170f23]">
                          {a.title}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="flex items-center gap-1 bg-black/30 p-1 rounded-xl border border-white/10 text-[11px] overflow-x-auto no-scrollbar">
                  {[
                    { id: 'broken', label: `Link lỗi (${subFilterCounts.broken})` },
                    { id: 'empty', label: `Trống (${subFilterCounts.empty})` },
                    { id: 'github', label: `GitHub (${subFilterCounts.github})` },
                    { id: 'healthy', label: `OK (${subFilterCounts.healthy})` },
                    { id: 'all', label: `Tất cả (${subFilterCounts.all})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilterMode(tab.id as FilterMode)}
                      className={`px-2.5 py-1 rounded-lg font-bold whitespace-nowrap cursor-pointer ${
                        filterMode === tab.id
                          ? 'bg-[#9b4de0] text-white'
                          : 'text-white/60 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Results List: Either Album Nhạc Hay tracks OR Catalog Songs */}
              {categoryTab === 'albums' ? (
                <div className="space-y-2">
                  {filteredAlbumTracks.length === 0 ? (
                    <div className="p-8 text-center rounded-xl bg-white/5 border border-white/10 text-xs text-white/50">
                      Không có track Album Nhạc Hay nào thuộc bộ lọc hiện tại.
                    </div>
                  ) : (
                    filteredAlbumTracks.map((item) => {
                      const rowKey = `album-${item.albumId}-${item.id}`;
                      const isEditingQuick = quickEditKey === rowKey;
                      return (
                        <div
                          key={rowKey}
                          className="p-3 rounded-xl bg-white/[0.04] border border-white/10 space-y-2.5"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-500/20 border border-purple-500/35 text-[10px] font-bold text-purple-200 max-w-[200px] truncate">
                                  <Disc3 className="w-3 h-3 shrink-0" />
                                  <span className="truncate">{item.albumTitle}</span>
                                </span>
                                <span className="font-mono text-[11px] text-white/40 font-bold">
                                  #{item.stt}
                                </span>
                                <p className="text-xs font-bold text-white truncate">{item.title}</p>
                                <span className="text-[11px] text-white/55 truncate">• {item.artists}</span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {renderProbeBadge('Demo', item.fields.demoUrl, item.probes.demoUrl)}
                                {renderProbeBadge('128', item.fields.mp3_128Url, item.probes.mp3_128Url)}
                                {renderProbeBadge('320', item.fields.mp3Url, item.probes.mp3Url)}
                              </div>
                              {item.githubBackup && (
                                <p className="text-[10px] text-emerald-300 flex items-center gap-1 truncate">
                                  <Link2 className="w-3 h-3 shrink-0" />
                                  <span className="truncate">
                                    GitHub khớp: {item.githubBackup.fileName}
                                  </span>
                                  <a
                                    href={item.githubBackup.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center hover:underline text-emerald-200 shrink-0"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {item.githubBackup && (item.hasAnyBroken || item.isEmpty) && (
                                <button
                                  type="button"
                                  disabled={isApplying}
                                  onClick={() => handleApplyGithubBackups([], [item])}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                >
                                  Dùng GitHub
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openQuickEdit(rowKey, item.fields)}
                                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-[#9b4de0] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>{isEditingQuick ? 'Đóng' : 'Sửa link'}</span>
                              </button>
                            </div>
                          </div>

                          {isEditingQuick && (
                            <div className="pt-2.5 border-t border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                              <div>
                                <label className="block text-[10px] text-sky-300 font-bold mb-1">Link Demo</label>
                                <input
                                  type="text"
                                  value={quickDemo}
                                  onChange={(e) => setQuickDemo(e.target.value)}
                                  placeholder="https://..."
                                  className="w-full bg-black/50 border border-white/15 rounded-lg px-2 py-1.5 font-mono text-[11px] text-white focus:outline-none focus:border-sky-400"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-emerald-300 font-bold mb-1">Link 128kbps</label>
                                <input
                                  type="text"
                                  value={quick128}
                                  onChange={(e) => setQuick128(e.target.value)}
                                  placeholder="https://..."
                                  className="w-full bg-black/50 border border-white/15 rounded-lg px-2 py-1.5 font-mono text-[11px] text-white focus:outline-none focus:border-emerald-400"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-amber-300 font-bold mb-1">Link 320kbps</label>
                                <input
                                  type="text"
                                  value={quick320}
                                  onChange={(e) => setQuick320(e.target.value)}
                                  placeholder="https://..."
                                  className="w-full bg-black/50 border border-white/15 rounded-lg px-2 py-1.5 font-mono text-[11px] text-white focus:outline-none focus:border-amber-400"
                                />
                              </div>
                              <div className="sm:col-span-3 flex justify-end gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => setQuickEditKey(null)}
                                  className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white/80 font-bold cursor-pointer"
                                >
                                  Hủy
                                </button>
                                <button
                                  type="button"
                                  disabled={isApplying}
                                  onClick={() =>
                                    handleSaveQuickEdit({
                                      kind: 'album',
                                      albumId: item.albumId,
                                      trackId: item.id,
                                    })
                                  }
                                  className="px-3 py-1 rounded-lg bg-[#9b4de0] hover:bg-[#8539c9] text-white font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <Save className="w-3 h-3" />
                                  <span>Lưu Track Album</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredSongs.length === 0 ? (
                    <div className="p-8 text-center rounded-xl bg-white/5 border border-white/10 text-xs text-white/50">
                      Không có bài hát nào thuộc bộ lọc hiện tại.
                    </div>
                  ) : (
                    filteredSongs.map((item) => {
                      const matchedSong = songs.find((s) => s.id === item.id);
                      const rowKey = `song-${item.id}`;
                      const isEditingQuick = quickEditKey === rowKey;
                      const focusedUrl = activeTierField ? item.fields[activeTierField] : '';
                      return (
                        <div
                          key={item.id}
                          className="p-3 rounded-xl bg-white/[0.04] border border-white/10 space-y-2.5"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-[11px] text-white/40 font-bold">
                                  #{item.stt}
                                </span>
                                <p className="text-xs font-bold text-white truncate">{item.title}</p>
                                <span className="text-[11px] text-white/55 truncate">• {item.artists}</span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {renderProbeBadge('Demo', item.fields.demoUrl, item.probes.demoUrl, categoryTab === 'demo')}
                                {renderProbeBadge('128', item.fields.mp3_128Url, item.probes.mp3_128Url, categoryTab === '128')}
                                {renderProbeBadge('320', item.fields.mp3Url, item.probes.mp3Url, categoryTab === '320')}
                              </div>
                              {activeTierField && (
                                <p className="text-[10px] font-mono text-white/50 truncate">
                                  {categoryTab === 'demo' ? 'Link Demo: ' : categoryTab === '128' ? 'Link 128: ' : 'Link 320: '}
                                  <span className="text-white/75">{focusedUrl || '(Chưa gắn link)'}</span>
                                </p>
                              )}
                              {item.githubBackup && (
                                <p className="text-[10px] text-emerald-300 flex items-center gap-1 truncate">
                                  <Link2 className="w-3 h-3 shrink-0" />
                                  <span className="truncate">
                                    GitHub khớp: {item.githubBackup.fileName}
                                  </span>
                                  <a
                                    href={item.githubBackup.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center hover:underline text-emerald-200 shrink-0"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {item.githubBackup && (item.hasAnyBroken || item.isEmpty) && (
                                <button
                                  type="button"
                                  disabled={isApplying}
                                  onClick={() => handleApplyGithubBackups([item], [])}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                >
                                  Dùng GitHub
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openQuickEdit(rowKey, item.fields)}
                                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <Check className="w-3 h-3 text-[#c273ed]" />
                                <span>{isEditingQuick ? 'Đóng' : 'Sửa nhanh'}</span>
                              </button>
                              {matchedSong && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    onEditSong(matchedSong);
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-[#9b4de0] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span>Sửa bài</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {isEditingQuick && (
                            <div className="pt-2.5 border-t border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                              <div>
                                <label className="block text-[10px] text-sky-300 font-bold mb-1">Link Demo</label>
                                <input
                                  type="text"
                                  value={quickDemo}
                                  onChange={(e) => setQuickDemo(e.target.value)}
                                  placeholder="https://..."
                                  className="w-full bg-black/50 border border-white/15 rounded-lg px-2 py-1.5 font-mono text-[11px] text-white focus:outline-none focus:border-sky-400"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-emerald-300 font-bold mb-1">Link 128kbps</label>
                                <input
                                  type="text"
                                  value={quick128}
                                  onChange={(e) => setQuick128(e.target.value)}
                                  placeholder="https://..."
                                  className="w-full bg-black/50 border border-white/15 rounded-lg px-2 py-1.5 font-mono text-[11px] text-white focus:outline-none focus:border-emerald-400"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-amber-300 font-bold mb-1">Link 320kbps</label>
                                <input
                                  type="text"
                                  value={quick320}
                                  onChange={(e) => setQuick320(e.target.value)}
                                  placeholder="https://..."
                                  className="w-full bg-black/50 border border-white/15 rounded-lg px-2 py-1.5 font-mono text-[11px] text-white focus:outline-none focus:border-amber-400"
                                />
                              </div>
                              <div className="sm:col-span-3 flex justify-end gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => setQuickEditKey(null)}
                                  className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white/80 font-bold cursor-pointer"
                                >
                                  Hủy
                                </button>
                                <button
                                  type="button"
                                  disabled={isApplying}
                                  onClick={() => handleSaveQuickEdit({ kind: 'song', id: item.id })}
                                  className="px-3 py-1 rounded-lg bg-[#9b4de0] hover:bg-[#8539c9] text-white font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <Save className="w-3 h-3" />
                                  <span>Lưu Link Bài Hát</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
