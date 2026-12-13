import React, { useState } from 'react';
import {
  ShoppingBag,
  Download,
  CheckCircle,
  Play,
  Pause,
  Music,
  FileText,
  ShoppingCart,
} from 'lucide-react';
import { useMusic } from '../../context/MusicContext';
import { ArtistNames } from '../common/ArtistNames';
import { useInfinitePagination } from '../../hooks/useInfinitePagination';
import { InfiniteListFooter } from '../common/InfiniteListFooter';

export const StorePageView: React.FC = () => {
  const {
    songs,
    currentSong,
    isPlaying,
    playSong,
    togglePlay,
    setSongToBuy,
    setIsDemoLimitModalOpen,
    setSelectedLrcSong,
    isSongPurchased,
    openDownloadModal,
  } = useMusic();

  const [activeTab, setActiveTab] = useState<'catalog' | 'owned'>('catalog');
  const [pricingFilter, setPricingFilter] = useState<'all' | 'paid' | 'free'>('all');

  const isFreeSong = (song: { price?: number; isAlbumTrack?: boolean }) =>
    !song.isAlbumTrack && (song.price ?? 0) <= 0;

  const freeSongs = songs.filter((s) => isFreeSong(s));
  const paidSongs = songs.filter((s) => !isFreeSong(s));
  const ownedSongs = paidSongs.filter((s) => isSongPurchased(s.id));

  const rawList =
    activeTab === 'owned'
      ? ownedSongs
      : pricingFilter === 'free'
      ? freeSongs
      : pricingFilter === 'paid'
      ? paidSongs
      : songs;

  // Sort alphabetically A -> Z by song title
  const sortedSongs = [...rawList].sort((a, b) =>
    a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' })
  );

  const {
    visibleItems: visibleSongs,
    visibleCount,
    totalItems,
    loadedPages,
    totalPages,
    hasMore,
    nextBatchSize,
    loadMore,
    sentinelRef,
  } = useInfinitePagination(sortedSongs, { pageSize: 10, resetKey: `store-${activeTab}-${pricingFilter}` });

  return (
    <div className="space-y-6 pb-20 select-none">

      {/* Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
        <div className="flex items-center p-1 bg-black/30 rounded-2xl border border-white/[0.08] gap-1 w-fit">
          <button
            onClick={() => setActiveTab('catalog')}
            style={activeTab === 'catalog' ? { backgroundColor: 'var(--color-accent)' } : undefined}
            className={`px-4 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'catalog'
                ? 'text-white shadow'
                : 'text-white/60 hover:text-white'
            }`}
          >
            Tất Cả Bài Hát ({songs.length})
          </button>
          <button
            onClick={() => setActiveTab('owned')}
            style={activeTab === 'owned' ? { backgroundColor: 'var(--color-accent)' } : undefined}
            className={`px-4 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'owned'
                ? 'text-white shadow'
                : 'text-white/60 hover:text-white'
            }`}
          >
            Bài Hát Đã Mua ({ownedSongs.length})
          </button>
        </div>

        {activeTab === 'catalog' && (
          <div className="flex items-center p-1 bg-black/30 rounded-2xl border border-white/[0.08] gap-1 w-fit text-xs">
            <button
              onClick={() => setPricingFilter('all')}
              className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                pricingFilter === 'all'
                  ? 'bg-white/15 text-white shadow'
                  : 'text-white/55 hover:text-white'
              }`}
            >
              Tất cả ({songs.length})
            </button>
            <button
              onClick={() => setPricingFilter('paid')}
              className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                pricingFilter === 'paid'
                  ? 'bg-amber-500 text-black shadow'
                  : 'text-amber-300/80 hover:text-amber-300 hover:bg-amber-500/10'
              }`}
            >
              Trả phí ({paidSongs.length})
            </button>
            <button
              onClick={() => setPricingFilter('free')}
              className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                pricingFilter === 'free'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-emerald-300/80 hover:text-emerald-300 hover:bg-emerald-500/10'
              }`}
            >
              Miễn phí ({freeSongs.length})
            </button>
          </div>
        )}
      </div>

      {/* List / Table View */}
      {visibleSongs.length === 0 ? (
        <div className="py-16 text-center rounded-2xl glass-panel">
          <ShoppingBag className="w-12 h-12 text-white/30 mx-auto mb-2" />
          <h3 className="text-base font-bold text-white">Chưa Có Bài Hát Nào Trong Cửa Hàng</h3>
          <p className="text-xs text-white/50 mt-1">Dữ liệu demo đã được xóa. Quản trị viên có thể thêm bài hát tại trang Admin.</p>
        </div>
      ) : (
        <div className="glass-panel rounded-2xl overflow-hidden transition-colors duration-200">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] bg-white/[0.03] text-[11px] font-bold text-white/55 uppercase tracking-wider">
                  <th className="py-3.5 px-4 text-center w-14 whitespace-nowrap">STT</th>
                  <th className="py-3.5 px-4 min-w-[220px] whitespace-nowrap">BÀI HÁT</th>
                  <th className="py-3.5 px-4 min-w-[160px] whitespace-nowrap">CA SỸ</th>
                  <th className="py-3.5 px-4 text-center whitespace-nowrap min-w-[80px]">LRC</th>
                  <th className="py-3.5 px-4 text-center whitespace-nowrap min-w-[105px]">ĐỊNH DẠNG</th>
                  <th className="py-3.5 px-4 text-center whitespace-nowrap min-w-[140px]">GIÁ BẢN QUYỀN</th>
                  <th className="py-3.5 px-4 text-center whitespace-nowrap min-w-[100px]">MUA</th>
                  <th className="py-3.5 px-4 text-center whitespace-nowrap min-w-[100px]">TẢI VỀ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] text-sm">
                {visibleSongs.map((song, index) => {
                  const isFree = isFreeSong(song);
                  const isPurchased = !isFree && isSongPurchased(song.id);
                  const hasDownloadAccess = isFree || isPurchased;
                  const isCurrent = currentSong?.id === song.id;
                  const isCurrentPlaying = isCurrent && isPlaying;
                  const globalIdx = index;

                  return (
                    <tr
                      key={song.id}
                      onClick={() => {
                        if (isCurrent) togglePlay();
                        else playSong(song);
                      }}
                      style={
                        isCurrent
                          ? { backgroundColor: 'color-mix(in srgb, var(--color-accent) 16%, transparent)' }
                          : undefined
                      }
                      className={`cursor-pointer transition-colors group ${
                        isCurrent ? '' : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      {/* STT */}
                      <td className="w-14 py-3.5 px-3 text-center text-xs font-bold text-white/50 group-hover:text-white font-mono tabular-nums">
                        <div className="relative w-7 h-7 mx-auto flex items-center justify-center">
                          {isCurrentPlaying ? (
                            <div className="w-7 h-7 rounded-full accent-glow-btn text-white flex items-center justify-center shadow">
                              <Pause className="w-3.5 h-3.5 fill-current" />
                            </div>
                          ) : (
                            <>
                              <span className="tabular-nums transition-opacity group-hover:opacity-0">{globalIdx + 1}</span>
                              <div className="absolute inset-0 flex w-7 h-7 rounded-full bg-white text-slate-900 items-center justify-center shadow opacity-0 group-hover:opacity-100 pointer-events-none group-hover:pointer-events-auto transition-opacity">
                                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                              </div>
                            </>
                          )}
                        </div>
                      </td>

                      {/* Bài hát */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3.5">
                          <div className="relative w-11 h-11 rounded-lg overflow-hidden shrink-0 shadow-md border border-white/10 bg-zinc-900 flex items-center justify-center">
                            {song.coverImage ? (
                              <img
                                src={song.coverImage}
                                alt={song.title}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Music className="w-5 h-5 text-white/70" />
                            )}
                          </div>
                          <div className="truncate">
                            <p
                              style={isCurrent ? { color: 'var(--color-accent)' } : undefined}
                              className={`font-bold truncate ${
                                isCurrent ? '' : 'text-white'
                              }`}
                            >
                              {song.title}
                            </p>
                            <p className="text-[11px] text-white/45 truncate mt-0.5">
                              Album: {song.album || 'XuanKen Official'}
                            </p>
                          </div>
                        </div>
                      </td>

                      {/* Ca sỹ */}
                      <td className="py-3.5 px-4 font-medium text-white/75 truncate">
                        <ArtistNames artists={song.artists} linkClassName="text-white/75 hover:text-white" />
                      </td>

                      {/* LRC */}
                      <td
                        className="py-3.5 px-4 text-center"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedLrcSong(song);
                        }}
                      >
                        <button
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] border border-white/[0.12] hover:bg-white/[0.14] text-white/85 hover:text-white text-xs font-semibold transition-colors cursor-pointer"
                          title="Bấm để xem và tải file lời (.lrc)"
                        >
                          <FileText className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                          <span>LRC</span>
                        </button>
                      </td>

                      {/* Định dạng */}
                      <td className="py-3.5 px-4 text-center">
                        <span
                          className={`inline-block px-2.5 py-1 rounded-md text-xs font-black tracking-wider font-mono ${
                            song.audioFormat === '320'
                              ? 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
                              : 'bg-sky-500/15 text-sky-300 border border-sky-500/35'
                          }`}
                        >
                          {song.audioFormat === '320' ? '320kbps' : '128kbps'}
                        </span>
                      </td>

                      {/* Giá bản quyền */}
                      <td className="py-3.5 px-4 text-center font-mono font-bold whitespace-nowrap tabular-nums">
                        {isFree ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 text-[11px] font-bold font-sans">
                            Miễn phí · 0 đ
                          </span>
                        ) : (
                          <span className="whitespace-nowrap text-amber-300">
                            {(song.price ?? 20000).toLocaleString('vi-VN')}&nbsp;đ
                          </span>
                        )}
                      </td>

                      {/* MUA */}
                      <td className="py-3.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                        {isFree ? (
                          <span className="px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 font-bold text-xs inline-flex items-center gap-1 shadow-sm">
                            <CheckCircle className="w-3.5 h-3.5" />
                            <span>Miễn phí</span>
                          </span>
                        ) : isPurchased ? (
                          <span className="px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 font-bold text-xs inline-flex items-center gap-1 shadow-sm">
                            <CheckCircle className="w-3.5 h-3.5" />
                            <span>Đã mua</span>
                          </span>
                        ) : (
                          <button
                            onClick={() => {
                              setSongToBuy(song);
                              setIsDemoLimitModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl accent-glow-btn text-white text-xs font-bold transition-all active:scale-95 cursor-pointer"
                          >
                            <ShoppingCart className="w-3.5 h-3.5" />
                            <span>Mua Ngay</span>
                          </button>
                        )}
                      </td>

                      {/* TẢI VỀ */}
                      <td className="py-3.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                        {hasDownloadAccess ? (
                          <button
                            onClick={() => openDownloadModal(song)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow transition-colors active:scale-95 cursor-pointer"
                            title="Tải bài hát (128kbps hoặc 320kbps)"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Tải về</span>
                          </button>
                        ) : (
                          <span className="text-white/30 text-xs font-mono">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <InfiniteListFooter
            sentinelRef={sentinelRef}
            visibleCount={visibleCount}
            totalItems={totalItems}
            loadedPages={loadedPages}
            totalPages={totalPages}
            hasMore={hasMore}
            nextBatchSize={nextBatchSize}
            onLoadMore={loadMore}
            itemLabel="bài hát"
          />
        </div>
      )}
    </div>
  );
};
