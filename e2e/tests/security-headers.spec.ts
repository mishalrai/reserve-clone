import { WEB_MODE, WEB_ORIGIN } from '../support/env';
import { expect, test } from '../support/fixtures';

/**
 * Response headers on the web origin. The Content-Security-Policy differs between `next dev`
 * (which needs eval for its tooling) and a production build, so the strictest checks run only
 * with E2E_WEB_MODE=prod.
 */
const PAGES = ['/', '/search', '/sign-in', '/account/bookings', '/checkout/anything', '/hot-deals', '/payment/connectips/success', '/no-such-page'];
const directives = (csp: string): Record<string, string> =>
  Object.fromEntries(csp.split(';').map((d) => d.trim()).filter(Boolean).map((d) => [d.split(/\s+/)[0]!, d.split(/\s+/).slice(1).join(' ')]));

for (const path of PAGES) {
  test(`security headers on ${path}`, async ({ request }) => {
    const res = await request.get(`${WEB_ORIGIN}${path}`, { failOnStatusCode: false });
    const h = res.headers();
    const csp = h['content-security-policy'];
    expect(csp, 'Content-Security-Policy header').toBeTruthy();
    const d = directives(csp!);
    expect(d['default-src']).toBe("'self'");
    expect(d['frame-ancestors']).toBe("'none'");
    expect(d['object-src']).toBe("'none'");
    expect(d['base-uri']).toBe("'self'");
    // Forms may post to this site and the bank's hosted page, nowhere else.
    expect(d['form-action']).toMatch(/^'self'( https:\/\/[a-z.]*connectips\.com)*$/);
    expect(csp).not.toContain('*');
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['x-frame-options']).toBe('DENY');
    expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(h['x-powered-by']).toBeUndefined();
  });
}

test('production build: the policy has no unsafe-eval, no websocket allowance, and HSTS is sent', async ({ request }) => {
  test.skip(WEB_MODE !== 'prod', 'next dev needs eval and a websocket for its own tooling; run with E2E_WEB_MODE=prod');
  const res = await request.get(`${WEB_ORIGIN}/`);
  const h = res.headers();
  const d = directives(h['content-security-policy']!);
  expect(h['content-security-policy']).not.toContain('unsafe-eval');
  expect(d['script-src']).toBe("'self' 'unsafe-inline'");
  expect(d['connect-src']).toBe("'self'");
  expect(h['content-security-policy']).toContain('upgrade-insecure-requests');
  expect(h['strict-transport-security']).toMatch(/max-age=\d{8,}/);
});

test('API responses through the web origin carry the API’s own restrictive headers', async ({ request }) => {
  const res = await request.get(`${WEB_ORIGIN}/api/v1/health/live`);
  expect(res.ok()).toBe(true);
  const h = res.headers();
  expect(h['content-security-policy']).toContain("default-src 'none'");
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['x-powered-by']).toBeUndefined();
});

test('the refresh endpoint refuses a request sent from another site', async ({ request }) => {
  const res = await request.post(`${WEB_ORIGIN}/api/v1/auth/refresh`, { headers: { Origin: 'https://evil.example.test' }, failOnStatusCode: false });
  expect(res.status()).toBe(403);
  const out = await request.post(`${WEB_ORIGIN}/api/v1/auth/logout`, { headers: { Origin: 'https://evil.example.test' }, failOnStatusCode: false });
  expect(out.status()).toBe(403);
});

for (const path of ['/api/docs', '/api/docs-json', '/api/docs/swagger-ui-init.js']) {
  test(`production build: API documentation is not reachable through the web origin (${path})`, async ({ request }) => {
    test.skip(WEB_MODE !== 'prod', 'only meaningful against a production build; run with E2E_WEB_MODE=prod');
    // FINDING (apps/web/next.config.ts): the web app rewrites all of /api/* to the API, including
    // /api/docs, and has no rule of its own for the documentation. The only thing keeping Swagger
    // off the public origin is the API's NODE_ENV check in apps/api/src/main.ts. The e2e API has to
    // run with NODE_ENV=development (the payment simulator and log mail driver refuse production),
    // so here the production web build serves the full API documentation. Remove this marker once
    // the web origin stops forwarding /api/docs (for example by proxying only /api/v1/*).
    test.fail(true, 'Web origin forwards /api/docs to the API; docs are public whenever the API runs in development mode');
    const res = await request.get(`${WEB_ORIGIN}${path}`, { failOnStatusCode: false, maxRedirects: 0 });
    expect(res.status(), `${path} answered ${res.status()} through the web origin`).toBeGreaterThanOrEqual(400);
    expect(await res.text()).not.toMatch(/swagger|openapi/i);
  });
}
