import { ApiError, errorMessage } from '@/lib/api';
import { DAY, fromKtm, ktmDayKey, ktmParts } from '@/lib/time';

/** Rs. 10 crore, the API's ceiling for any amount. */
export const MAX_PAISA = 100_000_000_00;
export const PHONE_RE = /^\+[1-9]\d{7,14}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * What to show staff for a failed request. The API's own wording is kept (conflicts such as
 * DRIVER_BUSY or SEPARATION_OF_DUTIES explain themselves); every validation message is included.
 */
export function adminError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 403 && e.code === 'MFA_REQUIRED') return 'Your second factor is no longer verified. Sign in again to continue.';
    if (e.status === 403 && (e.message === 'Forbidden' || e.message.startsWith('Request failed'))) return 'Your role does not allow this.';
    if (e.status >= 400 && e.status < 500 && e.status !== 429 && e.messages.length > 1) return e.messages.join('; ');
  }
  // Something broke on our side: the id lets whoever reads the logs find this exact request.
  if (e instanceof ApiError && e.status >= 500 && e.requestId) return `${errorMessage(e)} If it keeps happening, quote request id ${e.requestId}.`;
  return errorMessage(e);
}

/** The request id to show beside an unexpected failure (server errors only). */
export const requestIdOf = (e: unknown): string | null => (e instanceof ApiError && e.status >= 500 ? e.requestId : null);

// ───────────── money ─────────────

/** Rupees as typed by staff ("1500" or "1500.50") to whole paisa; null when it is not an amount. */
export function toPaisa(text: string): number | null {
  const t = text.trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [r, p = ''] = t.split('.');
  return Number(r) * 100 + Number(p.padEnd(2, '0'));
}

/** Paisa to the text an amount field holds. */
export function rupeesText(paisa: number | null | undefined): string {
  if (paisa == null) return '';
  const rest = Math.abs(paisa) % 100;
  return `${Math.trunc(paisa / 100)}${rest ? `.${rest.toString().padStart(2, '0')}` : ''}`;
}

// ───────────── time (Kathmandu wall clock) ─────────────

const pad = (n: number) => n.toString().padStart(2, '0');

/** Value of a `datetime-local` field, read as Kathmandu time, to a UTC ISO string. */
export function ktmLocalToIso(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) return null;
  const d = fromKtm(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function isoToKtmLocal(iso: string | null | undefined): string {
  if (!iso) return '';
  const p = ktmParts(new Date(iso));
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Start of a Kathmandu day (`YYYY-MM-DD`) as a UTC ISO string, optionally shifted by whole days. */
export function dayToIso(day: string, plusDays = 0): string | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return undefined;
  return new Date(fromKtm(Number(m[1]), Number(m[2]), Number(m[3])).getTime() + plusDays * DAY).toISOString();
}

export const today = (plusDays = 0): string => ktmDayKey(new Date(Date.now() + plusDays * DAY));

/** A date-only value (licence expiry) as `YYYY-MM-DD`. These are stored at UTC midnight. */
export const dateOnly = (iso: string | null | undefined): string => (iso ? iso.slice(0, 10) : '');

// ───────────── validation ─────────────

export type Rule = (value: string) => string | null;

export const required =
  (what = 'This field'): Rule =>
  (v) =>
    v.trim() ? null : `${what} is required`;

export const length =
  (min: number, max: number, what = 'This field'): Rule =>
  (v) => {
    const n = v.trim().length;
    if (n < min) return min === 1 ? `${what} is required` : `${what} must be at least ${min} characters`;
    return n > max ? `${what} must be at most ${max} characters` : null;
  };

export const integer =
  (min: number, max: number, what = 'This value'): Rule =>
  (v) => {
    if (!/^-?\d+$/.test(v.trim())) return `${what} must be a whole number`;
    const n = Number(v);
    return n < min || n > max ? `${what} must be between ${min} and ${max}` : null;
  };

export const decimal =
  (min: number, max: number, what = 'This value'): Rule =>
  (v) => {
    if (!/^-?\d+(\.\d+)?$/.test(v.trim())) return `${what} must be a number`;
    const n = Number(v);
    return n < min || n > max ? `${what} must be between ${min} and ${max}` : null;
  };

/** An amount in rupees between the given paisa bounds. */
export const money =
  (minPaisa = 1, what = 'The amount', maxPaisa = MAX_PAISA): Rule =>
  (v) => {
    const p = toPaisa(v);
    if (p === null) return `${what} must be an amount in rupees, e.g. 1500 or 1500.50`;
    if (p < minPaisa) return minPaisa === 1 ? `${what} must be more than zero` : `${what} is too small`;
    return p > maxPaisa ? `${what} is too large` : null;
  };

export const pattern =
  (re: RegExp, message: string): Rule =>
  (v) =>
    re.test(v.trim()) ? null : message;

export const phone: Rule = pattern(PHONE_RE, 'Use international format, e.g. +9779800000000');
export const email: Rule = (v) => (EMAIL_RE.test(v.trim()) && v.trim().length <= 254 ? null : 'Enter a valid email address');

/** Applies the rule only when something was typed. */
export const optional =
  (rule: Rule): Rule =>
  (v) =>
    v.trim() ? rule(v) : null;

export const all =
  (...rules: Rule[]): Rule =>
  (v) => {
    for (const r of rules) {
      const problem = r(v);
      if (problem) return problem;
    }
    return null;
  };

/** Saves a blob under a file name without navigating away or putting a token in a URL. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const titleCase = (s: string): string =>
  s
    .toLowerCase()
    .split('_')
    .map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join(' ');

export const vehicleTone = (s: string): 'green' | 'red' | 'neutral' | 'amber' => (s === 'ACTIVE' ? 'green' : s === 'REJECTED' ? 'red' : s === 'INACTIVE' ? 'neutral' : 'amber');
