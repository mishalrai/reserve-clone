import { execFileSync } from 'node:child_process';
import { request } from '@playwright/test';
import { closeDb, resetTransactionalData } from './support/db';
import { API_BASE, API_DIR, DATABASE_URL, WEB_MODE, WEB_ORIGIN } from './support/env';

const pnpm = (args: string[]): void => {
  execFileSync('pnpm', args, { cwd: API_DIR, env: { ...process.env, DATABASE_URL, NODE_ENV: 'development' }, stdio: ['ignore', 'pipe', 'inherit'] });
};

/**
 * Brings the dedicated database to a known state: schema migrated, whatever earlier runs
 * booked cleared away, and the synthetic catalogue seeded (the seed is idempotent and moves
 * the hot-deal windows forward to today).
 */
export default async function globalSetup(): Promise<void> {
  pnpm(['exec', 'prisma', 'migrate', 'deploy']);
  try {
    await resetTransactionalData();
  } finally {
    await closeDb();
  }
  pnpm(['run', 'db:seed']);

  const http = await request.newContext();
  try {
    const health = await http.get(`${API_BASE}/health/ready`);
    if (!health.ok()) throw new Error(`API is not ready: ${health.status()} ${await health.text()}`);
    const methods = await http.get(`${API_BASE}/search/vehicles`, { failOnStatusCode: false });
    if (methods.status() >= 500) throw new Error(`API search endpoint is failing: ${methods.status()}`);
    if (WEB_MODE === 'dev') {
      // `next dev` compiles each route on first use. Doing that once here keeps the first
      // test to open a page from paying for it inside its own time limit.
      const routes = ['/', '/search', '/hot-deals', '/sign-in', '/register', '/reset-password', '/checkout/warmup', '/account/bookings', '/account/bookings/warmup', '/account/profile', '/payment/connectips/success', '/payment/connectips/failure'];
      // The admin area is a separate set of routes; each is compiled here once as well.
      const admin = ['', '/sign-in', '/accept-invite', '/bookings', '/bookings/warmup', '/verification', '/fleet/vehicles', '/fleet/vehicles/new', '/fleet/vehicles/warmup', '/fleet/suppliers', '/fleet/drivers', '/catalogue/locations', '/catalogue/routes', '/catalogue/vehicle-types', '/catalogue/hourly-plans', '/catalogue/tour-packages', '/catalogue/hot-deals', '/finance/payments', '/finance/refunds', '/promotions', '/reports', '/content/pages', '/content/faqs', '/content/newsletter', '/users', '/users/warmup', '/audit', '/settings'].map((r) => `/admin${r}`);
      for (const route of [...routes, '/contact', ...admin]) await http.get(`${WEB_ORIGIN}${route}`, { timeout: 120_000, failOnStatusCode: false });
    }
  } finally {
    await http.dispose();
  }
}
