import React, { useState } from 'react';
import { X, Copy, Check, Share2, Facebook, Send, Link as LinkIcon } from 'lucide-react';
import { useMusic } from '../../context/MusicContext';
import { formatArtistsString } from '../../utils/artistUtils';
import { ArtistNames } from './ArtistNames';
import { useAnimatedData } from '../../hooks/useAnimatedPresence';

export const ShareModal: React.FC = () => {
  const { isShareModalOpen, setIsShareModalOpen, songToShare, theme } = useMusic();
  const [copied, setCopied] = useState(false);

  const { activeData: activeSong, shouldRender, isClosing } = useAnimatedData(
    isShareModalOpen ? songToShare : null,
    220
  );

  if (!shouldRender || !activeSong) return null;

  const handleClose = () => {
    setIsShareModalOpen(false);
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://xuanken.name.vn';
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '';
  const shareUrl = `${origin}${pathname}?song=${encodeURIComponent(activeSong.id)}`;

  const handleCopy = () => {
    try {
      navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch (e) {
      // Fallback
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `XuanKen Music - ${activeSong.title}`,
          text: `Nghe ngay bài hát "${activeSong.title}" của ${formatArtistsString(activeSong.artists)} trên XuanKen Music!`,
          url: shareUrl,
        });
      } catch (e) {}
    } else {
      handleCopy();
    }
  };

  const handleShareFacebook = () => {
    try {
      window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`, '_blank', 'noopener,noreferrer');
    } catch (e) {
      handleCopy();
    }
  };

  const handleShareTelegram = () => {
    try {
      window.open(`https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(`Nghe "${activeSong.title}" trên XuanKen Music`)}`, '_blank', 'noopener,noreferrer');
    } catch (e) {
      handleCopy();
    }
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
        className={`w-full max-w-md border rounded-3xl shadow-2xl overflow-hidden p-5 ${
          isClosing ? 'animate-out zoom-out-95' : 'animate-in zoom-in-95'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-purple-500/20 text-[#c273ed] flex items-center justify-center">
              <Share2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold">Chia Sẻ Bài Hát</h2>
              <p className="text-[11px] text-white/50">Liên kết trực tiếp (Deep Linking)</p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-1.5 rounded-full hover:bg-white/10 text-white/70 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Song Mini Card */}
        <div className="mt-4 p-3 rounded-2xl bg-white/5 border border-white/10 flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl overflow-hidden border border-white/10 shrink-0 bg-zinc-900 flex items-center justify-center">
            {activeSong.coverImage ? (
              <img
                src={activeSong.coverImage}
                alt={activeSong.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center font-bold text-xs text-white/60">XK</div>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-sm font-bold truncate text-white">{activeSong.title}</h3>
            <div className="text-xs text-white/60 truncate">
              <ArtistNames artists={activeSong.artists} interactive={false} badgeClassName="w-3 h-3" linkClassName="text-white/60" />
            </div>
            <span className="text-[10px] text-purple-400 font-semibold">{activeSong.audioFormat} • XuanKen Music</span>
          </div>
        </div>

        {/* Link Input & Copy */}
        <div className="mt-4 space-y-1.5">
          <label className="text-xs font-bold text-white/70">Đường dẫn liên kết trực tiếp</label>
          <div className="flex items-center gap-2">
            <div className="flex-1 flex items-center gap-2 px-3 py-2.5 rounded-xl bg-black/40 border border-white/10 text-xs text-white/80 overflow-hidden">
              <LinkIcon className="w-4 h-4 text-white/40 shrink-0" />
              <input
                type="text"
                readOnly
                value={shareUrl}
                className="w-full bg-transparent focus:outline-none text-[11px] text-purple-300 font-mono truncate"
              />
            </div>
            <button
              onClick={handleCopy}
              className={`px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all shrink-0 shadow-md ${
                copied
                  ? 'bg-emerald-500 text-white'
                  : 'bg-[#9b4de0] hover:bg-[#8539c9] text-white'
              }`}
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'Đã chép' : 'Sao chép'}</span>
            </button>
          </div>
          {copied && (
            <p className="text-[11px] text-emerald-400 font-medium">
              Đã sao chép liên kết vào bộ nhớ tạm! Người nhận mở link sẽ phát bài hát này.
            </p>
          )}
        </div>

        {/* Social Share Buttons */}
        <div className="mt-5 grid grid-cols-3 gap-2">
          <button
            onClick={handleShareFacebook}
            className="py-2.5 px-3 rounded-xl bg-[#1877F2]/20 hover:bg-[#1877F2]/30 border border-[#1877F2]/40 text-[#1877F2] font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
          >
            <Facebook className="w-4 h-4" />
            <span>Facebook</span>
          </button>
          <button
            onClick={handleShareTelegram}
            className="py-2.5 px-3 rounded-xl bg-[#229ED9]/20 hover:bg-[#229ED9]/30 border border-[#229ED9]/40 text-[#229ED9] font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
          >
            <Send className="w-4 h-4" />
            <span>Telegram</span>
          </button>
          <button
            onClick={handleNativeShare}
            className="py-2.5 px-3 rounded-xl bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/40 text-purple-300 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
          >
            <Share2 className="w-4 h-4" />
            <span>Khác</span>
          </button>
        </div>
      </div>
    </div>
  );
};
