import React, { useState } from 'react';
import {
  X,
  CalendarCheck,
  Gift,
  Flame,
  Sparkles,
  CheckCircle2,
  Wallet,
  Calendar,
  LogIn,
  PartyPopper,
  Coins,
  AlertCircle,
  CloudCheck,
} from 'lucide-react';
import { useMusic } from '../../context/MusicContext';
import { useAnimatedPresence } from '../../hooks/useAnimatedPresence';
import {
  calculateDailyCheckInReward,
  getUpcomingHolidays,
  getVietnamDateParts,
} from '../../utils/vietnamHolidays';

export const DailyCheckInModal: React.FC = () => {
  const {
    isDailyCheckInModalOpen,
    setIsDailyCheckInModalOpen,
    currentUser,
    setIsLoginModalOpen,
    userBalance,
    dailyCheckInState,
    hasCheckedInToday,
    isClaimingCheckIn,
    todayCheckInPreview,
    nextStreakIfClaimToday,
    claimDailyCheckIn,
    siteSettings,
    theme,
  } = useMusic();

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const { shouldRender, isClosing } = useAnimatedPresence(isDailyCheckInModalOpen, 220);

  if (!shouldRender) return null;

  const now = new Date();
  const vnToday = getVietnamDateParts(now);
  const baseRewardSetting = siteSettings?.dailyCheckInReward ?? 10000;
  const holidayBonusSetting = siteSettings?.holidayCheckInBonus ?? 10000;
  const upcomingHolidays = getUpcomingHolidays(now, 120, 4, {
    holidayBonus: holidayBonusSetting,
  });

  // 7-day cycle progress (1..7)
  const completedInCycle = hasCheckedInToday
    ? ((Math.max(1, dailyCheckInState.streak) - 1) % 7) + 1
    : dailyCheckInState.lastCheckInDate && nextStreakIfClaimToday > 1
    ? (nextStreakIfClaimToday - 1) % 7
    : 0;
  const activeDayStep = hasCheckedInToday ? completedInCycle : completedInCycle + 1;

  const handleClose = () => {
    setFeedback(null);
    setIsDailyCheckInModalOpen(false);
  };

  const handleClaim = async () => {
    setFeedback(null);
    const res = await claimDailyCheckIn();
    if (res.success) {
      setFeedback({ type: 'success', text: res.message });
    } else {
      setFeedback({ type: 'error', text: res.message });
    }
  };

  return (
    <div
      data-theme={theme}
      onClick={handleClose}
      className={`fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md select-none ${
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
        className={`w-full max-w-xl border rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] ${
          isClosing ? 'animate-out zoom-out-95' : 'animate-in zoom-in-95'
        }`}
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between bg-gradient-to-r from-amber-500/15 via-purple-600/15 to-transparent shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-amber-500 to-rose-500 flex items-center justify-center text-white shadow-lg shrink-0">
              <CalendarCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold font-display tracking-tight truncate">
                Điểm Danh Hằng Ngày
              </h2>
              <p className="text-[11px] text-white/60 flex items-center gap-1.5 flex-wrap">
                <span>
                  Hôm nay: <span className="text-white font-semibold">{vnToday.displayDate}</span> ·{' '}
                  <span className="text-amber-300 font-semibold">{todayCheckInPreview.holiday.lunarLabel}</span>
                </span>
                {currentUser && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/25 text-[9.5px] font-bold text-emerald-300">
                    <CloudCheck className="w-3 h-3" />
                    Đồng bộ Firebase
                  </span>
                )}
              </p>
            </div>
          </div>

          <button
            onClick={handleClose}
            className="p-1.5 rounded-full hover:bg-white/10 text-white/60 hover:text-white transition-colors cursor-pointer"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {/* Top Stats Strip */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white/50">
                <Wallet className="w-3.5 h-3.5 text-emerald-400" />
                <span>Số dư ví</span>
              </div>
              <p className="text-sm sm:text-base font-black font-mono text-emerald-400 mt-1 tabular-nums truncate">
                {(userBalance || 0).toLocaleString('vi-VN')}đ
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white/50">
                <Flame className="w-3.5 h-3.5 text-amber-400" />
                <span>Chuỗi liên tiếp</span>
              </div>
              <p className="text-sm sm:text-base font-black font-mono text-amber-300 mt-1 tabular-nums">
                {dailyCheckInState.streak || 0} ngày
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white/50">
                <Coins className="w-3.5 h-3.5 text-purple-300" />
                <span>Đã nhận</span>
              </div>
              <p className="text-sm sm:text-base font-black font-mono text-purple-300 mt-1 tabular-nums truncate">
                {(dailyCheckInState.totalEarned || 0).toLocaleString('vi-VN')}đ
              </p>
            </div>
          </div>

          {/* Holiday Highlight Banner (only when today IS a holiday) */}
          {todayCheckInPreview.holiday.isHoliday && todayCheckInPreview.holiday.name && (
            <div className="p-3.5 rounded-2xl bg-gradient-to-r from-amber-500/20 via-rose-500/20 to-purple-500/20 border border-amber-400/40 flex items-start gap-3 shadow-lg">
              <div className="w-9 h-9 rounded-xl bg-amber-500/25 text-amber-300 flex items-center justify-center shrink-0">
                <PartyPopper className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-extrabold text-amber-300 uppercase tracking-wide">
                    {todayCheckInPreview.holiday.isMajorHoliday ? 'Đại Lễ Đặc Biệt (x2 Thưởng Lễ)' : 'Ưu Đãi Ngày Lễ'}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-rose-500/25 text-rose-200 border border-rose-400/30 text-[10px] font-bold font-mono">
                    +{todayCheckInPreview.holidayBonus.toLocaleString('vi-VN')}đ
                  </span>
                </div>
                <p className="text-sm font-bold text-white mt-0.5">
                  Hôm nay là {todayCheckInPreview.holiday.name}!
                </p>
                <p className="text-[11px] text-white/75 mt-0.5">
                  Tiền điểm danh hôm nay được cộng thêm thưởng lễ trực tiếp vào ví của bạn.
                </p>
              </div>
            </div>
          )}

          {/* Today Reward Breakdown Card */}
          <div className="p-4 rounded-2xl bg-black/30 border border-white/10 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-white/60 flex items-center gap-1.5">
                <Gift className="w-4 h-4 text-amber-400" />
                <span>Phần Thưởng Hôm Nay (Ngày thứ {nextStreakIfClaimToday})</span>
              </span>
              <span className="text-lg font-black font-mono text-emerald-400 tabular-nums">
                +{todayCheckInPreview.totalAmount.toLocaleString('vi-VN')}đ
              </span>
            </div>

            <div className="space-y-1.5 text-xs pt-2 border-t border-white/10">
              <div className="flex items-center justify-between text-white/75">
                <span>Tiền điểm danh cơ bản</span>
                <span className="font-mono font-bold text-white tabular-nums">
                  +{todayCheckInPreview.baseAmount.toLocaleString('vi-VN')}đ
                </span>
              </div>
              <div className="flex items-center justify-between text-white/75">
                <span>
                  Thưởng chuỗi liên tiếp (Ngày {nextStreakIfClaimToday}
                  {nextStreakIfClaimToday % 7 === 0 ? ' • Mốc 7 ngày' : ''})
                </span>
                <span className="font-mono font-bold text-amber-300 tabular-nums">
                  +{todayCheckInPreview.streakBonus.toLocaleString('vi-VN')}đ
                </span>
              </div>
              <div className="flex items-center justify-between text-white/75">
                <span>
                  Thưởng ngày lễ{' '}
                  {todayCheckInPreview.holiday.isHoliday && todayCheckInPreview.holiday.name
                    ? `(${todayCheckInPreview.holiday.name})`
                    : '(Ngày thường)'}
                </span>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    todayCheckInPreview.holidayBonus > 0 ? 'text-rose-400' : 'text-white/40'
                  }`}
                >
                  +{todayCheckInPreview.holidayBonus.toLocaleString('vi-VN')}đ
                </span>
              </div>
            </div>
          </div>

          {/* 7-Day Streak Milestone Track */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-white/70 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                <span>Lộ Trình Chuỗi 7 Ngày</span>
              </h3>
              <span className="text-[10px] text-white/50">Điểm danh liên tục mỗi ngày để tăng thưởng</span>
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {[1, 2, 3, 4, 5, 6, 7].map((dayNum) => {
                const isClaimedStep = dayNum <= completedInCycle;
                const isTodayStep = !hasCheckedInToday && dayNum === activeDayStep;
                const sampleBreakdown = calculateDailyCheckInReward(now, dayNum, {
                  baseReward: baseRewardSetting,
                  holidayBonus: isTodayStep ? holidayBonusSetting : 0,
                });
                const displayK = Math.round(
                  (isTodayStep ? todayCheckInPreview.totalAmount : sampleBreakdown.baseAmount + sampleBreakdown.streakBonus) / 1000
                );

                return (
                  <div
                    key={dayNum}
                    className={`p-2 rounded-xl border text-center flex flex-col items-center justify-between gap-1 transition-all ${
                      isClaimedStep
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                        : isTodayStep
                        ? 'bg-amber-500/20 border-amber-400 ring-1 ring-amber-400/60 text-white shadow-md'
                        : 'bg-white/[0.03] border-white/10 text-white/55'
                    }`}
                  >
                    <span className="text-[9px] font-bold uppercase">
                      {dayNum === 7 ? 'N7 ★' : `N${dayNum}`}
                    </span>
                    {isClaimedStep ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <Gift
                        className={`w-4 h-4 ${
                          isTodayStep ? 'text-amber-300' : dayNum === 7 ? 'text-rose-400' : 'text-white/40'
                        }`}
                      />
                    )}
                    <span className="text-[10px] font-black font-mono tabular-nums">
                      +{displayK}K
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Feedback Alert */}
          {feedback && (
            <div
              className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                  : 'bg-red-500/20 border-red-500/40 text-red-300'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Primary Action Button */}
          {!currentUser ? (
            <button
              onClick={() => {
                handleClose();
                setIsLoginModalOpen(true);
              }}
              className="w-full py-3 px-4 rounded-2xl accent-glow-btn text-white font-bold text-sm flex items-center justify-center gap-2 transition-transform active:scale-98 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>Đăng Nhập Để Điểm Danh Nhận Tiền</span>
            </button>
          ) : hasCheckedInToday ? (
            <button
              disabled
              className="w-full py-3 px-4 rounded-2xl bg-emerald-600/25 border border-emerald-500/40 text-emerald-300 font-bold text-sm flex items-center justify-center gap-2 cursor-default"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>Đã Điểm Danh Hôm Nay • Quay Lại Ngày Mai Nhé!</span>
            </button>
          ) : (
            <button
              onClick={handleClaim}
              disabled={isClaimingCheckIn}
              className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-amber-500 to-rose-500 hover:from-amber-400 hover:to-rose-400 text-white font-extrabold text-sm shadow-lg shadow-amber-500/25 flex items-center justify-center gap-2 transition-all active:scale-98 disabled:opacity-60 cursor-pointer"
            >
              <CalendarCheck className="w-4 h-4" />
              <span>
                {isClaimingCheckIn
                  ? 'Đang Cộng Tiền Vào Ví...'
                  : `Điểm Danh Nhận +${todayCheckInPreview.totalAmount.toLocaleString('vi-VN')}đ`}
              </span>
            </button>
          )}

          {/* Upcoming Vietnamese Holidays */}
          {upcomingHolidays.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-white/70 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-rose-400" />
                <span>Ngày Lễ Sắp Tới (Thưởng Điểm Danh Cao Hơn)</span>
              </h4>
              <div className="space-y-1.5">
                {upcomingHolidays.map((h) => (
                  <div
                    key={`${h.dateKey}-${h.name}`}
                    className="flex items-center justify-between gap-2 text-xs py-1.5 px-2.5 rounded-xl bg-black/25 border border-white/5"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">
                        {h.name}
                        {h.isMajor && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded text-[9px] bg-amber-500/25 text-amber-300 font-extrabold">
                            ĐẠI LỄ x2
                          </span>
                        )}
                      </p>
                      <p className="text-[10px] text-white/50">
                        {h.displayDate} ({h.lunarLabel}) ·{' '}
                        {h.daysUntil === 0 ? 'Hôm nay' : `Còn ${h.daysUntil} ngày`}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-amber-300 shrink-0 tabular-nums">
                      +{h.bonusAmount.toLocaleString('vi-VN')}đ
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recent Check-In History */}
          {dailyCheckInState.history && dailyCheckInState.history.length > 0 && (
            <div className="space-y-1.5">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-white/60">
                Lịch Sử Điểm Danh Gần Đây
              </h4>
              <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                {dailyCheckInState.history.slice(0, 7).map((item) => (
                  <div
                    key={item.dateKey}
                    className="flex items-center justify-between text-[11px] px-3 py-2 rounded-xl bg-white/[0.03] border border-white/5"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-white">{item.dateKey}</span>
                      <span className="text-white/45 ml-1.5">• Chuỗi {item.streak}</span>
                      {item.isHoliday && item.holidayName && (
                        <span className="ml-1.5 text-amber-300 font-semibold">
                          ({item.holidayName})
                        </span>
                      )}
                    </div>
                    <span className="font-mono font-bold text-emerald-400 shrink-0 tabular-nums">
                      +{item.totalAmount.toLocaleString('vi-VN')}đ
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
