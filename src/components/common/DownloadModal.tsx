import React, { useState } from 'react';
import { X, Download, Music2, Sparkles, CheckCircle2, AlertCircle } from 'lucide-react';
import { useMusic } from '../../context/MusicContext';
import { ArtistNames } from './ArtistNames';
import { useAnimatedData } from '../../hooks/useAnimatedPresence';
import { AudioFormat } from '../../types/music';

export const DownloadModal: React.FC = () => {
  const {
    isDownloadModalOpen,
    setIsDownloadModalOpen,
    songToDownload,
    downloadSong,
    theme,
    exclusiveAlbums,
  } = useMusic();

  const [downloadingFormat, setDownloadingFormat] = useState<AudioFormat | null>(null);
  const [downloadMsg, setDownloadMsg] = useState<{ isError: boolean; text: string } | null>(null);

  const { activeData: activeSong, shouldRender, isClosing } = useAnimatedData(
    isDownloadModalOpen ? songToDownload : null,
    220
  );

  if (!shouldRender || !activeSong) return null;

  const isAlbumSong = Boolean(
    activeSong.isAlbumTrack ||
    (exclusiveAlbums && exclusiveAlbums.some((a) => (a.songs || []).some((s) => s.id === activeSong.id))) ||
    (activeSong.album && activeSong.album.toLowerCase().includes('album'))
  );

  const handleDownload = async (format: AudioFormat) => {
    setDownloadingFormat(format);
    setDownloadMsg(null);
    try {
      const res = await downloadSong(activeSong, format);
      if (res.success) {
        setDownloadMsg({ isError: false, text: `Đang tải bài hát ${isAlbumSong ? '128kbps' : `${format}kbps`} về thiết bị!` });
      } else {
        setDownloadMsg({ isError: true, text: `⚠️ ${res.message || 'Lỗi khi tải file nhạc'}` });
      }
    } catch (e: any) {
      setDownloadMsg({ isError: true, text: `❌ Lỗi: ${e?.message || 'Không thể tải bài hát'}` });
    } finally {
      setDownloadingFormat(null);
    }
  };

  const handleClose = () => {
    setIsDownloadModalOpen(false);
    setDownloadMsg(null);
  };

  return (
    <div
      data-theme={theme}
      onClick={handleClose}
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md select-none ${
        isClosing ? 'animate-out fade-out' : 'animate-in fade-in'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-color)',
          color: 'var(--text-primary)',
        }}
        className={`w-full max-w-md border rounded-3xl shadow-2xl overflow-hidden p-6 space-y-5 ${
          isClosing ? 'animate-out zoom-out-95' : 'animate-in zoom-in-95'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Tải Nhạc Về Máy</h2>
              <p className="text-[11px] text-white/50">
                {isAlbumSong ? 'Tải bài hát từ Album Nhạc Hay (128kbps)' : 'Chọn định dạng âm thanh chất lượng cao để tải về'}
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-1 rounded-full hover:bg-white/10 text-white/60 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Song Card */}
        <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-white/5 border border-white/10">
          <div className="w-14 h-14 rounded-xl overflow-hidden shrink-0 border border-white/10 bg-zinc-900 flex items-center justify-center">
            {activeSong.coverImage ? (
              <img
                src={activeSong.coverImage}
                alt={activeSong.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className={`w-full h-full bg-gradient-to-tr ${activeSong.coverGradient || 'from-purple-600 to-indigo-800'} flex items-center justify-center`}>
                <Music2 className="w-6 h-6 text-white/70" />
              </div>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-sm font-bold text-white truncate">{activeSong.title}</h3>
            <div className="text-xs text-white/60 truncate mt-0.5">
              <ArtistNames artists={activeSong.artists} interactive={false} badgeClassName="w-3 h-3" linkClassName="text-white/60" />
            </div>
            <span className="inline-block mt-1 px-2 py-0.5 rounded text-[10px] font-extrabold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
              {isAlbumSong
                ? 'Album Nhạc Hay (128kbps)'
                : (activeSong.price ?? 0) <= 0
                ? 'Miễn phí bản quyền (Full 320kbps)'
                : 'Đã mua bản quyền'}
            </span>
          </div>
        </div>

        {/* Download Options */}
        <div className="space-y-3">
          {isAlbumSong ? (
            /* Album songs only have 128kbps option */
            <button
              onClick={() => handleDownload('128')}
              disabled={downloadingFormat !== null}
              className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-gradient-to-r from-purple-600/30 to-purple-500/10 hover:from-purple-600/50 hover:to-purple-500/20 border border-purple-500/40 text-left transition-all group active:scale-[0.98] disabled:opacity-50 cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1 pr-2">
                <div className="w-10 h-10 rounded-xl bg-purple-500/20 text-purple-300 flex items-center justify-center font-black text-xs shrink-0">
                  128k
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-white group-hover:text-purple-300 transition-colors truncate">
                    Tải Bản MP3 (128kbps)
                  </p>
                  <p className="text-[11px] text-white/50 truncate">Định dạng 128kbps tiêu chuẩn của Album</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#9b4de0] hover:bg-[#8539c9] text-white font-bold text-xs shadow-md shrink-0 whitespace-nowrap">
                <Download className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline whitespace-nowrap">{downloadingFormat === '128' ? 'Đang tải...' : 'Tải 128kbps'}</span>
              </div>
            </button>
          ) : (
            <>
              <button
                onClick={() => handleDownload('128')}
                disabled={downloadingFormat !== null}
                className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-gradient-to-r from-blue-600/30 to-blue-500/10 hover:from-blue-600/50 hover:to-blue-500/20 border border-blue-500/40 text-left transition-all group active:scale-[0.98] disabled:opacity-50 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1 pr-2">
                  <div className="w-10 h-10 rounded-xl bg-blue-500/20 text-blue-300 flex items-center justify-center font-black text-xs shrink-0">
                    128k
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-white group-hover:text-blue-300 transition-colors truncate">
                      Tải Bản MP3 (128kbps)
                    </p>
                    <p className="text-[11px] text-white/50 truncate">Dung lượng nhẹ, tương thích mọi thiết bị di động</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-md shrink-0 whitespace-nowrap">
                  <Download className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline whitespace-nowrap">{downloadingFormat === '128' ? 'Đang tải...' : 'Tải 128kbps'}</span>
                </div>
              </button>

              <button
                onClick={() => handleDownload('320')}
                disabled={downloadingFormat !== null}
                className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-gradient-to-r from-amber-600/30 to-amber-500/10 hover:from-amber-600/50 hover:to-amber-500/20 border border-amber-500/40 text-left transition-all group active:scale-[0.98] disabled:opacity-50 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1 pr-2">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center font-black text-xs shrink-0">
                    320k
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-white group-hover:text-amber-300 transition-colors flex items-center gap-1.5 truncate">
                      <span>Tải Bản MP3 (320kbps)</span>
                      <Sparkles className="w-3 h-3 text-amber-400 shrink-0" />
                    </p>
                    <p className="text-[11px] text-white/50 truncate">Chất lượng cao sắc nét, âm thanh chi tiết</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs shadow-md shrink-0 whitespace-nowrap">
                  <Download className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline whitespace-nowrap">{downloadingFormat === '320' ? 'Đang tải...' : 'Tải 320kbps'}</span>
                </div>
              </button>
            </>
          )}
        </div>

        {/* Feedback message */}
        {downloadMsg && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
              downloadMsg.isError
                ? 'bg-red-500/20 border-red-500/40 text-red-300'
                : 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
            }`}
          >
            {downloadMsg.isError ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{downloadMsg.text}</span>
          </div>
        )}


      </div>
    </div>
  );
};
