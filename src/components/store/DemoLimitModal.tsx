import React, { useState } from 'react';
import { X, Lock, ShoppingCart, Tag } from 'lucide-react';
import { useMusic } from '../../context/MusicContext';
import { Voucher } from '../../types/music';
import { ArtistNames } from '../common/ArtistNames';
import { useAnimatedData } from '../../hooks/useAnimatedPresence';

export const DemoLimitModal: React.FC = () => {
  const {
    currentSong,
    songToBuy,
    isDemoLimitModalOpen,
    setIsDemoLimitModalOpen,
    isBuyModalOpen,
    setIsBuyModalOpen,
    setSongToBuy,
    buySong,
    userBalance,
    setIsTopUpModalOpen,
    applyVoucher,
    theme,
  } = useMusic();

  const [couponCode, setCouponCode] = useState('');
  const [appliedVoucher, setAppliedVoucher] = useState<Voucher | null>(null);
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [voucherMsg, setVoucherMsg] = useState<{ isError: boolean; text: string } | null>(null);

  const targetSong = songToBuy || currentSong;
  const isOpen = (isDemoLimitModalOpen || isBuyModalOpen) && !!targetSong;

  const { activeData: activeSong, shouldRender, isClosing } = useAnimatedData(
    isOpen ? targetSong : null,
    220
  );

  if (!shouldRender || !activeSong) return null;

  const rawPrice = typeof activeSong.price === 'number' ? activeSong.price : Number(activeSong.price);
  const originalPrice = Number.isFinite(rawPrice) ? Math.max(0, rawPrice) : 20000;
  const finalPrice = Math.max(0, originalPrice - discountAmount);

  const handleApplyCoupon = (codeToApply?: string) => {
    const code = (codeToApply || couponCode).trim().toUpperCase();
    if (!code) {
      setVoucherMsg({ isError: true, text: 'Vui lòng nhập mã giảm giá!' });
      return;
    }

    const result = applyVoucher(code, originalPrice);
    if (result.success && result.voucher) {
      setAppliedVoucher(result.voucher);
      setDiscountAmount(result.discountAmount);
      setVoucherMsg({ isError: false, text: result.message });
    } else {
      setAppliedVoucher(null);
      setDiscountAmount(0);
      setVoucherMsg({ isError: true, text: result.message });
    }
  };

  const handleClose = () => {
    setIsDemoLimitModalOpen(false);
    setIsBuyModalOpen(false);
    setSongToBuy(null);
    setCouponCode('');
    setAppliedVoucher(null);
    setDiscountAmount(0);
    setVoucherMsg(null);
  };

  const handleBuy = () => {
    if (userBalance < finalPrice) {
      handleClose();
      setIsTopUpModalOpen(true);
      return;
    }

    const result = buySong(activeSong, finalPrice, appliedVoucher?.code);
    if (result.success) {
      handleClose();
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
        className={`w-full max-w-md border rounded-3xl shadow-2xl overflow-hidden p-6 max-h-[92vh] flex flex-col ${
          isClosing ? 'animate-out zoom-out-95' : 'animate-in zoom-in-95'
        }`}
      >
        {/* Header with Close */}
        <div className="flex items-center justify-between pb-3 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-amber-500 to-rose-600 flex items-center justify-center text-white shadow-md">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                {isDemoLimitModalOpen ? 'Hết Thời Gian Nghe Thử 60s' : 'Mua Bản Quyền Bài Hát'}
              </h2>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-1 rounded-full hover:bg-white/10 text-white/60 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto space-y-4 mt-4 flex-1 pr-1">
          {/* Song Info */}
          <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-white/5 border border-white/10">
            <div className={`relative w-14 h-14 rounded-xl overflow-hidden bg-gradient-to-tr ${activeSong.coverGradient || 'from-purple-600 to-indigo-800'} border border-white/10 flex items-center justify-center shrink-0`}>
              {activeSong.coverImage ? (
                <img
                  src={activeSong.coverImage}
                  alt={activeSong.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="font-black text-sm text-white/70">{activeSong.audioFormat === '320' ? '320k' : '128k'}</span>
              )}
            </div>
            <div className="truncate flex-1 min-w-0">
              <h3 className="text-sm font-bold text-white truncate">{activeSong.title}</h3>
              <div className="text-xs text-white/60 truncate mt-0.5">
                <ArtistNames artists={activeSong.artists} interactive={false} badgeClassName="w-3 h-3" linkClassName="text-white/60" />
              </div>
              <span className="inline-block mt-1 px-2 py-0.5 rounded text-[10px] font-extrabold bg-[#9b4de0]/20 text-[#c273ed] border border-[#9b4de0]/40">
                Định dạng MP3 {activeSong.audioFormat === '320' ? '320kbps' : '128kbps'} Full
              </span>
            </div>
          </div>

          {/* Coupon / Voucher Section (Transferred from BuySongModal as requested) */}
          <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-white">
              <Tag className="w-3.5 h-3.5 text-amber-400" />
              <span>Mã Giảm Giá (Voucher)</span>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                placeholder="Nhập mã giảm giá"
                className="flex-1 bg-black/40 border border-white/15 rounded-xl px-3 py-2 text-xs text-white font-mono uppercase focus:outline-none focus:border-[#9b4de0]"
              />
              <button
                type="button"
                onClick={() => handleApplyCoupon()}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 active:scale-95 text-black font-bold text-xs transition-all shadow-md shrink-0 cursor-pointer"
              >
                Áp Dụng
              </button>
            </div>

            {voucherMsg && (
              <p className={`text-[11px] font-semibold ${voucherMsg.isError ? 'text-red-400' : 'text-emerald-400'}`}>
                {voucherMsg.text}
              </p>
            )}
          </div>

          {/* Price Breakdown */}
          <div className="space-y-1.5 text-xs p-3.5 rounded-2xl bg-black/30 border border-white/5">
            <div className="flex justify-between py-1 border-b border-white/5 text-white/70">
              <span>Đơn giá gốc</span>
              <span className="font-bold text-white">{originalPrice.toLocaleString('vi-VN')} đ</span>
            </div>

            {discountAmount > 0 && (
              <div className="flex justify-between py-1 border-b border-white/5 text-emerald-400 font-bold">
                <span>
                  Giảm giá voucher ({appliedVoucher?.discountType === 'percent' ? `${appliedVoucher.discountValue}%` : `${appliedVoucher?.discountValue?.toLocaleString('vi-VN')} đ`})
                </span>
                <span>- {discountAmount.toLocaleString('vi-VN')} đ</span>
              </div>
            )}

            <div className="flex justify-between py-1 text-white/70">
              <span>Số dư ví hiện có</span>
              <span className={`font-bold ${userBalance >= finalPrice ? 'text-amber-400' : 'text-red-400'}`}>
                {(userBalance || 0).toLocaleString('vi-VN')} đ
              </span>
            </div>

            <div className="flex justify-between pt-2 border-t border-white/10 text-sm font-black text-white">
              <span>Tổng thanh toán</span>
              <span className="text-emerald-400 text-base">{finalPrice.toLocaleString('vi-VN')} đ</span>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-3 pt-4 border-t border-white/10 shrink-0">
          <button
            type="button"
            onClick={handleClose}
            className="flex-1 py-2.5 px-4 rounded-xl border border-white/10 text-white/70 hover:text-white hover:bg-white/5 font-semibold text-xs transition-colors"
          >
            Để sau
          </button>
          <button
            type="button"
            onClick={handleBuy}
            style={{ backgroundColor: 'var(--color-accent)' }}
            className="flex-1 py-2.5 px-4 rounded-xl text-white font-bold text-xs shadow-lg transition-transform active:scale-95 flex items-center justify-center gap-2 cursor-pointer hover:opacity-90"
          >
            <ShoppingCart className="w-4 h-4" />
            <span>Thanh Toán ({finalPrice.toLocaleString('vi-VN')} đ)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
