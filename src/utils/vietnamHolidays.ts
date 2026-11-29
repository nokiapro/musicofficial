// Vietnamese Solar + Lunar Calendar & Holiday Bonus Calculator (Asia/Ho_Chi_Minh, UTC+7)
// Lunar conversion follows Ho Ngoc Duc's standard Vietnamese astronomical algorithm (1900-2100).

export interface VietnamDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  dayOfWeek: number; // 0 = Sunday .. 6 = Saturday
  dateKey: string; // YYYY-MM-DD
  displayDate: string; // DD/MM/YYYY
}

export interface HolidayInfo {
  isHoliday: boolean;
  isMajorHoliday: boolean;
  bonusTier: 'none' | 'standard' | 'major';
  name: string | null;
  lunarDay: number;
  lunarMonth: number;
  lunarYear: number;
  isLunarLeap: boolean;
  lunarLabel: string;
}

export interface CheckInRewardBreakdown {
  baseAmount: number;
  streakBonus: number;
  holidayBonus: number;
  totalAmount: number;
  holiday: HolidayInfo;
}

export function getVietnamDateParts(inputDate: Date = new Date()): VietnamDateParts {
  // Shift to UTC+7 (Vietnam Standard Time) reliably regardless of client local timezone
  const utcMs = inputDate.getTime() + inputDate.getTimezoneOffset() * 60000;
  const vnDate = new Date(utcMs + 7 * 3600 * 1000);
  const year = vnDate.getFullYear();
  const month = vnDate.getMonth() + 1;
  const day = vnDate.getDate();
  const dayOfWeek = vnDate.getDay();
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return {
    year,
    month,
    day,
    dayOfWeek,
    dateKey: `${year}-${mm}-${dd}`,
    displayDate: `${dd}/${mm}/${year}`,
  };
}

export function getYesterdayVietnamKey(inputDate: Date = new Date()): string {
  const prev = new Date(inputDate.getTime() - 24 * 3600 * 1000);
  return getVietnamDateParts(prev).dateKey;
}

// =========================================================================
// Vietnamese Lunar Calendar Converter (Ho Ngoc Duc algorithm, UTC+7)
// =========================================================================
function jdFromDate(dd: number, mm: number, yy: number): number {
  const a = Math.floor((14 - mm) / 12);
  const y = yy + 4800 - a;
  const m = mm + 12 * a - 3;
  let jd =
    dd +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045;
  if (jd < 2299161) {
    jd = dd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - 32083;
  }
  return jd;
}

function newMoon(k: number): number {
  const T = k / 1236.85;
  const T2 = T * T;
  const T3 = T2 * T;
  const dr = Math.PI / 180;
  let Jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
  Jd1 = Jd1 + 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
  const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
  const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
  const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
  let C1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M);
  C1 = C1 - 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr);
  C1 = C1 - 0.0004 * Math.sin(dr * 3 * Mpr);
  C1 = C1 + 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr));
  C1 = C1 - 0.0074 * Math.sin(dr * (M - Mpr)) + 0.0004 * Math.sin(dr * (2 * F + M));
  C1 = C1 - 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr));
  C1 = C1 + 0.001 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M));
  const deltat =
    T < -11
      ? 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3
      : -0.000278 + 0.000265 * T + 0.000262 * T2;
  return Jd1 + C1 - deltat;
}

function getNewMoonDay(k: number, timeZone: number): number {
  return Math.floor(newMoon(k) + 0.5 + timeZone / 24);
}

function sunLongitude(jdn: number): number {
  const T = (jdn - 2451545.0) / 36525;
  const T2 = T * T;
  const dr = Math.PI / 180;
  const M = 357.5291 + 35999.0503 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
  const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
  let DL = (1.9146 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M);
  DL = DL + (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.00029 * Math.sin(dr * 3 * M);
  let L = (L0 + DL) * dr;
  L = L - Math.PI * 2 * Math.floor(L / (Math.PI * 2));
  return L;
}

function getSunLongitude(dayNumber: number, timeZone: number): number {
  return Math.floor((sunLongitude(dayNumber - 0.5 - timeZone / 24) / Math.PI) * 6);
}

function getLunarMonth11(yy: number, timeZone: number): number {
  const off = jdFromDate(31, 12, yy) - 2415021;
  const k = Math.floor(off / 29.530588853);
  let nm = getNewMoonDay(k, timeZone);
  const sunLong = getSunLongitude(nm, timeZone);
  if (sunLong >= 9) {
    nm = getNewMoonDay(k - 1, timeZone);
  }
  return nm;
}

function getLeapMonthOffset(a11: number, timeZone: number): number {
  const k = Math.floor((a11 - 2415021.076998695) / 29.530588853 + 0.5);
  let last = 0;
  let i = 1;
  let arc = getSunLongitude(getNewMoonDay(k + i, timeZone), timeZone);
  do {
    last = arc;
    i++;
    arc = getSunLongitude(getNewMoonDay(k + i, timeZone), timeZone);
  } while (arc !== last && i < 14);
  return i - 1;
}

export function solarToLunar(
  dd: number,
  mm: number,
  yy: number,
  timeZone = 7
): { lunarDay: number; lunarMonth: number; lunarYear: number; isLeap: boolean } {
  const dayNumber = jdFromDate(dd, mm, yy);
  const k = Math.floor((dayNumber - 2415021.076998695) / 29.530588853);
  let monthStart = getNewMoonDay(k + 1, timeZone);
  if (monthStart > dayNumber) {
    monthStart = getNewMoonDay(k, timeZone);
  }
  let a11 = getLunarMonth11(yy, timeZone);
  let b11 = a11;
  let lunarYear: number;
  if (a11 >= monthStart) {
    lunarYear = yy;
    a11 = getLunarMonth11(yy - 1, timeZone);
  } else {
    lunarYear = yy + 1;
    b11 = getLunarMonth11(yy + 1, timeZone);
  }
  const lunarDay = dayNumber - monthStart + 1;
  const diff = Math.floor((monthStart - a11) / 29);
  let lunarLeap = false;
  let lunarMonth = diff + 11;
  if (b11 - a11 > 365) {
    const leapMonthDiff = getLeapMonthOffset(a11, timeZone);
    if (diff >= leapMonthDiff) {
      lunarMonth = diff + 10;
      if (diff === leapMonthDiff) {
        lunarLeap = true;
      }
    }
  }
  if (lunarMonth > 12) {
    lunarMonth = lunarMonth - 12;
  }
  if (lunarMonth >= 11 && diff < 4) {
    lunarYear -= 1;
  }
  return { lunarDay, lunarMonth, lunarYear, isLeap: lunarLeap };
}

// =========================================================================
// Vietnamese Holidays & Reward Calculation
// =========================================================================
const SOLAR_HOLIDAYS: Record<string, { name: string; major: boolean }> = {
  '01-01': { name: 'Tết Dương Lịch', major: true },
  '02-14': { name: 'Lễ Tình Nhân (Valentine)', major: false },
  '03-08': { name: 'Quốc Tế Phụ Nữ 8/3', major: false },
  '04-30': { name: 'Ngày Giải Phóng Miền Nam 30/4', major: true },
  '05-01': { name: 'Quốc Tế Lao Động 1/5', major: true },
  '06-01': { name: 'Quốc Tế Thiếu Nhi 1/6', major: false },
  '09-02': { name: 'Quốc Khánh Việt Nam 2/9', major: true },
  '10-20': { name: 'Ngày Phụ Nữ Việt Nam 20/10', major: false },
  '11-20': { name: 'Ngày Nhà Giáo Việt Nam 20/11', major: false },
  '12-24': { name: 'Đêm Giáng Sinh (Noel)', major: false },
  '12-25': { name: 'Lễ Giáng Sinh (Noel)', major: false },
  '12-31': { name: 'Giao Thừa Dương Lịch', major: false },
};

const LUNAR_HOLIDAYS: Record<string, { name: string; major: boolean }> = {
  '01-01': { name: 'Mùng 1 Tết Nguyên Đán', major: true },
  '01-02': { name: 'Mùng 2 Tết Nguyên Đán', major: true },
  '01-03': { name: 'Mùng 3 Tết Nguyên Đán', major: true },
  '01-04': { name: 'Mùng 4 Tết Nguyên Đán', major: true },
  '01-05': { name: 'Mùng 5 Tết Nguyên Đán', major: true },
  '01-15': { name: 'Tết Nguyên Tiêu (Rằm Tháng Giêng)', major: false },
  '03-10': { name: 'Giỗ Tổ Hùng Vương (10/3 ÂL)', major: true },
  '04-15': { name: 'Đại Lễ Phật Đản (15/4 ÂL)', major: false },
  '05-05': { name: 'Tết Đoan Ngọ (5/5 ÂL)', major: false },
  '07-15': { name: 'Lễ Vu Lan (15/7 ÂL)', major: false },
  '08-15': { name: 'Tết Trung Thu (15/8 ÂL)', major: false },
  '12-23': { name: 'Tiễn Ông Công Ông Táo (23/12 ÂL)', major: false },
};

export function getHolidayInfo(inputDate: Date = new Date()): HolidayInfo {
  const vn = getVietnamDateParts(inputDate);
  const lunar = solarToLunar(vn.day, vn.month, vn.year, 7);

  // Check if tomorrow is Lunar 01/01 -> today is Giao Thua (New Year's Eve)
  const tomorrow = new Date(inputDate.getTime() + 24 * 3600 * 1000);
  const tomorrowVn = getVietnamDateParts(tomorrow);
  const tomorrowLunar = solarToLunar(tomorrowVn.day, tomorrowVn.month, tomorrowVn.year, 7);
  const isLunarNewYearEve =
    !tomorrowLunar.isLeap && tomorrowLunar.lunarMonth === 1 && tomorrowLunar.lunarDay === 1;

  const solarKey = `${String(vn.month).padStart(2, '0')}-${String(vn.day).padStart(2, '0')}`;
  const lunarKey = `${String(lunar.lunarMonth).padStart(2, '0')}-${String(lunar.lunarDay).padStart(2, '0')}`;

  const matchedHolidays: Array<{ name: string; major: boolean }> = [];
  if (SOLAR_HOLIDAYS[solarKey]) {
    matchedHolidays.push(SOLAR_HOLIDAYS[solarKey]);
  }
  if (isLunarNewYearEve) {
    matchedHolidays.push({ name: 'Giao Thừa Tết Nguyên Đán', major: true });
  } else if (!lunar.isLeap && LUNAR_HOLIDAYS[lunarKey]) {
    matchedHolidays.push(LUNAR_HOLIDAYS[lunarKey]);
  }

  const isHoliday = matchedHolidays.length > 0;
  const isMajorHoliday = matchedHolidays.some((h) => h.major);
  const name = matchedHolidays.length > 0 ? matchedHolidays.map((h) => h.name).join(' & ') : null;

  return {
    isHoliday,
    isMajorHoliday,
    bonusTier: !isHoliday ? 'none' : isMajorHoliday ? 'major' : 'standard',
    name,
    lunarDay: lunar.lunarDay,
    lunarMonth: lunar.lunarMonth,
    lunarYear: lunar.lunarYear,
    isLunarLeap: lunar.isLeap,
    lunarLabel: `${lunar.lunarDay}/${lunar.lunarMonth} Âm lịch${lunar.isLeap ? ' (nhuận)' : ''}`,
  };
}

export function calculateDailyCheckInReward(
  inputDate: Date = new Date(),
  streak: number = 1,
  options?: { baseReward?: number; holidayBonus?: number }
): CheckInRewardBreakdown {
  const baseAmount = Math.max(1000, Number(options?.baseReward ?? 10000));
  const configuredHolidayBonus = Math.max(0, Number(options?.holidayBonus ?? 10000));
  const safeStreak = Math.max(1, Math.floor(streak));

  // Streak bonus: +2.000đ per consecutive day (up to +12.000đ at day 7+), plus +3.000đ milestone every 7th day
  const stepBonus = Math.min(safeStreak - 1, 6) * 2000;
  const milestoneBonus = safeStreak % 7 === 0 ? 3000 : 0;
  const streakBonus = stepBonus + milestoneBonus;

  const holiday = getHolidayInfo(inputDate);
  let holidayBonus = 0;
  if (holiday.bonusTier === 'major') {
    holidayBonus = configuredHolidayBonus * 2; // Major holidays (Tết, 30/4-1/5, 2/9, Hùng Vương): 2x holiday bonus
  } else if (holiday.bonusTier === 'standard') {
    holidayBonus = configuredHolidayBonus; // Standard holidays (Noel, 8/3, 20/10, 20/11, Trung Thu...): 1x holiday bonus
  }

  return {
    baseAmount,
    streakBonus,
    holidayBonus,
    totalAmount: baseAmount + streakBonus + holidayBonus,
    holiday,
  };
}

export function getUpcomingHolidays(
  fromDate: Date = new Date(),
  daysAhead = 75,
  limit = 4,
  options?: { holidayBonus?: number }
): Array<{
  dateKey: string;
  displayDate: string;
  lunarLabel: string;
  name: string;
  isMajor: boolean;
  bonusAmount: number;
  daysUntil: number;
}> {
  const configuredBonus = Math.max(0, Number(options?.holidayBonus ?? 10000));
  const results: Array<{
    dateKey: string;
    displayDate: string;
    lunarLabel: string;
    name: string;
    isMajor: boolean;
    bonusAmount: number;
    daysUntil: number;
  }> = [];

  for (let offset = 0; offset <= daysAhead; offset++) {
    const d = new Date(fromDate.getTime() + offset * 24 * 3600 * 1000);
    const info = getHolidayInfo(d);
    if (info.isHoliday && info.name) {
      const vn = getVietnamDateParts(d);
      results.push({
        dateKey: vn.dateKey,
        displayDate: vn.displayDate,
        lunarLabel: info.lunarLabel,
        name: info.name,
        isMajor: info.isMajorHoliday,
        bonusAmount: info.isMajorHoliday ? configuredBonus * 2 : configuredBonus,
        daysUntil: offset,
      });
      if (results.length >= limit) break;
    }
  }
  return results;
}
