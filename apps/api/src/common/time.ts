/**
 * Timestamps are stored as UTC in `timestamp` (no zone) columns, which is how Prisma writes them.
 * In raw SQL never compare them with bare now(): that is converted using the database session's
 * time zone and is wrong by the zone offset on any server not set to UTC.
 * Always write timezone('UTC', now()).
 */

/** Nepal has a single fixed offset (UTC+05:45) and no daylight saving. */
export const KTM_OFFSET_MIN = 345;

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const addMinutes = (d: Date, minutes: number): Date => new Date(d.getTime() + minutes * MINUTE);

/** Wall-clock parts in Kathmandu for a UTC instant. */
export function ktmParts(d: Date): { year: number; month: number; day: number; hour: number; minute: number } {
  const shifted = new Date(d.getTime() + KTM_OFFSET_MIN * MINUTE);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

/** UTC instant for a Kathmandu wall-clock time. */
export function fromKtm(year: number, month: number, day: number, hour = 0, minute = 0): Date {
  return new Date(Date.UTC(year, month - 1, day, hour, minute) - KTM_OFFSET_MIN * MINUTE);
}

/** Start of the Kathmandu calendar day containing the instant. */
export function ktmStartOfDay(d: Date): Date {
  const p = ktmParts(d);
  return fromKtm(p.year, p.month, p.day);
}

const pad = (n: number) => n.toString().padStart(2, '0');

export function formatKtm(d: Date): string {
  const p = ktmParts(d);
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return `${p.year}-${pad(p.month)}-${pad(p.day)} ${h12}:${pad(p.minute)} ${p.hour < 12 ? 'AM' : 'PM'}`;
}

/** Whole rental days for a period, rounding any started day up; never less than one. */
export const rentalDays = (start: Date, end: Date): number =>
  Math.max(1, Math.ceil((end.getTime() - start.getTime()) / DAY));
