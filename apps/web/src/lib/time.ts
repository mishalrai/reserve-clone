/**
 * All times shown and picked on the site are Kathmandu wall-clock times.
 * Nepal has one fixed offset (UTC+05:45) and no daylight saving, so plain arithmetic is exact
 * and does not depend on the visitor's own time zone.
 */
export const KTM_OFFSET_MIN = 345;
const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export interface KtmParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number;
}

export function ktmParts(d: Date): KtmParts {
  const s = new Date(d.getTime() + KTM_OFFSET_MIN * MINUTE);
  return {
    year: s.getUTCFullYear(),
    month: s.getUTCMonth() + 1,
    day: s.getUTCDate(),
    hour: s.getUTCHours(),
    minute: s.getUTCMinutes(),
    weekday: s.getUTCDay(),
  };
}

/** UTC instant for a Kathmandu wall-clock time. */
export function fromKtm(year: number, month: number, day: number, hour = 0, minute = 0): Date {
  return new Date(Date.UTC(year, month - 1, day, hour, minute) - KTM_OFFSET_MIN * MINUTE);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = (n: number) => n.toString().padStart(2, '0');

const asDate = (v: string | Date): Date => (typeof v === 'string' ? new Date(v) : v);

export function formatTime(v: string | Date): string {
  const p = ktmParts(asDate(v));
  return timeLabel(p.hour, p.minute);
}

export function timeLabel(hour: number, minute: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${pad(minute)} ${hour < 12 ? 'AM' : 'PM'}`;
}

export function formatDate(v: string | Date): string {
  const p = ktmParts(asDate(v));
  return `${WEEKDAYS[p.weekday]}, ${p.day} ${MONTHS[p.month - 1]} ${p.year}`;
}

export function formatDateTime(v: string | Date): string {
  return `${formatDate(v)}, ${formatTime(v)}`;
}

/** `YYYY-MM-DD` of the Kathmandu day containing the instant. */
export function ktmDayKey(v: string | Date): string {
  const p = ktmParts(asDate(v));
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Start of the Kathmandu day for a `YYYY-MM-DD` key, as a UTC instant. */
export function dayKeyToDate(key: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  return fromKtm(Number(m[1]), Number(m[2]), Number(m[3]));
}

/** Half-hour slots in the order the pickers list them: 6:00 AM through 5:30 AM. */
export const TIME_SLOTS: { hour: number; minute: number; label: string }[] = Array.from({ length: 48 }, (_, i) => {
  const total = (6 * 60 + i * 30) % (24 * 60);
  const hour = Math.floor(total / 60);
  const minute = total % 60;
  return { hour, minute, label: timeLabel(hour, minute) };
});

/** True when the instant falls on :00 or :30 Kathmandu time. */
export function isHalfHour(d: Date): boolean {
  return !Number.isNaN(d.getTime()) && ktmParts(d).minute % 30 === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;
}

/** Parses an ISO string from a URL; null when missing or not a valid instant. */
export function parseIso(v: string | null | undefined): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${pad(total % 60)}`;
}

/** "3 hours ago" style label for notification and session lists. */
export function relativeTime(v: string | Date, now = Date.now()): string {
  const diff = now - asDate(v).getTime();
  if (diff < MINUTE) return 'just now';
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)} min ago`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)} h ago`;
  if (diff < 7 * DAY) return `${Math.floor(diff / DAY)} d ago`;
  return formatDate(v);
}
