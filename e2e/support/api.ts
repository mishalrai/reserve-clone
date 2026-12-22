import { randomUUID } from 'node:crypto';
import { request as playwrightRequest, type APIRequestContext, type BrowserContext } from '@playwright/test';
import { API_BASE, PASSWORD, WEB_ORIGIN } from './env';
import { lastCode } from './db';

/**
 * Arranging state through the public HTTP API, exactly as the web app would call it.
 * Used where a test is not about the screens that would otherwise create that state.
 */
export interface Customer {
  email: string;
  password: string;
  fullName: string;
  id: string;
  /** Access token from sign-up (15 minutes); enough for a test's setup calls. */
  token: string;
}

let seq = 0;
export function uniqueEmail(tag = 'user'): string {
  seq += 1;
  return `e2e-${tag}-${Date.now().toString(36)}-${process.pid}-${seq}-${randomUUID().slice(0, 6)}@example.test`;
}

async function expectOk(res: { ok(): boolean; status(): number; url(): string; text(): Promise<string> }, what: string): Promise<void> {
  if (!res.ok()) throw new Error(`${what} failed: ${res.status()} ${res.url()} ${await res.text()}`);
}

/** Registers and verifies a customer through the API (register → emailed code → verify). */
export async function createCustomer(tag = 'user', fullName = 'Asha Tester'): Promise<Customer> {
  const email = uniqueEmail(tag);
  const http = await playwrightRequest.newContext();
  try {
    const since = new Date(Date.now() - 2_000);
    await expectOk(await http.post(`${API_BASE}/auth/register`, { data: { fullName, email, password: PASSWORD } }), 'register');
    const code = await lastCode(email, since);
    const res = await http.post(`${API_BASE}/auth/verify-email`, { data: { email, code, password: PASSWORD } });
    await expectOk(res, 'verify-email');
    const token = ((await res.json()) as { accessToken: string }).accessToken;
    const me = await http.get(`${API_BASE}/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
    await expectOk(me, 'me');
    return { email, password: PASSWORD, fullName, id: ((await me.json()) as { id: string }).id, token };
  } finally {
    await http.dispose();
  }
}

/**
 * Signs a browser context in without the sign-in screens: the login call goes through the web
 * origin, so the httpOnly refresh cookie lands in the context exactly as it would for a browser.
 * The next page load restores the session from that cookie.
 */
export async function signInContext(context: BrowserContext, customer: Pick<Customer, 'email' | 'password'>): Promise<void> {
  const res = await context.request.post(`${WEB_ORIGIN}/api/v1/auth/login`, { data: { email: customer.email, password: customer.password } });
  await expectOk(res, 'login');
}

export class Api {
  private constructor(
    private readonly http: APIRequestContext,
    private readonly token: string,
  ) {}

  static async as(customer: Pick<Customer, 'token'>): Promise<Api> {
    return new Api(await playwrightRequest.newContext(), customer.token);
  }

  dispose(): Promise<void> {
    return this.http.dispose();
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { Authorization: `Bearer ${this.token}`, ...extra };
  }

  async raw(method: 'GET' | 'POST' | 'DELETE' | 'PATCH' | 'PUT', path: string, data?: unknown, headers: Record<string, string> = {}) {
    return this.http.fetch(`${API_BASE}${path}`, { method, data, headers: this.headers(headers) });
  }

  async hold(trip: Trip, vehicleId: string): Promise<BookingView> {
    const res = await this.raw('POST', '/bookings/holds', { ...tripBody(trip), vehicleId }, { 'Idempotency-Key': randomUUID() });
    await expectOk(res, 'hold');
    return (await res.json()) as BookingView;
  }

  async confirm(bookingId: string, paymentMethod: 'CASH' | 'CONNECT_IPS' = 'CASH'): Promise<BookingView> {
    const res = await this.raw('POST', `/bookings/${bookingId}/confirm`, {
      contactName: 'Asha Tester',
      contactPhone: '+9779800000000',
      contactEmail: 'asha.tester@example.test',
      pickupPoint: 'Hotel lobby, Thamel',
      passengers: 1,
      paymentMethod,
      paymentPlan: paymentMethod === 'CASH' ? undefined : 'FULL',
    });
    await expectOk(res, 'confirm');
    return (await res.json()) as BookingView;
  }

  async booking(id: string) {
    return this.raw('GET', `/bookings/${id}`);
  }
}

export interface Trip {
  service: 'ONE_WAY' | 'ROUND_TRIP' | 'SELF_DRIVE' | 'TOUR_PACKAGE' | 'HOURLY';
  pickupLocationId: string;
  destinationLocationId?: string;
  pickupAt: Date;
  returnAt?: Date;
  tourPackageId?: string;
  hourlyPlanId?: string;
}

const tripBody = (t: Trip) => ({ ...t, pickupAt: t.pickupAt.toISOString(), returnAt: t.returnAt?.toISOString() });

export interface BookingView {
  id: string;
  reference: string;
  status: string;
  vehicle: { id: string; name: string };
  price: { totalPaisa: number; promoDiscountPaisa: number };
  holdExpiresAt: string | null;
}

export interface SearchItem {
  vehicle: { id: string; name: string; engine: 'PETROL' | 'DIESEL' | 'ELECTRIC'; year: number };
  price: { totalPaisa: number };
}

// ───────────── public catalogue lookups (no session needed) ─────────────

async function publicGet<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  const http = await playwrightRequest.newContext();
  try {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined)) as Record<string, string | number>;
    const res = await http.get(`${API_BASE}${path}`, { params: clean });
    await expectOk(res, `GET ${path}`);
    return (await res.json()) as T;
  } finally {
    await http.dispose();
  }
}

const cityCache = new Map<string, string>();
/** The id of a seeded city, by name. */
export async function cityId(name: string): Promise<string> {
  const hit = cityCache.get(name);
  if (hit) return hit;
  const res = await publicGet<{ items: { id: string; name: string }[] }>('/locations', { search: name, type: 'CITY', pageSize: 5 });
  const city = res.items.find((c) => c.name === name);
  if (!city) throw new Error(`Seeded city "${name}" not found; was the database seeded?`);
  cityCache.set(name, city.id);
  return city.id;
}

export async function searchVehicles(trip: Trip, extra: Record<string, string | number> = {}): Promise<{ total: number; items: SearchItem[] }> {
  const body = tripBody(trip);
  return publicGet('/search/vehicles', { ...(body as unknown as Record<string, string | undefined>), pageSize: 50, ...extra });
}

/** The results page address for a trip, the same URL the search form builds. */
export function searchUrl(trip: Trip, opts: { engine?: string[]; sort?: string } = {}): string {
  const slug = { ONE_WAY: 'one-way', ROUND_TRIP: 'round-trip', SELF_DRIVE: 'self-drive', TOUR_PACKAGE: 'package', HOURLY: 'hourly' }[trip.service];
  const q = new URLSearchParams();
  q.set('service', slug);
  q.set('from', trip.pickupLocationId);
  if (trip.destinationLocationId) q.set('to', trip.destinationLocationId);
  q.set('pickupAt', trip.pickupAt.toISOString());
  if (trip.returnAt) q.set('returnAt', trip.returnAt.toISOString());
  if (trip.tourPackageId) q.set('package', trip.tourPackageId);
  if (trip.hourlyPlanId) q.set('plan', trip.hourlyPlanId);
  if (opts.engine?.length) q.set('engine', opts.engine.join(','));
  if (opts.sort) q.set('sort', opts.sort);
  return `/search?${q.toString()}`;
}

export async function oneWay(from: string, to: string, pickupAt: Date): Promise<Trip> {
  return { service: 'ONE_WAY', pickupLocationId: await cityId(from), destinationLocationId: await cityId(to), pickupAt };
}
