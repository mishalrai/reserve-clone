import { Pool } from 'pg';
import { DATABASE_URL } from './env';

/**
 * Direct PostgreSQL access for the things a customer would do outside the browser (reading an
 * emailed code) and for arranging states that cannot be reached quickly through the UI
 * (a hold that is about to run out). Everything else goes through the real site and API.
 */
let pool: Pool | null = null;

function db(): Pool {
  // `?schema=public` is a Prisma parameter that node-postgres does not understand.
  pool ??= new Pool({ connectionString: DATABASE_URL.replace(/\?schema=[^&]+$/, ''), max: 4, idleTimeoutMillis: 2_000, allowExitOnIdle: true });
  return pool;
}

export async function closeDb(): Promise<void> {
  const p = pool;
  pool = null;
  await p?.end();
}

export async function query<T extends Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const res = await db().query(text, params);
  return res.rows as T[];
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Polls until `fn` returns something. Messages are written in the request's transaction, so this is normally instant. */
async function until<T>(fn: () => Promise<T | null>, what: string, timeoutMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v !== null) return v;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await sleep(150);
  }
}

interface MessageFilter {
  /** Only messages created at or after this instant (use a timestamp taken before the action). */
  since?: Date;
  subject?: string;
  /** Regular expression the body must match. */
  body?: RegExp;
}

/** The newest message captured by the log driver for a recipient (email address or phone number). */
export async function lastMessage(recipient: string, f: MessageFilter = {}): Promise<{ subject: string | null; body: string }> {
  return until(async () => {
    const rows = await query<{ subject: string | null; body: string }>(
      `SELECT "subject", "body" FROM "NotificationDelivery"
        WHERE "recipient" = $1 AND "createdAt" >= ($2::timestamptz AT TIME ZONE 'UTC') AND ($3::text IS NULL OR "subject" = $3)
        ORDER BY "createdAt" DESC LIMIT 20`,
      [recipient.toLowerCase(), (f.since ?? new Date(0)).toISOString(), f.subject ?? null],
    );
    return rows.find((r) => !f.body || f.body.test(r.body)) ?? null;
  }, `a message to ${recipient}`);
}

/** The newest 6-digit code sent to an email address or phone number. */
export async function lastCode(recipient: string, since?: Date): Promise<string> {
  const m = await lastMessage(recipient, { since, body: /Your Sawari code is \d{6}\b/ });
  return /code is (\d{6})\b/.exec(m.body)![1]!;
}

/** The password-reset link from the newest reset email: `{origin}/reset-password#token=…`. */
export async function lastResetLink(email: string, since?: Date): Promise<string> {
  const m = await lastMessage(email, { since, subject: 'Reset your password', body: /\/reset-password#token=/ });
  return /(https?:\/\/\S+\/reset-password#token=[A-Za-z0-9_-]+)/.exec(m.body)![1]!;
}

export async function userByEmail(email: string): Promise<{ id: string; email: string; fullName: string } | null> {
  const rows = await query<{ id: string; email: string; fullName: string }>(`SELECT "id", "email", "fullName" FROM "User" WHERE "email" = $1`, [email.toLowerCase()]);
  return rows[0] ?? null;
}

/** Sessions the server still honours for a customer. */
export async function liveSessions(email: string): Promise<number> {
  const rows = await query<{ n: string }>(
    `SELECT count(*)::text AS n FROM "Session" s JOIN "User" u ON u."id" = s."userId"
      WHERE u."email" = $1 AND s."revokedAt" IS NULL AND s."expiresAt" > now()`,
    [email.toLowerCase()],
  );
  return Number(rows[0]?.n ?? 0);
}

export interface BookingRow {
  id: string;
  reference: string;
  status: string;
  vehicleId: string;
  paidPaisa: number;
  totalPaisa: number;
  promoDiscountPaisa: number;
  holdExpiresAt: Date | null;
}

export async function bookingsOf(email: string): Promise<BookingRow[]> {
  return query<BookingRow & Record<string, unknown>>(
    `SELECT b."id", b."reference", b."status"::text AS status, b."vehicleId", b."paidPaisa", b."totalPaisa", b."promoDiscountPaisa", b."holdExpiresAt"
       FROM "Booking" b JOIN "User" u ON u."id" = b."userId" WHERE u."email" = $1 ORDER BY b."createdAt"`,
    [email.toLowerCase()],
  );
}

export async function bookingById(id: string): Promise<BookingRow | null> {
  const rows = await query<BookingRow & Record<string, unknown>>(
    `SELECT "id", "reference", "status"::text AS status, "vehicleId", "paidPaisa", "totalPaisa", "promoDiscountPaisa", "holdExpiresAt" FROM "Booking" WHERE "id" = $1`,
    [id],
  );
  return rows[0] ?? null;
}

/** Moves the end of a hold (or payment window), as if the customer had waited. */
export async function setHoldExpiry(bookingId: string, at: Date): Promise<void> {
  // Columns are `timestamp without time zone` holding UTC, as Prisma writes them.
  await query(`UPDATE "Booking" SET "holdExpiresAt" = ($2::timestamptz AT TIME ZONE 'UTC') WHERE "id" = $1`, [bookingId, at.toISOString()]);
  await query(`UPDATE "VehicleAllocation" SET "expiresAt" = ($2::timestamptz AT TIME ZONE 'UTC') WHERE "bookingId" = $1 AND "expiresAt" IS NOT NULL`, [bookingId, at.toISOString()]);
}

export async function documentsOf(email: string): Promise<number> {
  const rows = await query<{ n: string }>(`SELECT count(*)::text AS n FROM "UserDocument" d JOIN "User" u ON u."id" = d."userId" WHERE u."email" = $1`, [email.toLowerCase()]);
  return Number(rows[0]?.n ?? 0);
}

/**
 * Gives back what a test customer took: their vehicles go back on sale, a claimed hot deal is
 * offered again and their sessions end. The account and its history stay for inspection; the
 * next run's global setup clears them.
 */
export async function releaseCustomer(email: string): Promise<void> {
  const user = await userByEmail(email);
  if (!user) return;
  await query(`UPDATE "HotDeal" SET "status" = 'ACTIVE' WHERE "status" = 'BOOKED' AND "id" IN (SELECT "hotDealId" FROM "Booking" WHERE "userId" = $1 AND "hotDealId" IS NOT NULL)`, [user.id]);
  await query(`DELETE FROM "VehicleAllocation" WHERE "bookingId" IN (SELECT "id" FROM "Booking" WHERE "userId" = $1)`, [user.id]);
  await query(
    `UPDATE "Booking" SET "status" = 'CANCELLED', "holdExpiresAt" = NULL, "cancelledAt" = now(), "cancelReason" = COALESCE("cancelReason", 'e2e cleanup')
      WHERE "userId" = $1 AND "status" IN ('HELD', 'PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED')`,
    [user.id],
  );
  await query(`UPDATE "Session" SET "revokedAt" = now() WHERE "userId" = $1 AND "revokedAt" IS NULL`, [user.id]);
}

/** Start-of-run reset of everything earlier runs left in the dedicated e2e database. */
export async function resetTransactionalData(): Promise<void> {
  const name = (await query<{ db: string }>('SELECT current_database() AS db'))[0]!.db;
  if (!/e2e/.test(name)) throw new Error(`Refusing to clear "${name}": the end-to-end suite only resets a database with "e2e" in its name`);
  await query('TRUNCATE "Booking" CASCADE');
  await query(`UPDATE "HotDeal" SET "status" = 'ACTIVE' WHERE "status" = 'BOOKED'`);
  await query(`DELETE FROM "NotificationDelivery" WHERE "recipient" LIKE 'e2e-%@example.test'`);
  await query(`DELETE FROM "User" WHERE "email" LIKE 'e2e-%@example.test' AND "role" = 'CUSTOMER'`).catch(() => {
    // Rows that something else still refers to are left; emails are unique per run anyway.
  });
  await resetAdminData();
}

/**
 * What the admin tests create outside the booking tables: staff accounts, vehicles (plates
 * `E2E-…`), drivers (licences `E2E-…`), promo codes (`E2E…`), content pages and the one setting
 * they change. Each statement stands alone so one leftover reference cannot stop the others.
 */
async function resetAdminData(): Promise<void> {
  const quiet = (sql: string) => query(sql).catch(() => undefined);
  await quiet(`DELETE FROM "VehicleAllocation" WHERE "vehicleId" IN (SELECT "id" FROM "Vehicle" WHERE "plateNumber" LIKE 'E2E-%')`);
  await quiet(`DELETE FROM "Vehicle" WHERE "plateNumber" LIKE 'E2E-%'`);
  // Anything that could not be deleted must at least stay out of search results.
  await quiet(`UPDATE "Vehicle" SET "status" = 'INACTIVE' WHERE "plateNumber" LIKE 'E2E-%'`);
  await quiet(`DELETE FROM "Driver" WHERE "licenseNumber" LIKE 'E2E-%'`);
  await quiet(`DELETE FROM "PromoRedemption" WHERE "promoCodeId" IN (SELECT "id" FROM "PromoCode" WHERE "code" LIKE 'E2E%')`);
  await quiet(`DELETE FROM "PromoCode" WHERE "code" LIKE 'E2E%'`);
  await quiet(`DELETE FROM "ContentPage" WHERE "slug" LIKE 'e2e-%' OR "slug" = 'contact'`);
  await quiet(`DELETE FROM "UserDocument" WHERE "userId" IN (SELECT "id" FROM "User" WHERE "email" LIKE 'e2e-%@example.test')`);
  await quiet(`DELETE FROM "User" WHERE "email" LIKE 'e2e-%@example.test' AND "role" <> 'CUSTOMER'`);
  await quiet(`DELETE FROM "Setting" WHERE "key" = 'holdMinutes'`);
}

// ───────────── admin journeys ─────────────

/** Every staff-invitation link emailed to an address, oldest first: `{origin}/admin/accept-invite#token=…`. */
export async function inviteLinks(email: string): Promise<string[]> {
  const rows = await query<{ body: string }>(
    `SELECT "body" FROM "NotificationDelivery" WHERE "recipient" = $1 AND "subject" = 'Set up your staff account' ORDER BY "createdAt", "id"`,
    [email.toLowerCase()],
  );
  return rows.map((r) => /(https?:\/\/\S+\/admin\/accept-invite#token=[A-Za-z0-9_-]+)/.exec(r.body)?.[1]).filter((l): l is string => !!l);
}

/** Waits until `count` invitations have been emailed to the address and returns the newest. */
export async function lastInviteLink(email: string, count = 1): Promise<string> {
  return until(async () => {
    const links = await inviteLinks(email);
    return links.length >= count ? links[links.length - 1]! : null;
  }, `invitation ${count} to ${email}`);
}

/** Ends every session of an account, as an administrator suspending it or a session timing out would. */
export async function revokeSessionsOfUser(userId: string): Promise<void> {
  await query(`UPDATE "Session" SET "revokedAt" = (now() AT TIME ZONE 'UTC') WHERE "userId" = $1 AND "revokedAt" IS NULL`, [userId]);
}

/** Moves a booking's pickup time, as if the day of the trip had come. */
export async function setPickupAt(bookingId: string, at: Date): Promise<void> {
  await query(`UPDATE "Booking" SET "pickupAt" = ($2::timestamptz AT TIME ZONE 'UTC') WHERE "id" = $1`, [bookingId, at.toISOString()]);
}

/**
 * Files a booking and its payments under another calendar day. Reports total everything made
 * on a day, so a test that reads exact figures gives its booking a day nothing else uses.
 */
export async function fileUnderDay(bookingId: string, at: Date): Promise<void> {
  await query(`UPDATE "Booking" SET "createdAt" = ($2::timestamptz AT TIME ZONE 'UTC') WHERE "id" = $1`, [bookingId, at.toISOString()]);
  await query(`UPDATE "Payment" SET "createdAt" = ($2::timestamptz AT TIME ZONE 'UTC'), "verifiedAt" = ($2::timestamptz AT TIME ZONE 'UTC') WHERE "bookingId" = $1`, [bookingId, at.toISOString()]);
}

export async function auditActions(where: { targetId?: string; actorId?: string }): Promise<string[]> {
  const rows = await query<{ action: string }>(
    `SELECT "action" FROM "AuditLog" WHERE ($1::text IS NULL OR "targetId" = $1) AND ($2::text IS NULL OR "actorId" = $2) ORDER BY "createdAt", "id"`,
    [where.targetId ?? null, where.actorId ?? null],
  );
  return rows.map((r) => r.action);
}

export async function settingValue(key: string): Promise<unknown> {
  const rows = await query<{ value: unknown }>(`SELECT "value" FROM "Setting" WHERE "key" = $1`, [key]);
  return rows[0]?.value;
}

/** Puts a setting back to its built-in default (the API re-reads settings within two seconds). */
export async function clearSetting(key: string): Promise<void> {
  await query(`DELETE FROM "Setting" WHERE "key" = $1`, [key]);
}

export async function deleteContentPage(slug: string): Promise<void> {
  await query(`DELETE FROM "ContentPage" WHERE "slug" = $1`, [slug]);
}

/** Ends every session a customer has (used to start a session test from exactly zero). */
export async function revokeSessions(email: string): Promise<void> {
  await query(`UPDATE "Session" SET "revokedAt" = now() WHERE "revokedAt" IS NULL AND "userId" IN (SELECT "id" FROM "User" WHERE "email" = $1)`, [email.toLowerCase()]);
}
