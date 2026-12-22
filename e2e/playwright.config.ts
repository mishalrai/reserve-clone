import { defineConfig, devices } from '@playwright/test';
import { API_BASE, API_DIR, API_ENV, WEB_DIR, WEB_ENV, WEB_MODE, WEB_ORIGIN, WEB_PORT } from './support/env';

/**
 * End-to-end suite: the customer site (tests/*.spec.ts) and the admin dashboard (tests/admin/).
 *
 *   pnpm --filter @sawari/e2e test            everything (needs the PostgreSQL database sawari_e2e)
 *   pnpm --filter @sawari/e2e test:chromium   the Chromium project only
 *   E2E_WEB_MODE=prod pnpm --filter @sawari/e2e test   against a production build of the web app
 *
 * The API (port 4200) and the web app (port 3200) are started here against an isolated
 * database, upload directory and Next.js build directory; a stack that is already running on
 * those ports is reused outside CI.
 */
/** Viewport projects: tests/responsive/ (customer pages) and tests/admin/responsive/ (admin pages). */
const RESPONSIVE = /responsive\/.*\.spec\.ts/;
/**
 * The two main regressions, tests/journey.spec.ts (customer) and tests/admin/journey.spec.ts
 * (admin), run in every browser; everything else in Chromium only.
 */
const CROSS_BROWSER = /journey\.spec\.ts/;

const viewport = (name: string, width: number, height: number) => ({
  name,
  testMatch: RESPONSIVE,
  use: { ...devices['Desktop Chrome'], viewport: { width, height }, hasTouch: width < 1024, isMobile: false },
});

export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  globalSetup: './global-setup.ts',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : process.env.CI ? 2 : 4,
  // `next dev` compiles a route the first time it is opened, so the limits are generous.
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: WEB_ORIGIN,
    actionTimeout: 20_000,
    navigationTimeout: 60_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    locale: 'en-GB',
    // The site shows Kathmandu time whatever the visitor's zone is; a far-away zone proves it.
    timezoneId: 'America/Los_Angeles',
  },
  projects: [
    { name: 'chromium', testIgnore: RESPONSIVE, use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', testMatch: CROSS_BROWSER, use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', testMatch: CROSS_BROWSER, use: { ...devices['Desktop Safari'] } },
    viewport('mobile-390', 390, 844),
    viewport('tablet-768', 768, 1024),
    viewport('desktop-1280', 1280, 800),
  ],
  webServer: [
    {
      name: 'api',
      // Not watch mode: other engineers edit the API while this runs.
      command: 'pnpm exec prisma migrate deploy && pnpm exec nest start',
      cwd: API_DIR,
      env: API_ENV,
      url: `${API_BASE}/health/live`,
      reuseExistingServer: !process.env.CI,
      timeout: 240_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      name: 'web',
      command: WEB_MODE === 'prod' ? `pnpm exec next build && pnpm exec next start -p ${WEB_PORT}` : `pnpm exec next dev -p ${WEB_PORT}`,
      cwd: WEB_DIR,
      env: WEB_ENV,
      url: WEB_ORIGIN,
      reuseExistingServer: !process.env.CI,
      timeout: 420_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  ],
});
