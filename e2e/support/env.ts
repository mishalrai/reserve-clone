import os from 'node:os';
import path from 'node:path';

/**
 * One place for everything the end-to-end environment needs. The stack is isolated from the
 * developers' own: its own database, ports, upload directory and Next.js build directory.
 */
export const REPO_ROOT = path.resolve(__dirname, '..', '..');
export const API_DIR = path.join(REPO_ROOT, 'apps', 'api');
export const WEB_DIR = path.join(REPO_ROOT, 'apps', 'web');

export const API_PORT = Number(process.env.E2E_API_PORT ?? 4200);
export const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 3200);
export const API_ORIGIN = `http://localhost:${API_PORT}`;
export const WEB_ORIGIN = `http://localhost:${WEB_PORT}`;
export const API_BASE = `${API_ORIGIN}/api/v1`;

export const DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? `postgresql://${os.userInfo().username}@localhost:5432/sawari_e2e?schema=public`;

/** `dev` runs `next dev`; `prod` builds and serves the production bundle. */
export const WEB_MODE: 'dev' | 'prod' = process.env.E2E_WEB_MODE === 'prod' ? 'prod' : 'dev';
export const NEXT_DIST_DIR = '.next-e2e';

/** Test-only secrets: long enough for the API's validation, meaningless anywhere else. */
export const API_ENV: Record<string, string> = {
  DATABASE_URL,
  PORT: String(API_PORT),
  WEB_ORIGIN,
  RATE_LIMIT_DISABLED: 'true',
  PAYMENT_SIMULATOR: 'true',
  EMAIL_DRIVER: 'log',
  SMS_DRIVER: 'log',
  STORAGE_LOCAL_DIR: './storage-e2e',
  NODE_ENV: 'development',
  JWT_ACCESS_SECRET: 'e2e-only-access-secret-0123456789-abcdefghijklmnopqrstuvwxyz',
  DATA_ENCRYPTION_KEY: 'e2e-only-data-encryption-key-0123456789-abcdefghijklmnopqrstuv',
};

export const WEB_ENV: Record<string, string> = {
  NEXT_DIST_DIR,
  API_ORIGIN,
  NEXT_TELEMETRY_DISABLED: '1',
};

export const PASSWORD = 'violet-anchor-93-river';
export const PROMO_CODE = 'WELCOME10';
