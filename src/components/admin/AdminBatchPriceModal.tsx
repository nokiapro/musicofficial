import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Coins,
  Music2,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useMusic } from '../../context/MusicContext';
import { useAnimatedPresence } from '../../hooks/useAnimatedPresence';

interface AdminBatchPriceModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type PriceFilter = 'all' | 'free' | 'paid' | 'diff';

const PRESET_PRICES = [0, 5000, 10000, 15000, 20000, 30000, 50000];

export const AdminBatchPriceModal: React.FC<AdminBatchPriceModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { songs, siteSettings, batchUpdateSongsPrice } = useMusic();
  const { shouldRender, isClosing } = useAnimatedPresence(isOpen, 220);

  const defaultSitePrice = Math.max(1000, siteSettings?.defaultSongPrice || 20000);

  const [pricingMode, setPricingMode] = useState<'paid' | 'free'>('paid');
  const [priceInput, setPriceInput] = useState<string>(String(defaultSitePrice));
  const [filterMode, setFilterMode] = useState<PriceFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setErrorMsg(null);
      setSuccessMsg(null);
    }
  }, [isOpen]);

  const parsedTargetPrice = useMemo(() => {
    if (pricingMode === 'free') return 0;
    const digitsOnly = priceInput.replace(/[^\d]/g, '');
    const num = parseInt(digitsOnly, 10);
    if (!Number.isFinite(num) || num < 0) return 0;
    return num;
  }, [pricingMode, priceInput]);

  const handleSelectPreset = (presetValue: number) => {
    if (presetValue <= 0) {
      setPricingMode('free');
      setPriceInput('0');
    } else {
      setPricingMode('paid');
      setPriceInput(String(presetValue));
    }
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const counts = useMemo(() => {
    let free = 0;
    let paid = 0;
    let diff = 0;
    for (const s of songs) {
      const cur = Math.max(0, Math.round(Number(s.price) || 0));
      if (cur <= 0) free += 1;
      else paid += 1;
      if (cur !== parsedTargetPrice) diff += 1;
    }
    return { total: songs.length, free, paid, diff };
  }, [songs, parsedTargetPrice]);

  const filteredSongs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return songs.filter((s) => {
      const cur = Math.max(0, Math.round(Number(s.price) || 0));
      if (filterMode === 'free' && cur > 0) return false;
      if (filterMode === 'paid' && cur <= 0) return false;
      if (filterMode === 'diff' && cur === parsedTargetPrice) return false;

      if (!q) return true;
      return (
        (s.title || '').toLowerCase().includes(q) ||
        (s.artists || '').toLowerCase().includes(q) ||
        (s.album || '').toLowerCase().includes(q)
      );
    });
  }, [songs, filterMode, searchQuery, parsedTargetPrice]);

  const toggleSong = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      filteredSongs.forEach((s) => next.add(s.id));
      return next;
    });
  };

  const handleSelectDiffSongs = () => {
    const next = new Set<string>();
    songs.forEach((s) => {
      const cur = Math.max(0, Math.round(Number(s.price) || 0));
      if (cur !== parsedTargetPrice) next.add(s.id);
    });
    setSelectedIds(next);
  };

  const handleDeselectAll = () => {
    setSelectedIds(new Set());
  };

  const selectedChangingCount = useMemo(() => {
    let changed = 0;
    songs.forEach((s) => {
      if (!selectedIds.has(s.id)) return;
      const cur = Math.max(0, Math.round(Number(s.price) || 0));
      if (cur !== parsedTargetPrice) changed += 1;
    });
    return changed;
  }, [songs, selectedIds, parsedTargetPrice]);

  const handleApplyBatchPrice = async () => {
    if (selectedIds.size === 0 || isSaving) return;

    if (pricingMode === 'paid' && parsedTargetPrice < 1000) {
      setErrorMsg('Giá bài hát trả phí tối thiểu là 1.000 đ (hoặc chuyển sang chế độ Miễn phí 0 đ).');
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const updates = Array.from(selectedIds).map((id) => ({
        id,
        price: parsedTargetPrice,
      }));
      const res = await batchUpdateSongsPrice(updates);
      if (res.success) {
        setSuccessMsg(
          parsedTargetPrice <= 0
            ? `Đã chuyển ${res.updatedSongs} bài hát sang MIỄN PHÍ (0 đ) và đồng bộ Firebase thành công!`
            : `Đã cập nhật giá ${parsedTargetPrice.toLocaleString('vi-VN')} đ cho ${res.updatedSongs} bài hát và đồng bộ Firebase thành công!`
        );
        setSelectedIds(new Set());
      } else {
        setErrorMsg(
          res.error || 'Đã cập nhật trên giao diện nhưng chưa thể đồng bộ đầy đủ lên Firebase.'
        );
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi khi cập nhật giá bài hát hàng loạt.');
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
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/35 flex items-center justify-center text-amber-300 shrink-0">
              <Coins className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-white truncate">
                Sét Giá Tiền Bài Hát Hàng Loạt
              </h2>
              <p className="text-[11px] text-white/55 truncate">
                Chọn nhiều bài hát cùng lúc để đặt Miễn phí hoặc mức giá VNĐ mới &amp; đồng bộ ngay lên Firebase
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

        {/* Target Price Builder */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-white/10 bg-white/[0.02] space-y-3 shrink-0">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {/* Free vs Paid toggle */}
              <div className="inline-flex rounded-xl bg-black/40 p-1 border border-white/10">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleSelectPreset(0)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    pricingMode === 'free'
                      ? 'bg-emerald-600 text-white shadow'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  Miễn Phí (0 đ)
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => {
                    setPricingMode('paid');
                    if ((parseInt(priceInput, 10) || 0) <= 0) {
                      setPriceInput(String(defaultSitePrice));
                    }
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    pricingMode === 'paid'
                      ? 'bg-amber-500 text-black shadow'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  Trả Phí (VNĐ)
                </button>
              </div>

              {/* Custom numeric price input */}
              {pricingMode === 'paid' && (
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      value={priceInput}
                      onChange={(e) => {
                        setPriceInput(e.target.value);
                        setErrorMsg(null);
                      }}
                      placeholder="Nhập giá VNĐ..."
                      className="w-36 sm:w-44 bg-black/40 border border-amber-500/40 rounded-xl pl-3 pr-9 py-1.5 text-xs font-mono font-bold text-amber-200 placeholder-white/35 focus:outline-none focus:border-amber-400"
                    />
                    <span className="absolute right-3 top-1.5 text-[11px] font-bold text-white/45">
                      đ
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-amber-300 font-bold">
                    = {parsedTargetPrice.toLocaleString('vi-VN')} đ
                  </span>
                </div>
              )}
            </div>

            {/* Preset quick price buttons */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] uppercase tracking-wider font-bold text-white/45 mr-1">
                Chọn nhanh:
              </span>
              {PRESET_PRICES.map((preset) => {
                const isActive =
                  (preset === 0 && pricingMode === 'free') ||
                  (preset > 0 && pricingMode === 'paid' && parsedTargetPrice === preset);
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={isSaving}
                    onClick={() => handleSelectPreset(preset)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                      isActive
                        ? preset === 0
                          ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                          : 'bg-amber-500/25 border-amber-400 text-amber-200'
                        : 'bg-white/5 border-white/10 text-white/70 hover:text-white hover:border-white/25'
                    }`}
                  >
                    {preset === 0 ? '0 đ' : `${(preset / 1000).toFixed(0)}k`}
                  </button>
                );
              })}
              {!PRESET_PRICES.includes(defaultSitePrice) && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleSelectPreset(defaultSitePrice)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border bg-purple-500/15 border-purple-500/35 text-[#d69cf9] hover:bg-purple-500/25 cursor-pointer"
                  title="Dùng giá mặc định trong Cài Đặt Web"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{defaultSitePrice.toLocaleString('vi-VN')}đ</span>
                </button>
              )}
            </div>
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
              <p className="text-lg font-extrabold text-white mt-0.5 tabular-nums">
                {counts.total}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setFilterMode('free')}
              className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                filterMode === 'free'
                  ? 'bg-emerald-500/20 border-emerald-400/60 ring-1 ring-emerald-400/30'
                  : 'bg-emerald-500/10 border-emerald-500/25 hover:border-emerald-400/45'
              }`}
            >
              <p className="text-[10px] text-emerald-300 uppercase font-extrabold">Đang Miễn Phí</p>
              <p className="text-lg font-extrabold text-white mt-0.5 tabular-nums">
                {counts.free}
              </p>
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
              <p className="text-[10px] text-amber-300 uppercase font-extrabold">Đang Trả Phí</p>
              <p className="text-lg font-extrabold text-white mt-0.5 tabular-nums">
                {counts.paid}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setFilterMode('diff')}
              className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                filterMode === 'diff'
                  ? 'bg-purple-500/25 border-[#c273ed] ring-1 ring-[#c273ed]/40'
                  : 'bg-purple-500/10 border-purple-500/25 hover:border-purple-400/45'
              }`}
            >
              <p className="text-[10px] text-[#d69cf9] uppercase font-extrabold">Khác Giá Mới</p>
              <p className="text-lg font-extrabold text-white mt-0.5 tabular-nums">
                {counts.diff}
              </p>
            </button>
          </div>

          {/* Search & Quick Select Actions */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="w-4 h-4 text-white/40 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm tên bài hát, ca sĩ, album..."
                className="w-full bg-white/5 border border-white/10 rounded-xl pl-9 pr-8 py-2 text-xs text-white placeholder-white/40 focus:outline-none focus:border-amber-400"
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
                onClick={handleSelectFiltered}
                disabled={filteredSongs.length === 0 || isSaving}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-[11px] font-bold transition-colors disabled:opacity-40 cursor-pointer"
              >
                Chọn đang lọc ({filteredSongs.length})
              </button>
              <button
                type="button"
                onClick={handleSelectDiffSongs}
                disabled={counts.diff === 0 || isSaving}
                className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 text-[11px] font-bold transition-colors disabled:opacity-40 cursor-pointer"
              >
                Chọn bài khác giá mới ({counts.diff})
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
                const curPrice = Math.max(0, Math.round(Number(song.price) || 0));
                const willChange = isSelected && curPrice !== parsedTargetPrice;

                return (
                  <div
                    key={song.id}
                    onClick={() => toggleSong(song.id)}
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer transition-colors hover:bg-white/[0.04] ${
                      isSelected ? 'bg-amber-500/10' : ''
                    }`}
                  >
                    {/* Left: Checkbox + STT + Cover + Info */}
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
                            ? 'bg-amber-500 border-amber-400 text-black'
                            : 'border-white/25 bg-black/30 hover:border-amber-400'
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

                    {/* Right: Current Price & Preview New Price */}
                    <div className="flex items-center justify-end gap-2 pl-7 sm:pl-0 shrink-0 flex-wrap">
                      {curPrice <= 0 ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 text-[10px] font-extrabold">
                          MIỄN PHÍ
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[11px] font-mono font-bold">
                          {curPrice.toLocaleString('vi-VN')} đ
                        </span>
                      )}

                      {willChange && (
                        <>
                          <span className="text-white/35 text-xs">→</span>
                          {parsedTargetPrice <= 0 ? (
                            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/30 text-emerald-200 border border-emerald-400/50 text-[10px] font-extrabold">
                              MIỄN PHÍ
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full bg-amber-500 text-black text-[11px] font-mono font-extrabold shadow">
                              {parsedTargetPrice.toLocaleString('vi-VN')} đ
                            </span>
                          )}
                        </>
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
            Đã chọn <strong className="text-amber-300">{selectedIds.size}</strong> bài hát
            {selectedIds.size > 0 && (
              <span className="text-white/45">
                {' '}
                ({selectedChangingCount} bài sẽ thay đổi sang{' '}
                <strong className="text-white">
                  {parsedTargetPrice <= 0
                    ? 'Miễn phí'
                    : `${parsedTargetPrice.toLocaleString('vi-VN')} đ`}
                </strong>
                )
              </span>
            )}
          </div>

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
              onClick={handleApplyBatchPrice}
              disabled={selectedIds.size === 0 || isSaving}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-extrabold shadow-lg transition-transform active:scale-95 disabled:opacity-45 cursor-pointer"
            >
              {isSaving ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>
                {isSaving
                  ? 'Đang Lưu...'
                  : `Áp Dụng Giá Hàng Loạt (${selectedIds.size} bài)`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
