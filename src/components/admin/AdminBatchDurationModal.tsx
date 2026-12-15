import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Disc3,
  Music2,
  Play,
  RefreshCw,
  Save,
  Search,
  Square,
  X,
  XCircle,
} from 'lucide-react';
import { useMusic } from '../../context/MusicContext';
import { MusicService } from '../../services/musicService';
import { useAnimatedPresence } from '../../hooks/useAnimatedPresence';
import { normalizeAudioUrl } from '../../utils/audioUrlUtils';

export type BatchDurationScope = 'all' | 'songs' | 'albums';
type ScanTargetMode = 'all' | 'default_or_missing';
type ResultFilter = 'all' | 'mismatch' | 'matched' | 'error';
type SourceTier = '320k' | '128k' | 'demo';

interface CandidateLink {
  tier: SourceTier;
  url: string;
}

interface DurationTargetItem {
  key: string;
  kind: 'song' | 'albumTrack';
  id: string;
  albumId?: string;
  albumTitle?: string;
  stt: number;
  title: string;
  artists: string;
  coverImage?: string;
  currentDuration: number;
  candidates: CandidateLink[];
}

interface DurationScanRow extends DurationTargetItem {
  status: 'pending' | 'scanning' | 'mismatch' | 'matched' | 'error';
  detectedDuration: number | null;
  sourceTier: SourceTier | null;
  measuredUrl?: string;
  errorReason?: string;
  isDemoShortWarning?: boolean;
}

interface AdminBatchDurationModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultScope?: BatchDurationScope;
}

function formatDurationMMSS(totalSeconds?: number | null): string {
  if (typeof totalSeconds !== 'number' || !isFinite(totalSeconds) || totalSeconds <= 0) {
    return '00:00';
  }
  const sec = Math.round(totalSeconds);
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function formatDiffLabel(current: number, detected: number): string {
  const diff = Math.round(detected) - Math.round(current);
  if (diff === 0) return '0s';
  const sign = diff > 0 ? '+' : '-';
  const abs = Math.abs(diff);
  if (abs < 60) return `${sign}${abs}s`;
  const m = Math.floor(abs / 60);
  const s = abs % 60;
  return s > 0 ? `${sign}${m}m${s}s` : `${sign}${m}m`;
}

function probeAudioDurationFromUrl(
  rawUrl: string,
  timeoutMs = 10000
): Promise<{ ok: boolean; duration: number | null; reason?: string }> {
  return new Promise((resolve) => {
    const normalized = normalizeAudioUrl(rawUrl);
    if (!normalized) {
      resolve({ ok: false, duration: null, reason: 'Link trống' });
      return;
    }
    if (typeof Audio === 'undefined') {
      resolve({ ok: false, duration: null, reason: 'Trình duyệt không hỗ trợ Audio' });
      return;
    }

    const probe = new Audio();
    let settled = false;

    const cleanup = (result: { ok: boolean; duration: number | null; reason?: string }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      probe.onloadedmetadata = null;
      probe.ondurationchange = null;
      probe.onerror = null;
      try {
        probe.removeAttribute('src');
        probe.load();
      } catch {
        // Ignore cleanup errors
      }
      resolve(result);
    };

    const tryResolveDuration = () => {
      if (probe.duration && isFinite(probe.duration) && probe.duration > 0) {
        cleanup({ ok: true, duration: Math.round(probe.duration) });
      }
    };

    const timer = window.setTimeout(() => {
      cleanup({ ok: false, duration: null, reason: 'Hết thời gian chờ (10s)' });
    }, timeoutMs);

    probe.preload = 'metadata';
    probe.onloadedmetadata = tryResolveDuration;
    probe.ondurationchange = tryResolveDuration;
    probe.onerror = () => {
      cleanup({ ok: false, duration: null, reason: 'Không tải được metadata âm thanh' });
    };
    probe.src = normalized;
  });
}

function buildCandidates(fields: {
  mp3Url?: string;
  wavUrl?: string;
  mp3_128Url?: string;
  demoUrl?: string;
}): CandidateLink[] {
  const ordered: CandidateLink[] = [];
  const seen = new Set<string>();

  const pushCandidate = (tier: SourceTier, raw?: string) => {
    const norm = normalizeAudioUrl(raw || '');
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    ordered.push({ tier, url: norm });
  };

  pushCandidate('320k', fields.mp3Url || fields.wavUrl);
  pushCandidate('128k', fields.mp3_128Url);
  pushCandidate('demo', fields.demoUrl);
  return ordered;
}

export const AdminBatchDurationModal: React.FC<AdminBatchDurationModalProps> = ({
  isOpen,
  onClose,
  defaultScope = 'all',
}) => {
  const {
    songs,
    exclusiveAlbums,
    currentUser,
    batchUpdateSongsDuration,
  } = useMusic();

  const { shouldRender, isClosing } = useAnimatedPresence(isOpen, 220);

  const [scope, setScope] = useState<BatchDurationScope>(defaultScope);
  const [scanTargetMode, setScanTargetMode] = useState<ScanTargetMode>('all');
  const [filterMode, setFilterMode] = useState<ResultFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [rows, setRows] = useState<DurationScanRow[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());

  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState({ completed: 0, total: 0 });
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const scanSessionRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      scanSessionRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      setScope(defaultScope);
      setErrorMsg(null);
      setSuccessMsg(null);
    } else {
      // Stop any active scan when closing modal
      scanSessionRef.current += 1;
      setIsScanning(false);
    }
  }, [isOpen, defaultScope]);

  const scopeCounts = useMemo(() => {
    const albumTracksCount = exclusiveAlbums.reduce(
      (acc, alb) => acc + (Array.isArray(alb.songs) ? alb.songs.length : 0),
      0
    );
    return {
      songs: songs.length,
      albums: albumTracksCount,
      all: songs.length + albumTracksCount,
    };
  }, [songs.length, exclusiveAlbums]);

  const handleStopScan = () => {
    scanSessionRef.current += 1;
    setIsScanning(false);
    setRows((prev) =>
      prev.map((r) => (r.status === 'scanning' ? { ...r, status: 'pending' } : r))
    );
  };

  const handleStartScan = async () => {
    if (isScanning || isSaving) return;

    const sessionId = ++scanSessionRef.current;
    setIsScanning(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setFilterMode('all');

    try {
      // Hydrate protected 128/320 links from song_masters for admin
      let mastersMap: Record<string, { mp3_128Url?: string; mp3Url?: string }> = {};
      if (scope === 'all' || scope === 'songs') {
        try {
          mastersMap = await MusicService.fetchAuthorizedSongMasters(
            currentUser?.uid,
            [],
            true,
            []
          );
        } catch {
          // Proceed with public/in-memory fields if fetch fails
        }
      }

      if (scanSessionRef.current !== sessionId || !isMountedRef.current) return;

      const rawTargets: DurationTargetItem[] = [];

      if (scope === 'all' || scope === 'songs') {
        songs.forEach((s, idx) => {
          const master = mastersMap[s.id];
          const mp3Url = s.mp3Url || master?.mp3Url || '';
          const mp3_128Url = s.mp3_128Url || master?.mp3_128Url || '';
          const candidates = buildCandidates({
            mp3Url,
            wavUrl: s.wavUrl,
            mp3_128Url,
            demoUrl: s.demoUrl,
          });
          rawTargets.push({
            key: `song:${s.id}`,
            kind: 'song',
            id: s.id,
            stt: idx + 1,
            title: s.title || 'Không tiêu đề',
            artists: s.artists || 'Không rõ ca sĩ',
            coverImage: s.coverImage,
            currentDuration: Number(s.duration) || 0,
            candidates,
          });
        });
      }

      if (scope === 'all' || scope === 'albums') {
        let trackCounter = 0;
        exclusiveAlbums.forEach((alb) => {
          const albSongs = Array.isArray(alb.songs) ? alb.songs : [];
          albSongs.forEach((trk) => {
            trackCounter += 1;
            const candidates = buildCandidates({
              mp3Url: trk.mp3Url,
              mp3_128Url: trk.mp3_128Url,
              demoUrl: trk.demoUrl,
            });
            rawTargets.push({
              key: `album:${alb.id}:${trk.id}`,
              kind: 'albumTrack',
              id: trk.id,
              albumId: alb.id,
              albumTitle: alb.title,
              stt: trackCounter,
              title: trk.title || 'Không tiêu đề',
              artists: trk.artists || alb.artist || 'Không rõ ca sĩ',
              coverImage: trk.coverImage || alb.coverImage,
              currentDuration: Number(trk.duration) || 0,
              candidates,
            });
          });
        });
      }

      const filteredTargets =
        scanTargetMode === 'default_or_missing'
          ? rawTargets.filter(
              (item) => item.currentDuration <= 0 || item.currentDuration === 210
            )
          : rawTargets;

      if (filteredTargets.length === 0) {
        setRows([]);
        setSelectedKeys(new Set());
        setScanProgress({ completed: 0, total: 0 });
        setSuccessMsg(
          scanTargetMode === 'default_or_missing'
            ? 'Không có bài hát nào bị thiếu thời lượng (<= 0s) hoặc ở mức mặc định (03:30).'
            : 'Không có bài hát nào trong phạm vi đã chọn.'
        );
        setIsScanning(false);
        return;
      }

      const initialRows: DurationScanRow[] = filteredTargets.map((item) => ({
        ...item,
        status: 'pending',
        detectedDuration: null,
        sourceTier: null,
      }));

      setRows(initialRows);
      setSelectedKeys(new Set());
      setScanProgress({ completed: 0, total: initialRows.length });

      const CONCURRENCY = 5;
      let cursor = 0;

      const worker = async () => {
        while (true) {
          if (scanSessionRef.current !== sessionId || !isMountedRef.current) return;
          const idx = cursor++;
          if (idx >= filteredTargets.length) return;

          const target = filteredTargets[idx];

          setRows((prev) => {
            const next = [...prev];
            if (next[idx]) {
              next[idx] = { ...next[idx], status: 'scanning' };
            }
            return next;
          });

          let detectedDuration: number | null = null;
          let sourceTier: SourceTier | null = null;
          let measuredUrl: string | undefined;
          let lastError = target.candidates.length === 0 ? 'Không có link audio nào' : 'Lỗi tải metadata';

          for (const candidate of target.candidates) {
            if (scanSessionRef.current !== sessionId || !isMountedRef.current) return;
            const probeRes = await probeAudioDurationFromUrl(candidate.url, 10000);
            if (probeRes.ok && probeRes.duration && probeRes.duration > 0) {
              detectedDuration = probeRes.duration;
              sourceTier = candidate.tier;
              measuredUrl = candidate.url;
              break;
            }
            lastError = probeRes.reason || 'Lỗi tải metadata';
          }

          if (scanSessionRef.current !== sessionId || !isMountedRef.current) return;

          const isDemoShortWarning =
            sourceTier === 'demo' &&
            detectedDuration !== null &&
            detectedDuration <= 65 &&
            target.currentDuration > 65;

          let rowStatus: DurationScanRow['status'] = 'error';
          if (detectedDuration !== null) {
            const diff = Math.abs(detectedDuration - Math.round(target.currentDuration));
            rowStatus = target.currentDuration <= 0 || diff >= 1 ? 'mismatch' : 'matched';
          }

          setRows((prev) => {
            const next = [...prev];
            if (next[idx]) {
              next[idx] = {
                ...next[idx],
                status: rowStatus,
                detectedDuration,
                sourceTier,
                measuredUrl,
                errorReason: rowStatus === 'error' ? lastError : undefined,
                isDemoShortWarning,
              };
            }
            return next;
          });

          if (rowStatus === 'mismatch' && !isDemoShortWarning) {
            setSelectedKeys((prev) => {
              const next = new Set(prev);
              next.add(target.key);
              return next;
            });
          }

          setScanProgress((prev) => ({
            ...prev,
            completed: Math.min(prev.total, prev.completed + 1),
          }));
        }
      };

      const workerCount = Math.min(CONCURRENCY, filteredTargets.length);
      await Promise.all(Array.from({ length: workerCount }, () => worker()));

      if (scanSessionRef.current === sessionId && isMountedRef.current) {
        setIsScanning(false);
      }
    } catch (err: any) {
      if (scanSessionRef.current === sessionId && isMountedRef.current) {
        setErrorMsg(err?.message || 'Đã xảy ra lỗi khi rà thời lượng bài hát.');
        setIsScanning(false);
      }
    }
  };

  const stats = useMemo(() => {
    let completed = 0;
    let mismatch = 0;
    let matched = 0;
    let error = 0;
    for (const r of rows) {
      if (r.status === 'mismatch') {
        completed++;
        mismatch++;
      } else if (r.status === 'matched') {
        completed++;
        matched++;
      } else if (r.status === 'error') {
        completed++;
        error++;
      }
    }
    return { total: rows.length, completed, mismatch, matched, error };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (filterMode === 'mismatch' && r.status !== 'mismatch') return false;
      if (filterMode === 'matched' && r.status !== 'matched') return false;
      if (filterMode === 'error' && r.status !== 'error') return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.artists.toLowerCase().includes(q) ||
        (r.albumTitle && r.albumTitle.toLowerCase().includes(q))
      );
    });
  }, [rows, filterMode, searchQuery]);

  const toggleSelectRow = (row: DurationScanRow) => {
    if (row.detectedDuration === null) return;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(row.key)) {
        next.delete(row.key);
      } else {
        next.add(row.key);
      }
      return next;
    });
  };

  const handleSelectAllMismatches = () => {
    const next = new Set<string>();
    rows.forEach((r) => {
      if (r.status === 'mismatch' && r.detectedDuration !== null && !r.isDemoShortWarning) {
        next.add(r.key);
      }
    });
    setSelectedKeys(next);
  };

  const handleDeselectAll = () => {
    setSelectedKeys(new Set());
  };

  const selectedUpdateRows = useMemo(() => {
    return rows.filter(
      (r) => selectedKeys.has(r.key) && r.detectedDuration !== null && r.detectedDuration > 0
    );
  }, [rows, selectedKeys]);

  const handleSaveSelected = async () => {
    if (selectedUpdateRows.length === 0 || isSaving || isScanning) return;
    setIsSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const songUpdates: Array<{ id: string; duration: number }> = [];
      const albumTrackUpdates: Array<{ albumId: string; songId: string; duration: number }> = [];

      selectedUpdateRows.forEach((r) => {
        if (r.kind === 'song' && r.detectedDuration) {
          songUpdates.push({ id: r.id, duration: r.detectedDuration });
        } else if (r.kind === 'albumTrack' && r.albumId && r.detectedDuration) {
          albumTrackUpdates.push({
            albumId: r.albumId,
            songId: r.id,
            duration: r.detectedDuration,
          });
        }
      });

      const res = await batchUpdateSongsDuration(songUpdates, albumTrackUpdates);
      const updatedKeySet = new Set(selectedUpdateRows.map((r) => r.key));

      setRows((prev) =>
        prev.map((r) => {
          if (updatedKeySet.has(r.key) && r.detectedDuration !== null) {
            return {
              ...r,
              currentDuration: r.detectedDuration,
              status: 'matched',
              isDemoShortWarning: false,
            };
          }
          return r;
        })
      );
      setSelectedKeys(new Set());

      if (res.success) {
        const parts: string[] = [];
        if (res.updatedSongs > 0) parts.push(`${res.updatedSongs} bài hệ thống`);
        if (res.updatedAlbumTracks > 0) parts.push(`${res.updatedAlbumTracks} bài album`);
        setSuccessMsg(
          `Đã cập nhật và đồng bộ Firebase thành công cho ${parts.join(' và ')}!`
        );
      } else {
        setErrorMsg(
          res.error || 'Đã cập nhật trên giao diện nhưng một số dữ liệu chưa đồng bộ được lên Firebase.'
        );
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi khi lưu thời lượng hàng loạt.');
    } finally {
      setIsSaving(false);
    }
  };

  if (!shouldRender) return null;

  const progressPct =
    scanProgress.total > 0
      ? Math.min(100, Math.round((scanProgress.completed / scanProgress.total) * 100))
      : 0;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-5 bg-black/80 backdrop-blur-md transition-opacity duration-200 ${
        isClosing ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div
        className={`w-full max-w-5xl max-h-[92vh] rounded-2xl bg-[#170f23] border border-white/15 shadow-2xl flex flex-col overflow-hidden text-white transition-all duration-200 ${
          isClosing ? 'scale-95 opacity-0' : 'scale-100 opacity-100'
        }`}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-white/10 flex items-center justify-between gap-3 bg-white/[0.03] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-500/35 flex items-center justify-center text-cyan-300 shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-white truncate">
                Rà &amp; Cập Nhật Thời Lượng Bài Hát Hàng Loạt
              </h2>
              <p className="text-[11px] text-white/55 truncate">
                Đọc metadata file audio thực tế (ưu tiên 320k → 128k → Demo) &amp; đồng bộ hàng loạt lên Firebase
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/15 text-white/70 hover:text-white cursor-pointer shrink-0"
            aria-label="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Controls Bar */}
        <div className="px-4 sm:px-6 py-3 border-b border-white/10 bg-white/[0.02] space-y-2.5 shrink-0">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            {/* Scope & Scan Mode */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl bg-black/35 p-1 border border-white/10">
                {(
                  [
                    { id: 'all', label: `Tất cả (${scopeCounts.all})` },
                    { id: 'songs', label: `Kho bài hát (${scopeCounts.songs})` },
                    { id: 'albums', label: `Album (${scopeCounts.albums})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={isScanning || isSaving}
                    onClick={() => setScope(item.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                      scope === item.id
                        ? 'bg-[#9b4de0] text-white shadow'
                        : 'text-white/60 hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex rounded-xl bg-black/35 p-1 border border-white/10">
                <button
                  type="button"
                  disabled={isScanning || isSaving}
                  onClick={() => setScanTargetMode('all')}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                    scanTargetMode === 'all'
                      ? 'bg-cyan-600 text-white shadow'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  Rà tất cả bài
                </button>
                <button
                  type="button"
                  disabled={isScanning || isSaving}
                  onClick={() => setScanTargetMode('default_or_missing')}
                  title="Chỉ rà những bài chưa có thời lượng (00:00) hoặc đang ở mặc định 03:30"
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                    scanTargetMode === 'default_or_missing'
                      ? 'bg-cyan-600 text-white shadow'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  Bài mặc định / thiếu
                </button>
              </div>
            </div>

            {/* Start / Stop Scan Button */}
            <div className="flex items-center gap-2">
              {isScanning ? (
                <button
                  type="button"
                  onClick={handleStopScan}
                  className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-lg transition-transform active:scale-95 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Dừng Rà ({scanProgress.completed}/{scanProgress.total})</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStartScan}
                  disabled={isSaving}
                  className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-[#9b4de0] hover:opacity-95 text-white text-xs font-bold shadow-lg transition-transform active:scale-95 disabled:opacity-50 cursor-pointer"
                >
                  {rows.length > 0 ? (
                    <RefreshCw className="w-3.5 h-3.5" />
                  ) : (
                    <Play className="w-3.5 h-3.5 fill-current" />
                  )}
                  <span>{rows.length > 0 ? 'Rà Lại Thời Lượng' : 'Bắt Đầu Rà Thời Lượng'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Progress Bar when scanning or done */}
          {(isScanning || scanProgress.total > 0) && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-white/65">
                <span>
                  {isScanning
                    ? `Đang đo thời lượng thực tế (${scanProgress.completed}/${scanProgress.total} bài)...`
                    : `Hoàn tất rà ${scanProgress.completed}/${scanProgress.total} bài`}
                </span>
                <span className="font-mono font-bold text-cyan-300">{progressPct}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-cyan-400 to-[#c273ed] transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-500/20 border border-red-500/40 text-red-200 text-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="text-white/60 hover:text-white cursor-pointer"
              >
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
              <button
                type="button"
                onClick={() => setSuccessMsg(null)}
                className="text-white/60 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {rows.length === 0 ? (
            <div className="py-12 px-4 text-center rounded-2xl border border-dashed border-white/15 bg-white/[0.02] space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300 mx-auto">
                <Clock className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-white">
                Sẵn Sàng Rà Thời Lượng Hàng Loạt
              </h3>
              <p className="text-xs text-white/55 max-w-lg mx-auto leading-relaxed">
                Hệ thống sẽ tự động lấy link <strong>320kbps</strong> hoặc <strong>128kbps</strong> (và chỉ dùng Demo nếu không có bản full) để đo thời lượng chuẩn xác từng giây, so sánh với thời lượng đang lưu và cho phép cập nhật hàng loạt chỉ với 1 bấm.
              </p>
              <button
                type="button"
                onClick={handleStartScan}
                disabled={isScanning || isSaving}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-[#9b4de0] hover:opacity-95 text-white text-xs font-bold shadow-lg transition-transform active:scale-95 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Bắt Đầu Rà Ngay</span>
              </button>
            </div>
          ) : (
            <>
              {/* 4 Stat Filter Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    filterMode === 'all'
                      ? 'bg-white/15 border-white/40 ring-1 ring-white/25'
                      : 'bg-white/5 border-white/10 hover:border-white/25'
                  }`}
                >
                  <p className="text-[10px] text-white/60 uppercase font-extrabold">Đã Rà</p>
                  <p className="text-lg font-extrabold text-white mt-0.5 tabular-nums">
                    {stats.completed}
                    <span className="text-xs font-semibold text-white/45">/{stats.total}</span>
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setFilterMode('mismatch')}
                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    filterMode === 'mismatch'
                      ? 'bg-amber-500/20 border-amber-400/60 ring-1 ring-amber-400/30'
                      : 'bg-amber-500/10 border-amber-500/25 hover:border-amber-400/45'
                  }`}
                >
                  <p className="text-[10px] text-amber-300 uppercase font-extrabold">
                    Lệch / Cần Sửa
                  </p>
                  <p className="text-lg font-extrabold text-white mt-0.5 tabular-nums">
                    {stats.mismatch}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setFilterMode('matched')}
                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    filterMode === 'matched'
                      ? 'bg-emerald-500/20 border-emerald-400/60 ring-1 ring-emerald-400/30'
                      : 'bg-emerald-500/10 border-emerald-500/25 hover:border-emerald-400/45'
                  }`}
                >
                  <p className="text-[10px] text-emerald-300 uppercase font-extrabold">
                    Khớp Chuẩn
                  </p>
                  <p className="text-lg font-extrabold text-white mt-0.5 tabular-nums">
                    {stats.matched}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setFilterMode('error')}
                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    filterMode === 'error'
                      ? 'bg-red-500/20 border-red-400/60 ring-1 ring-red-400/30'
                      : 'bg-red-500/10 border-red-500/25 hover:border-red-400/45'
                  }`}
                >
                  <p className="text-[10px] text-red-300 uppercase font-extrabold">
                    Lỗi / Thiếu Link
                  </p>
                  <p className="text-lg font-extrabold text-white mt-0.5 tabular-nums">
                    {stats.error}
                  </p>
                </button>
              </div>

              {/* Search & Selection Actions */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="relative flex-1 sm:max-w-xs">
                  <Search className="w-4 h-4 text-white/40 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm bài hát, ca sĩ, album..."
                    className="w-full bg-white/5 border border-white/10 rounded-xl pl-9 pr-8 py-2 text-xs text-white placeholder-white/40 focus:outline-none focus:border-cyan-400"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-2.5 text-white/40 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={handleSelectAllMismatches}
                    disabled={stats.mismatch === 0 || isSaving}
                    className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 text-[11px] font-bold transition-colors disabled:opacity-40 cursor-pointer"
                  >
                    Chọn tất cả bài lệch ({stats.mismatch})
                  </button>
                  <button
                    type="button"
                    onClick={handleDeselectAll}
                    disabled={selectedKeys.size === 0 || isSaving}
                    className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/15 border border-white/10 text-white/75 text-[11px] font-bold transition-colors disabled:opacity-40 cursor-pointer"
                  >
                    Bỏ chọn ({selectedKeys.size})
                  </button>
                </div>
              </div>

              {/* Results List */}
              <div className="rounded-2xl border border-white/10 overflow-hidden bg-black/25 divide-y divide-white/5">
                {filteredRows.length === 0 ? (
                  <div className="p-8 text-center text-xs text-white/45">
                    Không có bài hát nào khớp bộ lọc hiện tại.
                  </div>
                ) : (
                  filteredRows.map((row) => {
                    const isSelected = selectedKeys.has(row.key);
                    const canSelect = row.detectedDuration !== null;
                    const diffLabel =
                      row.detectedDuration !== null
                        ? formatDiffLabel(row.currentDuration, row.detectedDuration)
                        : null;

                    return (
                      <div
                        key={row.key}
                        onClick={() => canSelect && toggleSelectRow(row)}
                        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 transition-colors ${
                          canSelect ? 'cursor-pointer hover:bg-white/[0.04]' : ''
                        } ${isSelected ? 'bg-cyan-500/10' : ''}`}
                      >
                        {/* Left: Checkbox + Cover + Title/Artists */}
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <button
                            type="button"
                            disabled={!canSelect}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSelectRow(row);
                            }}
                            aria-label={`Chọn ${row.title}`}
                            className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                              !canSelect
                                ? 'border-white/10 bg-white/[0.02] opacity-40 cursor-not-allowed'
                                : isSelected
                                ? 'bg-cyan-500 border-cyan-400 text-white cursor-pointer'
                                : 'border-white/25 bg-black/30 hover:border-cyan-400 cursor-pointer'
                            }`}
                          >
                            {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </button>

                          <span className="text-[11px] font-mono text-white/35 w-6 text-right shrink-0">
                            {row.stt}
                          </span>

                          <div className="w-9 h-9 rounded-lg overflow-hidden bg-white/10 shrink-0 flex items-center justify-center">
                            {row.coverImage ? (
                              <img
                                src={row.coverImage}
                                alt={row.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : row.kind === 'albumTrack' ? (
                              <Disc3 className="w-4 h-4 text-white/40" />
                            ) : (
                              <Music2 className="w-4 h-4 text-white/40" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="text-xs font-bold text-white truncate max-w-[220px] sm:max-w-xs">
                                {row.title}
                              </p>
                              {row.kind === 'albumTrack' && row.albumTitle && (
                                <span className="px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-500/30 text-[10px] text-[#d69cf9] font-semibold truncate max-w-[140px]">
                                  {row.albumTitle}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-white/50 truncate">{row.artists}</p>
                            {row.isDemoShortWarning && (
                              <p
                                title="Chỉ đo được từ link Demo (~60s) - Không tự động ghi đè để tránh rút ngắn thời lượng thật"
                                className="text-[10px] text-amber-300 mt-0.5 flex items-center gap-1"
                              >
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                <span>
                                  Chỉ đo được từ link Demo (~60s) — không tự động tích chọn để tránh rút ngắn bài thật
                                </span>
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Right: Duration Diff + Tier + Status */}
                        <div className="flex items-center justify-between sm:justify-end gap-2 pl-7 sm:pl-0 shrink-0 flex-wrap">
                          {/* Current vs Detected */}
                          <div className="flex items-center gap-1.5 text-xs font-mono">
                            <span
                              className="px-2 py-0.5 rounded bg-white/5 text-white/65 border border-white/10"
                              title="Thời lượng đang lưu"
                            >
                              {formatDurationMMSS(row.currentDuration)}
                            </span>
                            <span className="text-white/30">→</span>
                            {row.status === 'pending' ? (
                              <span className="px-2 py-0.5 rounded bg-white/5 text-white/35 border border-white/10">
                                Chờ rà
                              </span>
                            ) : row.status === 'scanning' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                                <RefreshCw className="w-3 h-3 animate-spin" />
                                Đang đo...
                              </span>
                            ) : row.status === 'error' ? (
                              <span
                                title={row.errorReason}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-500/35 font-sans text-[11px] font-bold max-w-[170px] truncate"
                              >
                                <XCircle className="w-3 h-3 shrink-0" />
                                <span className="truncate">{row.errorReason || 'Lỗi'}</span>
                              </span>
                            ) : (
                              <span
                                className={`px-2 py-0.5 rounded font-bold border ${
                                  row.status === 'mismatch'
                                    ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35'
                                }`}
                                title="Thời lượng đo được từ audio thực tế"
                              >
                                {formatDurationMMSS(row.detectedDuration)}
                              </span>
                            )}
                          </div>

                          {/* Diff Badge */}
                          {row.status === 'mismatch' && diffLabel && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-mono font-bold">
                              {diffLabel}
                            </span>
                          )}

                          {row.status === 'matched' && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
                              <CheckCircle2 className="w-3 h-3" />
                              Khớp
                            </span>
                          )}

                          {/* Source Tier Pill */}
                          {row.sourceTier && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border ${
                                row.sourceTier === '320k'
                                  ? 'bg-purple-500/20 text-[#d69cf9] border-purple-500/35'
                                  : row.sourceTier === '128k'
                                  ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/35'
                                  : 'bg-amber-500/20 text-amber-300 border-amber-500/35'
                              }`}
                              title={row.measuredUrl}
                            >
                              {row.sourceTier}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-white/10 bg-white/[0.03] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <p className="text-[11px] text-white/55">
            Đã chọn <strong className="text-cyan-300">{selectedUpdateRows.length}</strong> bài hát để cập nhật thời lượng chuẩn.
          </p>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
            >
              Đóng
            </button>

            <button
              type="button"
              onClick={handleSaveSelected}
              disabled={selectedUpdateRows.length === 0 || isSaving || isScanning}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg transition-transform active:scale-95 disabled:opacity-45 cursor-pointer"
            >
              {isSaving ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>
                {isSaving
                  ? 'Đang Lưu...'
                  : `Cập Nhật Hàng Loạt (${selectedUpdateRows.length} bài)`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
