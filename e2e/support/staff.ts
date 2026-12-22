import { createCipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { expect, request as playwrightRequest, type Page } from '@playwright/test';
import { Api, uniqueEmail } from './api';
import { query } from './db';
import { API_BASE, API_DIR, API_ENV, PASSWORD, WEB_ORIGIN } from './env';

/**
 * Staff accounts for the admin journeys.
 *
 * Staff never register themselves, so the account is written straight into the e2e database the
 * way the API's own integration tests do it: an Argon2id password hash, a verified address and
 * (unless asked otherwise) an authenticator secret that is already enrolled, encrypted with the
 * e2e API's DATA_ENCRYPTION_KEY. Everything after that — signing in, the second factor — goes
 * through the real screens or the real API.
 */
export type StaffRole = 'SUPER_ADMIN' | 'ADMIN' | 'OPERATIONS_MANAGER' | 'FINANCE_MANAGER' | 'SUPPORT_AGENT';

export const ROLE_LABEL: Record<StaffRole, string> = {
  SUPER_ADMIN: 'Super admin',
  ADMIN: 'Admin',
  OPERATIONS_MANAGER: 'Operations manager',
  FINANCE_MANAGER: 'Finance manager',
  SUPPORT_AGENT: 'Support agent',
};

export interface Staff {
  id: string;
  email: string;
  password: string;
  fullName: string;
  role: StaffRole;
  /** Base32 authenticator secret; null for an account that has not enrolled a second factor. */
  secret: string | null;
  /** Unused recovery codes the account was created with. */
  recoveryCodes: string[];
}

// ───────────── time-based codes (RFC 6238: SHA-1, 30-second step, 6 digits) ─────────────

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(input: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of input.replace(/=+$/, '').toUpperCase()) {
    const idx = B32.indexOf(ch);
    if (idx < 0) throw new Error('Invalid base32');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

const STEP_MS = 30_000;
const stepNow = (): number => Math.floor(Date.now() / STEP_MS);

/** The code an authenticator app shows for a secret during a given 30-second step. */
export function totpAtStep(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0x0f;
  return ((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const lastStep = new Map<string, number>();

/**
 * A code the server will accept for this secret now. The server takes each 30-second step once
 * per account, and allows the step either side of the present one, so a second code inside the
 * same step is taken from the next step; only a third has to wait for the clock.
 */
export async function mfaCode(secret: string): Promise<string> {
  const step = Math.max(stepNow(), (lastStep.get(secret) ?? -1) + 1);
  while (step > stepNow() + 1) await sleep(200);
  lastStep.set(secret, step);
  return totpAtStep(secret, step);
}

/** Six digits that are not the code for the previous, present or next two steps. */
export function wrongCode(secret: string): string {
  const live = new Set([-1, 0, 1, 2].map((d) => totpAtStep(secret, stepNow() + d)));
  let n = 123_456;
  while (live.has(n.toString().padStart(6, '0'))) n += 1;
  return n.toString().padStart(6, '0');
}

// ───────────── writing the account ─────────────

/** AES-256-GCM as the API stores secrets: iv.tag.ciphertext in base64url, key = SHA-256 of the configured secret. */
function encrypt(secret: string, plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', createHash('sha256').update(secret).digest(), iv);
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

// The hashing library belongs to the API; it is loaded from there so the hash is made by the
// same code, with the same parameters, that will verify it.
const argon2 = createRequire(path.join(API_DIR, 'package.json'))('@node-rs/argon2') as { hash: (password: string, options: Record<string, number>) => Promise<string> };
let passwordHash: Promise<string> | null = null;
/** Every test account shares one password, so one hash per worker process is enough. */
const hashedPassword = (): Promise<string> => (passwordHash ??= argon2.hash(PASSWORD, { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 }));

export interface StaffOptions {
  /** false: the account has no second factor yet and must enrol at first sign-in. */
  mfa?: boolean;
  /** How many single-use recovery codes to give the account. */
  recoveryCodes?: number;
  fullName?: string;
}

export async function createStaff(role: StaffRole, opts: StaffOptions = {}): Promise<Staff> {
  const email = uniqueEmail(role.toLowerCase().replace(/_/g, '-'));
  const id = `e2e${randomBytes(11).toString('hex')}`;
  const fullName = opts.fullName ?? `${ROLE_LABEL[role]} ${randomBytes(3).toString('hex')}`;
  const secret = opts.mfa === false ? null : base32Encode(randomBytes(20));
  const recoveryCodes = Array.from({ length: secret ? (opts.recoveryCodes ?? 0) : 0 }, () => randomBytes(9).toString('base64url'));
  await query(
    `INSERT INTO "User" ("id", "email", "fullName", "role", "passwordHash", "emailVerifiedAt", "mfaSecretEnc", "mfaEnabledAt", "mfaRecoveryCodes", "updatedAt")
     VALUES ($1, $2, $3, $4::"Role", $5, (now() AT TIME ZONE 'UTC'), $6, CASE WHEN $6::text IS NULL THEN NULL ELSE (now() AT TIME ZONE 'UTC') END, $7::text[], (now() AT TIME ZONE 'UTC'))`,
    [id, email, fullName, role, await hashedPassword(), secret ? encrypt(API_ENV.DATA_ENCRYPTION_KEY!, secret) : null, recoveryCodes.map(sha256)],
  );
  return { id, email, password: PASSWORD, fullName, role, secret, recoveryCodes };
}

// ───────────── signing in ─────────────

/** The admin chrome is on screen for a verified staff session. */
export async function expectAdminReady(page: Page, staff?: Pick<Staff, 'fullName' | 'role'>): Promise<void> {
  await expect(page.getByTestId('admin-topbar')).toBeVisible();
  if (staff) {
    await expect(page.getByTestId('admin-user-name')).toHaveText(staff.fullName);
    await expect(page.getByTestId('admin-user-role')).toHaveText(ROLE_LABEL[staff.role]);
  }
}

/** First step of staff sign-in: email and password on whatever admin sign-in screen is showing. */
export async function submitStaffPassword(page: Page, staff: Pick<Staff, 'email' | 'password'>): Promise<void> {
  const form = page.getByTestId('admin-sign-in');
  await expect(form).toBeVisible();
  await form.getByTestId('admin-email').fill(staff.email);
  await form.getByTestId('admin-password').fill(staff.password);
  await form.getByTestId('admin-sign-in-submit').click();
}

/** Second step: an authenticator (or recovery) code. */
export async function submitStaffCode(page: Page, code: string): Promise<void> {
  const form = page.getByTestId('admin-mfa-verify');
  await expect(form).toBeVisible();
  await form.getByTestId('admin-mfa-code').fill(code);
  await form.getByTestId('admin-mfa-submit').click();
}

/** Signs in through the screens: password, then the authenticator code. Ends on the admin page asked for. */
export async function signInStaffUi(page: Page, staff: Staff, path = '/admin'): Promise<void> {
  if (!staff.secret) throw new Error('This account has no second factor yet; enrol it through the sign-in screens');
  // Opening the page itself is the realistic route: the guard sends an anonymous visitor to sign in and back.
  await page.goto(path);
  await submitStaffPassword(page, staff);
  await submitStaffCode(page, await mfaCode(staff.secret));
  await expectAdminReady(page, staff);
}

/**
 * Signs the page's browser context in as staff without the screens (for tests that are not
 * about signing in): the same two requests the screens make, sent through the web origin so the
 * httpOnly refresh cookie lands in the context. The page then restores the session by itself.
 */
export async function openAdminAs(page: Page, staff: Staff, path = '/admin'): Promise<void> {
  if (!staff.secret) throw new Error('This account has no second factor yet');
  const http = page.context().request;
  const login = await http.post(`${WEB_ORIGIN}/api/v1/auth/login`, { data: { email: staff.email, password: staff.password } });
  if (!login.ok()) throw new Error(`staff login failed: ${login.status()} ${await login.text()}`);
  const { accessToken } = (await login.json()) as { accessToken: string };
  const verify = await http.post(`${WEB_ORIGIN}/api/v1/auth/mfa/verify`, { data: { code: await mfaCode(staff.secret) }, headers: { Authorization: `Bearer ${accessToken}` } });
  if (!verify.ok()) throw new Error(`staff second factor failed: ${verify.status()} ${await verify.text()}`);
  await page.goto(path);
  await expectAdminReady(page, staff);
}

/** A second-factor-verified access token for calling the API as this member of staff (15 minutes). */
export async function staffToken(staff: Staff): Promise<string> {
  if (!staff.secret) throw new Error('This account has no second factor yet');
  const http = await playwrightRequest.newContext();
  try {
    const login = await http.post(`${API_BASE}/auth/login`, { data: { email: staff.email, password: staff.password } });
    if (!login.ok()) throw new Error(`staff login failed: ${login.status()} ${await login.text()}`);
    const { accessToken } = (await login.json()) as { accessToken: string };
    const verify = await http.post(`${API_BASE}/auth/mfa/verify`, { data: { code: await mfaCode(staff.secret) }, headers: { Authorization: `Bearer ${accessToken}` } });
    if (!verify.ok()) throw new Error(`staff second factor failed: ${verify.status()} ${await verify.text()}`);
    return accessToken;
  } finally {
    await http.dispose();
  }
}

/** The API as this member of staff. Dispose it when done. */
export async function staffApi(staff: Staff): Promise<Api> {
  return Api.as({ token: await staffToken(staff) });
}

export async function signOutStaff(page: Page): Promise<void> {
  await page.getByTestId('admin-sign-out').click();
  await expect(page.getByTestId('admin-sign-in')).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/sign-in/);
}
