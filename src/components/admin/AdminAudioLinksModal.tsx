import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Github,
  Link2,
  RefreshCw,
  Replace,
  Search,
  Sparkles,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { auth } from '../../services/firebase';
import { useMusic } from '../../context/MusicContext';
import type { Song } from '../../types/music';

interface ProbeResult {
  url: string;
  ok: boolean;
  status: number | 'ERR';
  reason: string;
  contentType?: string;
  host?: string;
}

interface SongLinkReport {
  id: string;
  stt: number;
  title: string;
  artists: string;
  price: number;
  fields: {
    demoUrl: string;
    mp3_128Url: string;
    mp3Url: string;
    wavUrl: string;
  };
  probes: {
    demoUrl: ProbeResult | null;
    mp3_128Url: ProbeResult | null;
    mp3Url: ProbeResult | null;
    wavUrl: ProbeResult | null;
  };
  hasAnyWorking: boolean;
  hasAnyBroken: boolean;
  isEmpty: boolean;
  githubBackup: { fileName: string; url: string } | null;
}

interface LinkCheckResponse {
  success: boolean;
  checkedAt: string;
  summary: {
    totalSongs: number;
    healthySongs: number;
    brokenSongs: number;
    emptySongs: number;
    totalAlbumTracks: number;
    brokenAlbumTracks: number;
    githubFilesCount: number;
    githubMatchedCount: number;
    hostErrors: Record<string, number>;
  };
  songs: SongLinkReport[];
}

interface AdminAudioLinksModalProps {
  isOpen: boolean;
  onClose: () => void;
  onEditSong: (song: Song) => void;
}

export const AdminAudioLinksModal: React.FC<AdminAudioLinksModalProps> = ({
  isOpen,
  onClose,
  onEditSong,
}) => {
  const { songs, editSong } = useMusic();

  const [isChecking, setIsChecking] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [report, setReport] = useState<LinkCheckResponse | null>(null);

  const [filterMode, setFilterMode] = useState<'all' | 'broken' | 'healthy' | 'github'>('broken');
  const [searchQuery, setSearchQuery] = useState('');

  // Bulk Find & Replace controls
  const [findText, setFindText] = useState('https://res.cloudinary.com/drm0qanb5/');
  const [replaceText, setReplaceText] = useState('');
  const [replaceFields, setReplaceFields] = useState<Record<string, boolean>>({
    demoUrl: true,
    mp3_128Url: true,
    mp3Url: true,
    wavUrl: true,
  });

  // GitHub restore target fields
  const [ghApplyToDemo, setGhApplyToDemo] = useState(true);
  const [ghApplyToMp3, setGhApplyToMp3] = useState(true);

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
      const res = await fetch('/api/admin/audio-links/check', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      setReport(data);

      // Pre-fill findText with most common broken host if present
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

  const syncPatchedSongsLocally = async (
    patchedSongs: Array<{
      id: string;
      demoUrl?: string;
      mp3_128Url?: string;
      mp3Url?: string;
      wavUrl?: string;
    }>
  ) => {
    for (const patch of patchedSongs) {
      const existing = songs.find((s) => s.id === patch.id);
      if (existing) {
        await editSong({
          ...existing,
          ...(patch.demoUrl !== undefined ? { demoUrl: patch.demoUrl } : {}),
          ...(patch.mp3_128Url !== undefined ? { mp3_128Url: patch.mp3_128Url } : {}),
          ...(patch.mp3Url !== undefined ? { mp3Url: patch.mp3Url } : {}),
          ...(patch.wavUrl !== undefined ? { wavUrl: patch.wavUrl } : {}),
        });
      }
    }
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
      setErrorMsg('Vui lòng chọn ít nhất 1 loại link để thay thế.');
      return;
    }

    setIsApplying(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error('Thiếu phiên đăng nhập Admin.');
      const res = await fetch('/api/admin/audio-links/bulk-replace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          mode: 'replace',
          findText: findText.trim(),
          replaceText: replaceText.trim(),
          fields: selectedFields,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      if (Array.isArray(data.patchedSongs) && data.patchedSongs.length > 0) {
        await syncPatchedSongsLocally(data.patchedSongs);
      }
      setSuccessMsg(`Đã cập nhật thành công ${data.updatedCount || 0} bài hát trên Firebase!`);
      await runCheck();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi thay thế hàng loạt link nhạc.');
    } finally {
      setIsApplying(false);
    }
  };

  const handleApplyGithubBackups = async (targetSongs?: SongLinkReport[]) => {
    if (!report) return;
    if (!ghApplyToDemo && !ghApplyToMp3) {
      setErrorMsg('Vui lòng chọn ghi vào Link Demo hoặc Link MP3 320kbps.');
      return;
    }
    const candidates = (targetSongs || report.songs).filter(
      (s) => s.githubBackup && (s.hasAnyBroken || s.isEmpty)
    );
    if (candidates.length === 0) {
      setErrorMsg('Không có bài lỗi nào khớp tên file trên GitHub.');
      return;
    }

    setIsApplying(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error('Thiếu phiên đăng nhập Admin.');
      const updates = candidates.map((s) => ({
        songId: s.id,
        ...(ghApplyToDemo ? { demoUrl: s.githubBackup!.url } : {}),
        ...(ghApplyToMp3 ? { mp3Url: s.githubBackup!.url } : {}),
      }));

      const res = await fetch('/api/admin/audio-links/bulk-replace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ mode: 'updates', updates }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      if (Array.isArray(data.patchedSongs) && data.patchedSongs.length > 0) {
        await syncPatchedSongsLocally(data.patchedSongs);
      }
      setSuccessMsg(
        `Đã khôi phục link MP3 từ GitHub cho ${data.updatedCount || 0} bài hát trùng tên!`
      );
      await runCheck();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi áp dụng link GitHub.');
    } finally {
      setIsApplying(false);
    }
  };

  const filteredSongs = useMemo(() => {
    if (!report) return [];
    const q = searchQuery.trim().toLowerCase();
    return report.songs.filter((s) => {
      if (filterMode === 'broken' && !s.hasAnyBroken && !s.isEmpty) return false;
      if (filterMode === 'healthy' && (!s.hasAnyWorking || s.hasAnyBroken)) return false;
      if (filterMode === 'github' && !s.githubBackup) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.artists.toLowerCase().includes(q) ||
        s.fields.demoUrl.toLowerCase().includes(q)
      );
    });
  }, [report, filterMode, searchQuery]);

  if (!isOpen) return null;

  const renderProbeBadge = (label: string, url: string, probe: ProbeResult | null) => {
    if (!url) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/5 text-white/35 text-[10px]">
          {label}: Trống
        </span>
      );
    }
    if (probe?.ok) {
      return (
        <span
          title={url}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold"
        >
          <CheckCircle2 className="w-3 h-3" />
          {label}: OK ({probe.status})
        </span>
      );
    }
    return (
      <span
        title={`${url}\nLỗi: ${probe?.reason || 'Unknown'}`}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-500/35 text-[10px] font-bold"
      >
        <XCircle className="w-3 h-3 shrink-0" />
        <span className="truncate max-w-[170px]">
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
                Kiểm Tra & Sửa Link Nhạc Toàn Hệ Thống
              </h2>
              <p className="text-[11px] text-white/55 truncate">
                Phát hiện link chết (401/404), đổi tên miền hàng loạt và khôi phục link dự phòng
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
                Đang kiểm tra trực tiếp toàn bộ link bài hát & album trên máy chủ lưu trữ...
              </p>
            </div>
          ) : report ? (
            <>
              {/* Summary Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                  <p className="text-[10px] text-white/50 uppercase font-bold">Tổng bài hát</p>
                  <p className="text-lg font-extrabold text-white mt-0.5">{report.summary.totalSongs}</p>
                </div>
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
                  <p className="text-[10px] text-emerald-300/80 uppercase font-bold">Link hoạt động tốt</p>
                  <p className="text-lg font-extrabold text-emerald-300 mt-0.5">
                    {report.summary.healthySongs}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25">
                  <p className="text-[10px] text-red-300/80 uppercase font-bold">Bài có link lỗi / die</p>
                  <p className="text-lg font-extrabold text-red-300 mt-0.5">
                    {report.summary.brokenSongs + report.summary.emptySongs}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-purple-500/10 border border-purple-500/25">
                  <p className="text-[10px] text-purple-300/80 uppercase font-bold">Track Album OK</p>
                  <p className="text-lg font-extrabold text-purple-200 mt-0.5">
                    {report.summary.totalAlbumTracks - report.summary.brokenAlbumTracks}/{report.summary.totalAlbumTracks}
                  </p>
                </div>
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
                        { key: 'wavUrl', label: 'WAV' },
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
                    </div>
                    <button
                      type="submit"
                      disabled={isApplying}
                      className="w-full py-2 rounded-lg bg-[#9b4de0] hover:bg-[#8539c9] text-white font-bold text-xs transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      {isApplying ? 'Đang cập nhật...' : 'Tìm & Thay Thế Trên Toàn Bộ Bài Hát'}
                    </button>
                  </div>
                </form>

                {/* Tool 2: Restore matched songs from GitHub Backup */}
                <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 space-y-2.5 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold text-white">
                        <Github className="w-4 h-4 text-emerald-400" />
                        <span>Khôi Phục Link MP3 Từ GitHub Backup</span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                        Khớp {report.summary.githubMatchedCount} bài
                      </span>
                    </div>
                    <p className="text-[11px] text-white/65 leading-relaxed">
                      Hệ thống tìm thấy <strong>{report.summary.githubFilesCount}</strong> file MP3 đang hoạt động tại kho{' '}
                      <code className="text-emerald-300">nokiapro/xuankenofficial/musicofficial</code>, trong đó có{' '}
                      <strong>{report.summary.githubMatchedCount}</strong> bài trùng tên với bài bị lỗi.
                    </p>
                    <div className="flex flex-wrap items-center gap-4 text-[11px] text-white/80 pt-1">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ghApplyToDemo}
                          onChange={(e) => setGhApplyToDemo(e.target.checked)}
                          className="accent-emerald-500"
                        />
                        <span>Gán vào Link Demo</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ghApplyToMp3}
                          onChange={(e) => setGhApplyToMp3(e.target.checked)}
                          className="accent-emerald-500"
                        />
                        <span>Gán vào Link MP3 320kbps</span>
                      </label>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isApplying || report.summary.githubMatchedCount === 0}
                    onClick={() => handleApplyGithubBackups()}
                    className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition-colors disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Áp Dụng Link GitHub Cho {report.summary.githubMatchedCount} Bài Khớp Tên</span>
                  </button>
                </div>
              </div>

              {/* Filter Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
                <div className="relative flex-1 sm:max-w-xs">
                  <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm tên bài hát hoặc link..."
                    className="w-full bg-white/5 border border-white/10 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-white/40 focus:outline-none focus:border-[#9b4de0]"
                  />
                </div>
                <div className="flex items-center gap-1 bg-black/30 p-1 rounded-xl border border-white/10 text-[11px] overflow-x-auto no-scrollbar">
                  {[
                    { id: 'broken', label: `Bài lỗi (${report.summary.brokenSongs + report.summary.emptySongs})` },
                    { id: 'github', label: `Có bản GitHub (${report.summary.githubMatchedCount})` },
                    { id: 'healthy', label: `Hoạt động tốt (${report.summary.healthySongs})` },
                    { id: 'all', label: `Tất cả (${report.summary.totalSongs})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilterMode(tab.id as any)}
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

              {/* Song List */}
              <div className="space-y-2">
                {filteredSongs.length === 0 ? (
                  <div className="p-8 text-center rounded-xl bg-white/5 border border-white/10 text-xs text-white/50">
                    Không có bài hát nào thuộc bộ lọc hiện tại.
                  </div>
                ) : (
                  filteredSongs.map((item) => {
                    const matchedSong = songs.find((s) => s.id === item.id);
                    return (
                      <div
                        key={item.id}
                        className="p-3 rounded-xl bg-white/[0.04] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-center gap-2">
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
                            {renderProbeBadge('WAV', item.fields.wavUrl, item.probes.wavUrl)}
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
                              onClick={() => handleApplyGithubBackups([item])}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              Dùng GitHub
                            </button>
                          )}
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
                    );
                  })
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
