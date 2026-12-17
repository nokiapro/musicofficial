export interface FreeListenScheduleLike {
  isAlbumTrack?: boolean;
  freeListenStartAt?: number | string | null;
  freeListenEndAt?: number | string | null;
}

export function normalizeTimestampMs(val: unknown): number | undefined {
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? Math.round(val) : undefined;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }
  return undefined;
}

export function isSongInScheduledFreeListen(
  song: FreeListenScheduleLike | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!song || song.isAlbumTrack) return false;
  const endAt = normalizeTimestampMs(song.freeListenEndAt);
  if (!endAt) return false;
  const startAt = normalizeTimestampMs(song.freeListenStartAt);
  if (startAt !== undefined && endAt < startAt) return false;
  if (startAt !== undefined && nowMs < startAt) return false;
  return nowMs <= endAt;
}

export type SongScheduleStatus = 'none' | 'upcoming' | 'active' | 'expired';

export function getSongScheduleStatus(
  song: FreeListenScheduleLike | null | undefined,
  nowMs: number = Date.now()
): SongScheduleStatus {
  if (!song || song.isAlbumTrack) return 'none';
  const startAt = normalizeTimestampMs(song.freeListenStartAt);
  const endAt = normalizeTimestampMs(song.freeListenEndAt);
  if (!endAt) return 'none';
  if (startAt !== undefined && endAt < startAt) return 'none';
  if (startAt !== undefined && nowMs < startAt) return 'upcoming';
  if (nowMs <= endAt) return 'active';
  return 'expired';
}

export function hasSongActiveOrUpcomingSchedule(
  song: FreeListenScheduleLike | null | undefined,
  nowMs: number = Date.now()
): boolean {
  const status = getSongScheduleStatus(song, nowMs);
  return status === 'active' || status === 'upcoming';
}

export function formatRemainingFreeListen(
  endAtMs: number,
  nowMs: number = Date.now()
): string {
  const diff = Math.max(0, endAtMs - nowMs);
  if (diff <= 0) return 'Đã hết hạn';

  const totalMinutes = Math.floor(diff / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return `còn ${days}d ${hours}h`;
  }
  if (hours > 0) {
    return `còn ${hours}h ${minutes}p`;
  }
  if (minutes > 0) {
    return `còn ${minutes} phút`;
  }
  const secs = Math.max(1, Math.ceil(diff / 1000));
  return `còn ${secs}s`;
}

export function formatScheduleDateTime(ms?: number | string | null): string {
  const parsed = normalizeTimestampMs(ms);
  if (!parsed) return '';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(parsed));
  } catch {
    return new Date(parsed).toLocaleString('vi-VN');
  }
}

export function toDateTimeLocalInputValue(ms?: number | null): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromDateTimeLocalInputValue(val: string): number | null {
  if (!val || !val.trim()) return null;
  const parsed = new Date(val).getTime();
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}
