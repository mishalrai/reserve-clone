import type { TestInfo } from '@playwright/test';

/** Kathmandu wall-clock helpers. Nepal is UTC+05:45 all year. */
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
  return { year: s.getUTCFullYear(), month: s.getUTCMonth() + 1, day: s.getUTCDate(), hour: s.getUTCHours(), minute: s.getUTCMinutes(), weekday: s.getUTCDay() };
}

export const fromKtm = (year: number, month: number, day: number, hour = 0, minute = 0): Date =>
  new Date(Date.UTC(year, month - 1, day, hour, minute) - KTM_OFFSET_MIN * MINUTE);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "9:00 AM", as the time list and summaries print it. */
export function timeLabel(d: Date): string {
  const p = ktmParts(d);
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return `${h12}:${String(p.minute).padStart(2, '0')} ${p.hour < 12 ? 'AM' : 'PM'}`;
}

/** "Mon, 1 Mar 2027", as the site prints dates. */
export function dateLabel(d: Date): string {
  const p = ktmParts(d);
  return `${WEEKDAYS[p.weekday]}, ${p.day} ${MONTHS[p.month - 1]} ${p.year}`;
}

/** The `data-day` key the calendar grid uses. */
export function dayKey(d: Date): string {
  const p = ktmParts(d);
  return `${p.year}-${p.month}-${p.day}`;
}

/** A Kathmandu time `days` days from today, on the hour or half hour. */
export function ktmTime(days: number, hour = 9, minute: 0 | 30 = 0): Date {
  const today = ktmParts(new Date());
  return new Date(fromKtm(today.year, today.month, today.day, hour, minute).getTime() + days * DAY);
}

const PROJECT_INDEX: Record<string, number> = { chromium: 0, firefox: 1, webkit: 2, 'mobile-390': 0, 'tablet-768': 1, 'desktop-1280': 2 };

/**
 * A pickup time nobody else in the suite uses, so parallel workers never compete for a vehicle.
 * Every test passes its own `slot` number (unique across the suite: grep for `pickupFor(` and `SLOT`);
 * each slot owns five consecutive Kathmandu days starting ten days from now, one per browser or
 * viewport project, which leaves room for multi-day trips.
 */
export function pickupFor(testInfo: TestInfo, slot: number, hour = 9, minute: 0 | 30 = 0): Date {
  const project = PROJECT_INDEX[testInfo.project.name] ?? 0;
  return ktmTime(10 + slot * 5 + project, hour, minute);
}
