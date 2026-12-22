// Shared helpers for the load scripts. Plain Node (>= 22): global fetch, no dependencies.
import { performance } from 'node:perf_hooks';

const KTM_OFFSET_MS = 345 * 60_000;
const DAY_MS = 86_400_000;

/** `--name value` and `--flag` pairs; the first bare argument is taken as the base URL. */
export function parseArgs(argv, defaults = {}) {
  const out = { ...defaults };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else out[key] = argv[++i];
    } else if (!out.baseUrl) {
      out.baseUrl = a;
    }
  }
  out.baseUrl = out.baseUrl ?? process.env.BASE_URL;
  if (!out.baseUrl) throw new Error('Base URL is required: pass it as the first argument, --base-url, or BASE_URL');
  out.baseUrl = String(out.baseUrl).replace(/\/+$/, '');
  return out;
}

export function intArg(value, name, min, max) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`--${name} must be a whole number from ${min} to ${max}`);
  return n;
}

/** Nearest-rank percentile of an ascending array, in milliseconds rounded to 0.1. */
export function percentile(sorted, p) {
  if (!sorted.length) return null;
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return Math.round(sorted[rank - 1] * 10) / 10;
}

export function latencySummary(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const round = (n) => Math.round(n * 10) / 10;
  return {
    samples: sorted.length,
    minMs: sorted.length ? round(sorted[0]) : null,
    meanMs: sorted.length ? round(sorted.reduce((s, n) => s + n, 0) / sorted.length) : null,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    maxMs: sorted.length ? round(sorted[sorted.length - 1]) : null,
  };
}

/**
 * One timed request. Never throws: a network failure is returned as status 0.
 * The body is always read in full so the time covers the whole response.
 */
export async function timed(url, init = {}, timeoutMs = 15_000) {
  const started = performance.now();
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    return { status: res.status, ms: performance.now() - started, body };
  } catch (e) {
    return { status: 0, ms: performance.now() - started, body: null, error: e?.cause?.code ?? e?.name ?? 'error' };
  }
}

export async function getJson(url) {
  const r = await timed(url);
  if (r.status !== 200) throw new Error(`GET ${url} -> ${r.status || r.error}`);
  return r.body;
}

/** A Kathmandu wall-clock time `days` from today at hour:minute, as an ISO instant. */
export function ktmAt(days, hour, minute = 0) {
  const shifted = new Date(Date.now() + KTM_OFFSET_MS + days * DAY_MS);
  const utc = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), hour, minute) - KTM_OFFSET_MS;
  return new Date(utc).toISOString();
}

export const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

export async function findCity(baseUrl, name) {
  const res = await getJson(`${baseUrl}/api/v1/locations?type=CITY&pageSize=100&search=${encodeURIComponent(name)}`);
  const city = res.items.find((l) => l.name.toLowerCase() === name.toLowerCase());
  if (!city) throw new Error(`City "${name}" not found; has the database been seeded?`);
  return city;
}

export function environment() {
  return { node: process.version, platform: `${process.platform}/${process.arch}`, startedAt: new Date().toISOString() };
}

export function finish(report, ok) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  process.exitCode = ok ? 0 : 1;
}
