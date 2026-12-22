import type { SessionTokens } from './types';

const BASE = '/api/v1';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string | null;

  constructor(status: number, message: string, code: string | null = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/** A message fit to show a customer for anything thrown by `api()`. */
export function errorMessage(e: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (e instanceof ApiError) {
    if (e.status === 429) return 'Too many attempts. Please wait a minute and try again.';
    if (e.status >= 500) return 'Our service is having trouble right now. Please try again shortly.';
    if (e.status === 0) return 'We could not reach the server. Check your connection and try again.';
    return e.message || fallback;
  }
  return fallback;
}

export const errorCode = (e: unknown): string | null => (e instanceof ApiError ? e.code : null);

// ───────────── session ─────────────
// The access token lives in this module's memory only. A reload gets a new one from the
// httpOnly refresh cookie, which page scripts can never read.

let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;
const sessionListeners = new Set<(signedIn: boolean) => void>();

/** Whose session the in-memory token belongs to, read from the token itself. */
let sessionSubject: string | null = null;

function subjectOf(token: string | null): string | null {
  try {
    const payload = token?.split('.')[1];
    if (!payload) return null;
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: unknown };
    return typeof json.sub === 'string' ? json.sub : null;
  } catch {
    return null;
  }
}

// Other tabs are told when this one signs in or out, so none of them keeps showing — or
// acting for — an account that is no longer the one signed in. They simply reload.
const channel = typeof window !== 'undefined' && 'BroadcastChannel' in window ? new BroadcastChannel('sawari-session') : null;
if (channel) channel.onmessage = () => window.location.reload();
const announce = (): void => channel?.postMessage('changed');

export const hasAccessToken = (): boolean => accessToken !== null;

/** Sets the token after an explicit sign-in (or clears it). */
export function setAccessToken(token: string | null): void {
  accessToken = token;
  sessionSubject = subjectOf(token);
  if (token) announce();
}

// ───────────── sign-out that cannot be silently undone ─────────────
// If the server could not be told to end the session, the refresh cookie is still good. A flag
// (not a secret) remembers that, and no refresh is attempted until the sign-out has gone through,
// so reloading the page can never quietly sign the person back in.

const LOGOUT_PENDING = 'sawari.logoutPending';
const flag = {
  get: (): boolean => {
    try {
      return window.localStorage.getItem(LOGOUT_PENDING) === '1';
    } catch {
      return false;
    }
  },
  set: (on: boolean): void => {
    try {
      if (on) window.localStorage.setItem(LOGOUT_PENDING, '1');
      else window.localStorage.removeItem(LOGOUT_PENDING);
    } catch {
      // Storage unavailable (private mode): the in-memory token is cleared regardless.
    }
  },
};

async function postLogout(): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${BASE}/auth/logout`, { method: 'POST', credentials: 'same-origin', cache: 'no-store' });
      if (res.ok) return true;
    } catch {
      // try once more
    }
  }
  return false;
}

/**
 * Ends the session on the server. Returns false when the server could not be reached; the
 * page is signed out either way, and the sign-out is completed before any later refresh.
 */
export async function logoutRequest(): Promise<boolean> {
  flag.set(true);
  accessToken = null;
  sessionSubject = null;
  const done = await postLogout();
  if (done) flag.set(false);
  announce();
  return done;
}

export const logoutPending = (): boolean => typeof window !== 'undefined' && flag.get();

/** Called when the session ends underneath the page (refresh refused). */
export function onSessionChange(fn: (signedIn: boolean) => void): () => void {
  sessionListeners.add(fn);
  return () => sessionListeners.delete(fn);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function parse(res: Response): Promise<unknown> {
  if (res.status === 204) return undefined;
  const text = await res.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function toError(status: number, body: unknown): ApiError {
  const b = (body ?? {}) as { message?: unknown; code?: unknown };
  const message = Array.isArray(b.message) ? String(b.message[0] ?? '') : typeof b.message === 'string' ? b.message : '';
  return new ApiError(status, message || `Request failed (${status})`, typeof b.code === 'string' ? b.code : null);
}

async function doRefresh(): Promise<boolean> {
  if (flag.get()) {
    // An earlier sign-out never reached the server. Finish it; until it has, stay signed out.
    if (await postLogout()) flag.set(false);
    accessToken = null;
    sessionSubject = null;
    return false;
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'same-origin', cache: 'no-store' });
    } catch {
      return false;
    }
    if (res.ok) {
      const body = (await parse(res)) as SessionTokens | undefined;
      if (body?.accessToken) {
        accessToken = body.accessToken;
        sessionSubject = subjectOf(body.accessToken);
        return true;
      }
      return false;
    }
    const body = (await parse(res)) as { code?: string } | undefined;
    // Another tab rotated the token a moment ago: its new cookie is already set, so one retry succeeds.
    if (res.status === 409 && body?.code === 'REFRESH_RACE' && attempt === 0) {
      await sleep(400);
      continue;
    }
    if (res.status === 401) {
      accessToken = null;
      sessionSubject = null;
    }
    return false;
  }
  return false;
}

/** Single flight: however many requests hit a 401 at once, one refresh is made. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= doRefresh().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /** JSON body. */
  body?: unknown;
  /** Multipart body (file uploads). */
  form?: FormData;
  query?: Record<string, string | number | boolean | null | undefined>;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

function buildUrl(path: string, query?: ApiOptions['query']): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  const s = qs.toString();
  return `${BASE}${path}${s ? `?${s}` : ''}`;
}

async function send(path: string, opts: ApiOptions): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  try {
    return await fetch(buildUrl(path, opts.query), {
      method: opts.method ?? 'GET',
      headers,
      body,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: opts.signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ApiError(0, 'Network error');
  }
}

/**
 * Calls the API through the same-origin proxy. A 401 on a request that carried a token
 * triggers one refresh and one replay; the Idempotency-Key, if any, is the same on the replay.
 */
export async function api<T = unknown>(path: string, opts: ApiOptions = {}): Promise<T> {
  const hadToken = accessToken !== null;
  const actingAs = sessionSubject;
  let res = await send(path, opts);
  if (res.status === 401 && hadToken) {
    if (await refreshSession()) {
      if (actingAs && sessionSubject !== actingAs) {
        // The cookie now belongs to a different account (someone signed in from another tab).
        // The request was made for the previous one and must not be replayed as the new one.
        if (typeof window !== 'undefined') window.location.reload();
        throw new ApiError(401, 'Your session changed. Please try again.', 'SESSION_CHANGED');
      }
      res = await send(path, opts);
    } else {
      accessToken = null;
      sessionListeners.forEach((fn) => fn(false));
    }
  }
  const body = await parse(res);
  if (!res.ok) throw toError(res.status, body);
  return body as T;
}

/** Fetches a private file (an uploaded document) with the session and returns it as a blob. */
export async function fetchFile(url: string): Promise<Blob> {
  const get = () => fetch(url, { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {}, credentials: 'same-origin', cache: 'no-store' });
  const actingAs = sessionSubject;
  let res = await get();
  if ((res.status === 401 || res.status === 404) && (await refreshSession())) {
    if (actingAs && sessionSubject !== actingAs) throw new ApiError(401, 'Your session changed. Please try again.', 'SESSION_CHANGED');
    res = await get();
  }
  if (!res.ok) throw new ApiError(res.status, 'File not available');
  return res.blob();
}

/** A fresh key for one customer action. Fallback for browsers without randomUUID (non-secure contexts). */
export function newIdempotencyKey(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
