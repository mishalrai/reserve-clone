import { SUPPORT_EMAIL, SUPPORT_PHONE } from './config';

/**
 * The business rules and contact details the API publishes at `GET /settings/public`.
 * Everything the site says about lead time, holds, the advance, refunds and how to reach
 * support is derived from this, so a change made in the admin dashboard shows up here too.
 */
export interface RefundTier {
  minHoursBefore: number;
  refundPercent: number;
}

export interface PublicSettings {
  holdMinutes: number;
  minLeadMinutes: number;
  maxAdvanceDays: number;
  advancePercent: number;
  supportPhone: string;
  supportEmail: string;
  fullPaymentRefundTiers: RefundTier[];
  advanceRefundMinHours: number;
}

export interface SiteSettings extends PublicSettings {
  /** False when the endpoint could not be read and these are the built-in defaults. */
  live: boolean;
  /** When the values were read (ms since epoch); 0 for the defaults. */
  fetchedAt: number;
}

/**
 * Used only while the endpoint is unreachable: the published defaults, with the support
 * contact from the build-time environment. Amounts that depend on these (the advance) are not
 * quoted to the customer from the defaults; see `live`.
 */
export const FALLBACK_SETTINGS: SiteSettings = {
  holdMinutes: 6,
  minLeadMinutes: 60,
  maxAdvanceDays: 365,
  advancePercent: 20,
  supportPhone: SUPPORT_PHONE,
  supportEmail: SUPPORT_EMAIL,
  fullPaymentRefundTiers: [
    { minHoursBefore: 48, refundPercent: 90 },
    { minHoursBefore: 12, refundPercent: 50 },
  ],
  advanceRefundMinHours: 48,
  live: false,
  fetchedAt: 0,
};

const num = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 254;

/** The endpoint's answer, checked field by field; null when it is not what we expect. */
export function parseSettings(json: unknown): PublicSettings | null {
  if (!json || typeof json !== 'object') return null;
  const j = json as Record<string, unknown>;
  const tiers = j.fullPaymentRefundTiers;
  if (!num(j.holdMinutes, 1, 24 * 60) || !num(j.minLeadMinutes, 0, 366 * 24 * 60) || !num(j.maxAdvanceDays, 1, 3660) || !num(j.advancePercent, 1, 100)) return null;
  if (!text(j.supportPhone) || !text(j.supportEmail) || !num(j.advanceRefundMinHours, 0, 366 * 24) || !Array.isArray(tiers)) return null;
  const clean: RefundTier[] = [];
  for (const t of tiers as unknown[]) {
    const r = (t ?? {}) as Record<string, unknown>;
    if (!num(r.minHoursBefore, 0, 366 * 24) || !num(r.refundPercent, 0, 100)) return null;
    clean.push({ minHoursBefore: r.minHoursBefore, refundPercent: r.refundPercent });
  }
  return {
    holdMinutes: j.holdMinutes,
    minLeadMinutes: j.minLeadMinutes,
    maxAdvanceDays: j.maxAdvanceDays,
    advancePercent: j.advancePercent,
    supportPhone: j.supportPhone.trim(),
    supportEmail: j.supportEmail.trim(),
    fullPaymentRefundTiers: clean,
    advanceRefundMinHours: j.advanceRefundMinHours,
  };
}

// ───────────── wording ─────────────

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** "45 minutes", "1 hour", "1 hour 30 minutes", "3 days". */
export function minutesLabel(minutes: number): string {
  const m = Math.round(minutes);
  if (m < 60) return plural(m, 'minute');
  if (m % (24 * 60) === 0 && m >= 48 * 60) return plural(m / (24 * 60), 'day');
  const hours = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${plural(hours, 'hour')} ${plural(rest, 'minute')}` : plural(hours, 'hour');
}

/** "48 hours", "1 hour", "90 minutes" for a half hour. */
export const hoursLabel = (hours: number): string => (Number.isInteger(hours) ? plural(hours, 'hour') : minutesLabel(hours * 60));

/** How long a vehicle is held, for a sentence: "6 minutes", or "a few minutes" when we are on the defaults. */
export const holdLabel = (s: SiteSettings): string => (s.live ? minutesLabel(s.holdMinutes) : 'a few minutes');

/** What the search form says when the chosen pickup is too close. */
export const leadMessage = (s: PublicSettings): string =>
  s.minLeadMinutes > 0 ? `Pickup must be at least ${minutesLabel(s.minLeadMinutes)} from now` : 'Pickup must be in the future';

/** The amount an advance comes to. The same sum the API does when the booking is placed. */
export const advanceDuePaisa = (totalPaisa: number, advancePercent: number): number => Math.min(totalPaisa, Math.ceil((totalPaisa * advancePercent) / 100));

/** Refund tiers as the API applies them: the most generous notice period first, no duplicates or empty tiers. */
export function refundTiers(s: PublicSettings): RefundTier[] {
  const sorted = [...s.fullPaymentRefundTiers].filter((t) => t.refundPercent > 0).sort((a, b) => b.minHoursBefore - a.minHoursBefore);
  return sorted.filter((t, i) => i === 0 || t.minHoursBefore !== sorted[i - 1]!.minHoursBefore);
}

/**
 * The cancellation rules in plain sentences, generated from the tiers. Used by the terms page,
 * the FAQ, checkout and the cancellation dialog so they can never disagree.
 */
export function refundPolicy(s: PublicSettings): { full: string[]; advance: string[]; best: string | null } {
  const tiers = refundTiers(s);
  const notice = (t: RefundTier) => (t.minHoursBefore > 0 ? `${hoursLabel(t.minHoursBefore)} or more before pickup` : 'Any time before pickup');
  const share = (t: RefundTier) => (t.refundPercent >= 100 ? 'everything you paid is refunded' : `${t.refundPercent}% of what you paid is refunded`);
  const full = tiers.map((t, i) => {
    const above = tiers[i - 1];
    if (!above) return `${notice(t)}: ${share(t)}.`;
    const from = t.minHoursBefore > 0 ? `At least ${hoursLabel(t.minHoursBefore)} but less than ${hoursLabel(above.minHoursBefore)} before pickup` : `Less than ${hoursLabel(above.minHoursBefore)} before pickup`;
    return `${from}: ${t.refundPercent >= 100 ? 'everything you paid is refunded' : `${t.refundPercent}% is refunded`}.`;
  });
  const last = tiers[tiers.length - 1];
  if (!last) full.push('Bookings paid in full are not refunded when you cancel.');
  else if (last.minHoursBefore > 0) full.push(`Less than ${hoursLabel(last.minHoursBefore)} before pickup: no refund.`);

  const advance =
    s.advanceRefundMinHours > 0
      ? [
          `${hoursLabel(s.advanceRefundMinHours)} or more before pickup: the advance is refunded, less any transaction cost charged by the payment provider.`,
          `Less than ${hoursLabel(s.advanceRefundMinHours)} before pickup: the advance is not refunded.`,
        ]
      : ['Any time before pickup: the advance is refunded, less any transaction cost charged by the payment provider.'];

  const top = tiers[0];
  const best = top ? (top.minHoursBefore > 0 ? `Refundable up to ${top.refundPercent}% with ${hoursLabel(top.minHoursBefore)}’ notice.` : `Refundable up to ${top.refundPercent}% until pickup.`) : null;
  return { full, advance, best };
}

/** The same rules as one FAQ-sized paragraph. */
export function refundSummary(s: PublicSettings): string {
  const tiers = refundTiers(s);
  const parts = tiers.map((t) => `${t.refundPercent}% back with ${t.minHoursBefore > 0 ? `at least ${hoursLabel(t.minHoursBefore)}’ notice` : 'any notice before pickup'}`);
  const full = parts.length ? `If you paid in full you get ${parts.join(', and ')}.` : 'Bookings paid in full are not refunded.';
  const advance = s.advanceRefundMinHours > 0 ? `An advance is refunded only with ${hoursLabel(s.advanceRefundMinHours)}’ notice or more.` : 'An advance is refunded if you cancel before pickup.';
  return `${full} ${advance} The exact refund is shown before you confirm the cancellation.`;
}
