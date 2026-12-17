import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Music2,
  PowerOff,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useMusic } from '../../context/MusicContext';
import { useAnimatedPresence } from '../../hooks/useAnimatedPresence';
import {
  formatRemainingFreeListen,
  formatScheduleDateTime,
  fromDateTimeLocalInputValue,
  getSongScheduleStatus,
  toDateTimeLocalInputValue,
} from '../../utils/freeListenUtils';

interface AdminBatchFreeListenModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type ScheduleFilter = 'all' | 'paid' | 'active' | 'scheduled';

const DURATION_PRESETS = [
  { label: '+1 giờ', ms: 1 * 3600 * 1000 },
  { label: '+3 giờ', ms: 3 * 3600 * 1000 },
  { label: '+6 giờ', ms: 6 * 3600 * 1000 },
  { label: '+12 giờ', ms: 12 * 3600 * 1000 },
  { label: '+24 giờ', ms: 24 * 3600 * 1000 },
  { label: '+3 ngày', ms: 3 * 24 * 3600 * 1000 },
  { label: '+7 ngày', ms: 7 * 24 * 3600 * 1000 },
];

export const AdminBatchFreeListenModal: React.FC<AdminBatchFreeListenModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { songs, batchUpdateSongsFreeListen } = useMusic();
  const { shouldRender, isClosing } = useAnimatedPresence(isOpen, 220);

  const [startInput, setStartInput] = useState<string>(() =>
    toDateTimeLocalInputValue(Date.now())
  );
  const [endInput, setEndInput] = useState<string>(() =>
    toDateTimeLocalInputValue(Date.now() + 24 * 3600 * 1000)
  );
  const [filterMode, setFilterMode] = useState<ScheduleFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      const now = Date.now();
      setStartInput(toDateTimeLocalInputValue(now));
      setEndInput(toDateTimeLocalInputValue(now + 24 * 3600 * 1000));
      setErrorMsg(null);
      setSuccessMsg(null);
    }
  }, [isOpen]);

  const parsedStartMs = useMemo(() => fromDateTimeLocalInputValue(startInput), [startInput]);
  const parsedEndMs = useMemo(() => fromDateTimeLocalInputValue(endInput), [endInput]);

  const handleSetNowStart = () => {
    const now = Date.now();
    setStartInput(toDateTimeLocalInputValue(now));
    if (!parsedEndMs || parsedEndMs <= now) {
      setEndInput(toDateTimeLocalInputValue(now + 24 * 3600 * 1000));
    }
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleApplyDurationPreset = (durationMs: number) => {
    const baseStart = parsedStartMs || Date.now();
    if (!parsedStartMs) {
      setStartInput(toDateTimeLocalInputValue(baseStart));
    }
    setEndInput(toDateTimeLocalInputValue(baseStart + durationMs));
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const nowMs = Date.now();
  const counts = useMemo(() => {
    let paid = 0;
    let active = 0;
    let scheduled = 0;
    for (const s of songs) {
      if ((s.price ?? 0) > 0) paid += 1;
      const st = getSongScheduleStatus(s, nowMs);
      if (st === 'active') active += 1;
      if (st === 'active' || st === 'upcoming' || st === 'expired') scheduled += 1;
    }
    return { total: songs.length, paid, active, scheduled };
  }, [songs, nowMs]);

  const filteredSongs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return songs.filter((s) => {
      const st = getSongScheduleStatus(s, nowMs);
      if (filterMode === 'paid' && (s.price ?? 0) <= 0) return false;
      if (filterMode === 'active' && st !== 'active') return false;
      if (filterMode === 'scheduled' && st === 'none') return false;

      if (!q) return true;
      return (
        (s.title || '').toLowerCase().includes(q) ||
        (s.artists || '').toLowerCase().includes(q) ||
        (s.album || '').toLowerCase().includes(q)
      );
    });
  }, [songs, filterMode, searchQuery, nowMs]);

  const toggleSong = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAll = () => {
    setSelectedIds(new Set(songs.map((s) => s.id)));
  };

  const handleSelectAllPaid = () => {
    setSelectedIds(new Set(songs.filter((s) => (s.price ?? 0) > 0).map((s) => s.id)));
  };

  const handleSelectFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      filteredSongs.forEach((s) => next.add(s.id));
      return next;
    });
  };

  const handleDeselectAll = () => {
    setSelectedIds(new Set());
  };

  const handleApplySchedule = async () => {
    if (selectedIds.size === 0 || isSaving) return;

    const startAt = parsedStartMs ?? Date.now();
    const endAt = parsedEndMs;

    if (!endAt) {
      setErrorMsg('Vui lòng chọn Ngày & Giờ kết thúc nghe miễn phí.');
      return;
    }
    if (endAt <= startAt) {
      setErrorMsg('Thời gian kết thúc phải sau thời gian bắt đầu.');
      return;
    }
    if (endAt <= Date.now()) {
      setErrorMsg('Thời gian kết thúc phải ở trong tương lai so với hiện tại.');
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const updates = Array.from(selectedIds).map((id) => ({
        id,
        freeListenStartAt: startAt,
        freeListenEndAt: endAt,
      }));
      const res = await batchUpdateSongsFreeListen(updates);
      if (res.success) {
        setSuccessMsg(
          `Đã mở nghe Full miễn phí cho ${res.updatedSongs} bài hát (cả khách không đăng nhập) từ ${formatScheduleDateTime(
            startAt
          )} đến ${formatScheduleDateTime(endAt)}!`
        );
        setSelectedIds(new Set());
      } else {
        setErrorMsg(
          res.error || 'Đã cập nhật trên giao diện nhưng chưa thể đồng bộ đầy đủ lên Firebase.'
        );
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi khi đặt lịch nghe miễn phí.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleClearSchedule = async () => {
    if (selectedIds.size === 0 || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const updates = Array.from(selectedIds).map((id) => ({
        id,
        freeListenStartAt: null,
        freeListenEndAt: null,
      }));
      const res = await batchUpdateSongsFreeListen(updates);
      if (res.success) {
        setSuccessMsg(
          `Đã tắt lịch nghe thử có hạn cho ${res.updatedSongs} bài hát — các bài trả phí đã quay về chế độ nghe thử 60s bình thường.`
        );
        setSelectedIds(new Set());
      } else {
        setErrorMsg(
          res.error || 'Đã gỡ lịch trên giao diện nhưng chưa thể đồng bộ đầy đủ lên Firebase.'
        );
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi khi tắt lịch nghe thử.');
    } finally {
      setIsSaving(false);
    }
  };

  if (!shouldRender) return null;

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
              <CalendarClock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-white truncate">
                Mở Nghe Miễn Phí Có Thời Hạn (Kể Cả Khách)
              </h2>
              <p className="text-[11px] text-white/55 truncate">
                Chọn 1 bài, nhiều bài hoặc tất cả bài hát để mọi người nghe full không giới hạn 60s trong khung giờ tùy chọn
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

        {/* Date & Time Range Builder */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-white/10 bg-white/[0.02] space-y-3 shrink-0">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Start Time */}
            <div className="p-2.5 rounded-xl bg-black/35 border border-white/10 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-bold text-cyan-300 uppercase tracking-wide flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Bắt đầu mở miễn phí</span>
                </label>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSetNowStart}
                  className="px-2 py-0.5 rounded-md bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/35 text-[10px] font-bold text-cyan-200 cursor-pointer"
                >
                  Ngay bây giờ
                </button>
              </div>
              <input
                type="datetime-local"
                value={startInput}
                onChange={(e) => {
                  setStartInput(e.target.value);
                  setErrorMsg(null);
                }}
                className="w-full bg-black/40 border border-white/15 rounded-lg px-3 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-cyan-400 [color-scheme:dark]"
              />
            </div>

            {/* End Time */}
            <div className="p-2.5 rounded-xl bg-black/35 border border-white/10 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-bold text-emerald-300 uppercase tracking-wide flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Kết thúc (tự khóa lại như cũ)</span>
                </label>
                {parsedEndMs && parsedEndMs > Date.now() && (
                  <span className="text-[10px] font-bold text-emerald-300">
                    {formatRemainingFreeListen(parsedEndMs)}
                  </span>
                )}
              </div>
              <input
                type="datetime-local"
                value={endInput}
                onChange={(e) => {
                  setEndInput(e.target.value);
                  setErrorMsg(null);
                }}
                className="w-full bg-black/40 border border-white/15 rounded-lg px-3 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-emerald-400 [color-scheme:dark]"
              />
            </div>
          </div>

          {/* Quick Duration Presets */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] uppercase tracking-wider font-bold text-white/45 mr-1">
              Mở nhanh từ giờ bắt đầu:
            </span>
            {DURATION_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={isSaving}
                onClick={() => handleApplyDurationPreset(preset.ms)}
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold border bg-white/5 border-white/10 text-white/75 hover:text-cyan-200 hover:border-cyan-400/50 hover:bg-cyan-500/15 transition-all cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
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
              <p className="text-[10px] text-white/60 uppercase font-extrabold">Tổng Bài Hát</p>
              <p className="text-lg font-extrabold text-white mt-0.5 tabular-nums">{counts.total}</p>
            </button>

            <button
              type="button"
              onClick={() => setFilterMode('paid')}
              className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                filterMode === 'paid'
                  ? 'bg-amber-500/20 border-amber-400/60 ring-1 ring-amber-400/30'
                  : 'bg-amber-500/10 border-amber-500/25 hover:border-amber-400/45'
              }`}
            >
              <p className="text-[10px] text-amber-300 uppercase font-extrabold">Bài Trả Phí</p>
              <p className="text-lg font-extrabold text-white mt-0.5 tabular-nums">{counts.paid}</p>
            </button>

            <button
              type="button"
              onClick={() => setFilterMode('active')}
              className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                filterMode === 'active'
                  ? 'bg-cyan-500/20 border-cyan-400/60 ring-1 ring-cyan-400/30'
                  : 'bg-cyan-500/10 border-cyan-500/25 hover:border-cyan-400/45'
              }`}
            >
              <p className="text-[10px] text-cyan-300 uppercase font-extrabold">Đang Mở Free</p>
              <p className="text-lg font-extrabold text-white mt-0.5 tabular-nums">
                {counts.active}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setFilterMode('scheduled')}
              className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                filterMode === 'scheduled'
                  ? 'bg-purple-500/25 border-[#c273ed] ring-1 ring-[#c273ed]/40'
                  : 'bg-purple-500/10 border-purple-500/25 hover:border-purple-400/45'
              }`}
            >
              <p className="text-[10px] text-[#d69cf9] uppercase font-extrabold">Đã Đặt Lịch</p>
              <p className="text-lg font-extrabold text-white mt-0.5 tabular-nums">
                {counts.scheduled}
              </p>
            </button>
          </div>

          {/* Search & Quick Selection Actions */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="w-4 h-4 text-white/40 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm tên bài hát, ca sĩ, album..."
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
                onClick={handleSelectAll}
                disabled={songs.length === 0 || isSaving}
                className="px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 text-[11px] font-bold transition-colors disabled:opacity-40 cursor-pointer"
              >
                Chọn tất cả ({songs.length})
              </button>
              <button
                type="button"
                onClick={handleSelectAllPaid}
                disabled={counts.paid === 0 || isSaving}
                className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 text-[11px] font-bold transition-colors disabled:opacity-40 cursor-pointer"
              >
                Chọn bài trả phí ({counts.paid})
              </button>
              <button
                type="button"
                onClick={handleSelectFiltered}
                disabled={filteredSongs.length === 0 || isSaving}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-[11px] font-bold transition-colors disabled:opacity-40 cursor-pointer"
              >
                Chọn đang lọc ({filteredSongs.length})
              </button>
              <button
                type="button"
                onClick={handleDeselectAll}
                disabled={selectedIds.size === 0 || isSaving}
                className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/15 border border-white/10 text-white/75 text-[11px] font-bold transition-colors disabled:opacity-40 cursor-pointer"
              >
                Bỏ chọn ({selectedIds.size})
              </button>
            </div>
          </div>

          {/* Song List */}
          <div className="rounded-2xl border border-white/10 overflow-hidden bg-black/25 divide-y divide-white/5">
            {filteredSongs.length === 0 ? (
              <div className="p-8 text-center text-xs text-white/45">
                Không có bài hát nào khớp bộ lọc hiện tại.
              </div>
            ) : (
              filteredSongs.map((song, idx) => {
                const isSelected = selectedIds.has(song.id);
                const status = getSongScheduleStatus(song, nowMs);
                const curPrice = Math.max(0, Math.round(Number(song.price) || 0));

                return (
                  <div
                    key={song.id}
                    onClick={() => toggleSong(song.id)}
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer transition-colors hover:bg-white/[0.04] ${
                      isSelected ? 'bg-cyan-500/10' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSong(song.id);
                        }}
                        aria-label={`Chọn ${song.title}`}
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-cyan-500 border-cyan-400 text-black'
                            : 'border-white/25 bg-black/30 hover:border-cyan-400'
                        }`}
                      >
                        {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </button>

                      <span className="text-[11px] font-mono text-white/35 w-6 text-right shrink-0">
                        {song.stt || idx + 1}
                      </span>

                      <div className="w-9 h-9 rounded-lg overflow-hidden bg-white/10 shrink-0 flex items-center justify-center">
                        {song.coverImage ? (
                          <img
                            src={song.coverImage}
                            alt={song.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Music2 className="w-4 h-4 text-white/40" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-white truncate">{song.title}</p>
                        <p className="text-[11px] text-white/50 truncate">{song.artists}</p>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pl-7 sm:pl-0 shrink-0 flex-wrap">
                      {curPrice <= 0 ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
                          0 đ
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-mono font-bold">
                          {curPrice.toLocaleString('vi-VN')} đ
                        </span>
                      )}

                      {status === 'active' && song.freeListenEndAt && (
                        <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-200 border border-cyan-400/45 text-[10px] font-extrabold">
                          Đang mở Free · {formatRemainingFreeListen(Number(song.freeListenEndAt), nowMs)}
                        </span>
                      )}
                      {status === 'upcoming' && song.freeListenStartAt && (
                        <span className="px-2.5 py-0.5 rounded-full bg-purple-500/20 text-purple-200 border border-purple-400/40 text-[10px] font-bold">
                          Chờ mở: {formatScheduleDateTime(song.freeListenStartAt)}
                        </span>
                      )}
                      {status === 'expired' && (
                        <span className="px-2.5 py-0.5 rounded-full bg-white/5 text-white/45 border border-white/10 text-[10px] font-semibold">
                          Đã hết hạn
                        </span>
                      )}
                      {status === 'none' && (
                        <span className="text-[10px] text-white/35">Chưa đặt lịch</span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-white/10 bg-white/[0.03] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <div className="text-[11px] text-white/60">
            Đã chọn <strong className="text-cyan-300">{selectedIds.size}</strong> bài hát
            {selectedIds.size > 0 && parsedEndMs && (
              <span className="text-white/45">
                {' '}
                · Mở đến{' '}
                <strong className="text-white">{formatScheduleDateTime(parsedEndMs)}</strong>
              </span>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleClearSchedule}
              disabled={selectedIds.size === 0 || isSaving}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-red-200 text-xs font-bold transition-colors disabled:opacity-40 cursor-pointer"
              title="Tắt lịch nghe thử có hạn cho các bài đã chọn"
            >
              <PowerOff className="w-3.5 h-3.5" />
              <span>Tắt Lịch ({selectedIds.size})</span>
            </button>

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
              onClick={handleApplySchedule}
              disabled={selectedIds.size === 0 || isSaving}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-extrabold shadow-lg transition-transform active:scale-95 disabled:opacity-45 cursor-pointer"
            >
              {isSaving ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>
                {isSaving ? 'Đang Lưu...' : `Mở Nghe Free (${selectedIds.size} bài)`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
