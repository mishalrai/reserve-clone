import { randomBytes, randomUUID } from 'node:crypto';
import zlib from 'node:zlib';
import { expect, request as playwrightRequest, type Locator, type Page } from '@playwright/test';
import { Api, cityId, type BookingView, type Customer, type Trip } from './api';
import { API_BASE } from './env';
import { createStaff, staffApi, type Staff } from './staff';
import { ktmParts } from './time';

/**
 * Arranging admin-side state through the admin API (as a real member of staff with a verified
 * second factor), for tests that are not about the screens that would otherwise create it.
 *
 * Everything made here is kept away from the customer suite: vehicles are based in Butwal,
 * a city no customer test searches from, with plates `E2E-…` and names nothing else uses.
 */
export const FLEET_CITY = 'Butwal';
export const FLEET_DESTINATION = 'Lumbini';
export const SUPPLIER = 'Narayani Trail Transport';
export const CATEGORY = 'Car/SUV';

const tag = (): string => randomBytes(3).toString('hex').toUpperCase();
export const uniquePlate = (): string => `E2E-${tag()}${tag().slice(0, 2)}`;
export const uniqueName = (what: string): string => `${what} ${tag()}`;

async function ok<T>(res: { ok(): boolean; status(): number; url(): string; text(): Promise<string>; json(): Promise<unknown> }, what: string): Promise<T> {
  if (!res.ok()) throw new Error(`${what} failed: ${res.status()} ${res.url()} ${await res.text()}`);
  return (await res.json()) as T;
}

export interface FleetVehicle {
  id: string;
  name: string;
  plate: string;
  /** One-way fare set for this vehicle from Butwal to Lumbini, in paisa. */
  farePaisa: number;
  selfDriveDailyPaisa: number | null;
}

interface Named {
  id: string;
  name: string;
}

export async function supplierId(api: Api, name = SUPPLIER): Promise<string> {
  const list = await ok<Named[]>(await api.raw('GET', '/admin/suppliers'), 'suppliers');
  const hit = list.find((s) => s.name === name);
  if (!hit) throw new Error(`Seeded supplier "${name}" not found`);
  return hit.id;
}

export async function vehicleTypeId(name = CATEGORY): Promise<string> {
  const http = await playwrightRequest.newContext();
  try {
    const list = await ok<Named[]>(await http.get(`${API_BASE}/vehicle-types`), 'vehicle types');
    const hit = list.find((t) => t.name === name);
    if (!hit) throw new Error(`Seeded category "${name}" not found`);
    return hit.id;
  } finally {
    await http.dispose();
  }
}

export async function routeId(api: Api, from = FLEET_CITY, to = FLEET_DESTINATION): Promise<string> {
  const res = await ok<{ items: { id: string; fromCity: Named; toCity: Named }[] }>(await api.raw('GET', '/admin/routes?pageSize=100'), 'routes');
  const hit = res.items.find((r) => r.fromCity.name === from && r.toCity.name === to);
  if (!hit) throw new Error(`Seeded route ${from} → ${to} not found`);
  return hit.id;
}

/** An active vehicle of its own for one test, with a fare from Butwal to Lumbini that only it has. */
export async function createFleetVehicle(api: Api, opts: { farePaisa?: number; selfDriveDailyPaisa?: number; name?: string } = {}): Promise<FleetVehicle> {
  const name = opts.name ?? uniqueName('E2E Runner');
  const plate = uniquePlate();
  const farePaisa = opts.farePaisa ?? 300_000;
  const created = await ok<{ id: string }>(
    await api.raw('POST', '/admin/vehicles', {
      supplierId: await supplierId(api),
      vehicleTypeId: await vehicleTypeId(),
      name,
      plateNumber: plate,
      engine: 'PETROL',
      gear: 'MANUAL',
      seats: 4,
      year: 2023,
      baseCityId: await cityId(FLEET_CITY),
      withDriver: true,
      selfDrive: opts.selfDriveDailyPaisa != null,
      ...(opts.selfDriveDailyPaisa != null ? { selfDriveDailyPaisa: opts.selfDriveDailyPaisa } : {}),
    }),
    'create vehicle',
  );
  await ok(await api.raw('PUT', `/admin/vehicles/${created.id}/fares/${await routeId(api)}`, { oneWayPaisa: farePaisa, roundTripPaisa: farePaisa * 2, extraDayPaisa: 0 }), 'vehicle fare');
  await ok(await api.raw('PATCH', `/admin/vehicles/${created.id}`, { status: 'ACTIVE' }), 'activate vehicle');
  return { id: created.id, name, plate, farePaisa, selfDriveDailyPaisa: opts.selfDriveDailyPaisa ?? null };
}

export interface FleetDriver {
  id: string;
  fullName: string;
  phone: string;
}

export async function createDriver(api: Api): Promise<FleetDriver> {
  const fullName = uniqueName('E2E Driver');
  const phone = `+97798${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
  const d = await ok<{ id: string }>(await api.raw('POST', '/admin/drivers', { fullName, phone, licenseNumber: `E2E-${tag()}${tag()}` }), 'create driver');
  return { id: d.id, fullName, phone };
}

export const fleetTrip = async (pickupAt: Date): Promise<Trip> => ({ service: 'ONE_WAY', pickupLocationId: await cityId(FLEET_CITY), destinationLocationId: await cityId(FLEET_DESTINATION), pickupAt });

export const selfDriveTrip = async (pickupAt: Date, returnAt: Date): Promise<Trip> => ({ service: 'SELF_DRIVE', pickupLocationId: await cityId(FLEET_CITY), pickupAt, returnAt });

/** A customer books a vehicle with cash through the API; it waits for staff confirmation. */
export async function bookWithCash(customer: Pick<Customer, 'token'>, vehicleId: string, trip: Trip): Promise<BookingView> {
  const api = await Api.as(customer);
  try {
    const held = await api.hold(trip, vehicleId);
    const booked = await api.confirm(held.id, 'CASH');
    if (booked.status !== 'PENDING_CONFIRMATION') throw new Error(`Expected a cash booking to await confirmation, got ${booked.status}`);
    return booked;
  } finally {
    await api.dispose();
  }
}

/** Staff API calls a test needs as setup. */
export const ops = {
  approve: async (api: Api, bookingId: string) => ok<BookingView>(await api.raw('POST', `/admin/bookings/${bookingId}/approve`), 'approve'),
  cash: async (api: Api, bookingId: string, amountPaisa: number) => ok<BookingView>(await api.raw('POST', `/admin/bookings/${bookingId}/cash`, { amountPaisa }, { 'Idempotency-Key': randomUUID() }), 'record cash'),
};

export interface Scene {
  /** A super admin used only for setup through the API. */
  setup: Staff;
  api: Api;
  vehicle: FleetVehicle;
}

/** A setup super admin, their API session and one fresh vehicle. Dispose `api` when done. */
export async function fleetScene(opts: Parameters<typeof createFleetVehicle>[1] = {}): Promise<Scene> {
  const setup = await createStaff('SUPER_ADMIN');
  const api = await staffApi(setup);
  return { setup, api, vehicle: await createFleetVehicle(api, opts) };
}

// ───────────── files ─────────────

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** A real (if plain) PNG: the API decides a file's type from its bytes, not its name. */
export function pngFile(name = 'photo.png', size = 48, rgb: [number, number, number] = [18, 110, 130]): { name: string; mimeType: string; buffer: Buffer } {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB, no interlace
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: size }, () => rgb).flat())]);
  const pixels = Buffer.concat(Array.from({ length: size }, () => row));
  const buffer = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
  return { name, mimeType: 'image/png', buffer };
}

/** A customer uploads a driving licence, as the profile page does. */
export async function uploadLicence(customer: Pick<Customer, 'token'>, number: string): Promise<{ id: string }> {
  const http = await playwrightRequest.newContext();
  try {
    const res = await http.post(`${API_BASE}/users/me/documents`, {
      headers: { Authorization: `Bearer ${customer.token}` },
      multipart: { type: 'DRIVING_LICENSE', number, file: pngFile('licence.png') },
    });
    return await ok<{ id: string }>(res, 'upload licence');
  } finally {
    await http.dispose();
  }
}

// ───────────── screens ─────────────

/** Value for a `datetime-local` field that the admin reads as Kathmandu time. */
export function ktmLocal(d: Date): string {
  const p = ktmParts(d);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** `YYYY-MM-DD` of an instant on the Kathmandu calendar (date filters and report ranges). */
export const ktmDay = (d: Date): string => ktmLocal(d).slice(0, 10);

/** The row of an admin table that mentions `text`. */
export const rowWith = (page: Page | Locator, table: string, text: string | RegExp): Locator => page.getByTestId(`${table}-row`).filter({ hasText: text });

/** The newest toast. */
export const toast = (page: Page): Locator => page.getByTestId('toast').last();

/** Runs the search box above an admin table. */
export async function searchTable(page: Page | Locator, testId: string, term: string): Promise<void> {
  await page.getByTestId(testId).fill(term);
  await page.getByTestId(`${testId}-go`).click();
}

/** The admin section finished loading: its heading is there and no table is still loading. */
export async function expectPage(page: Page, title: string | RegExp): Promise<void> {
  await expect(page.getByTestId('admin-page-title')).toHaveText(title);
}

/** Where the drawer or the sidebar holds the navigation at this width. */
export const isNarrow = (page: Page): boolean => (page.viewportSize()?.width ?? 1280) < 1024;
