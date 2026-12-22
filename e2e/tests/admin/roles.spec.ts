import { ROLE_PERMISSIONS, type Permission } from '../../../apps/api/src/rbac/permissions';
import { ktmDay } from '../../support/admin';
import type { Api } from '../../support/api';
import { expect, test } from '../../support/fixtures';
import { createStaff, openAdminAs, staffApi, type StaffRole } from '../../support/staff';

/**
 * What each role may see is decided by the API's permission table (apps/api/src/rbac/permissions.ts),
 * which is imported here; nothing is read from the web app's own navigation list. Each section
 * is described by the permission its API endpoint demands, so the test fails if the screen and
 * the server ever disagree about who may see what.
 */
interface Section {
  /** `admin-nav-<key>` in the sidebar. */
  key: string;
  href: string;
  /** The permission the API demands for this section's list endpoint. */
  permission: Permission;
  /** A read of that endpoint. */
  endpoint: string;
}

const today = ktmDay(new Date());
const SECTIONS: Section[] = [
  { key: 'dashboard', href: '/admin', permission: 'dashboard.view', endpoint: '/admin/dashboard' },
  { key: 'bookings', href: '/admin/bookings', permission: 'bookings.view', endpoint: '/admin/bookings' },
  { key: 'verification', href: '/admin/verification', permission: 'verification.review', endpoint: '/admin/documents' },
  { key: 'vehicles', href: '/admin/fleet/vehicles', permission: 'vehicles.view', endpoint: '/admin/vehicles' },
  { key: 'suppliers', href: '/admin/fleet/suppliers', permission: 'vehicles.view', endpoint: '/admin/suppliers' },
  { key: 'drivers', href: '/admin/fleet/drivers', permission: 'drivers.manage', endpoint: '/admin/drivers' },
  { key: 'locations', href: '/admin/catalogue/locations', permission: 'catalog.manage', endpoint: '/admin/locations' },
  { key: 'routes', href: '/admin/catalogue/routes', permission: 'catalog.manage', endpoint: '/admin/routes' },
  { key: 'vehicle-types', href: '/admin/catalogue/vehicle-types', permission: 'catalog.manage', endpoint: '/admin/vehicle-types' },
  { key: 'hourly-plans', href: '/admin/catalogue/hourly-plans', permission: 'catalog.manage', endpoint: '/admin/hourly-plans' },
  { key: 'tour-packages', href: '/admin/catalogue/tour-packages', permission: 'catalog.manage', endpoint: '/admin/tour-packages' },
  { key: 'hot-deals', href: '/admin/catalogue/hot-deals', permission: 'catalog.manage', endpoint: '/admin/hot-deals' },
  { key: 'payments', href: '/admin/finance/payments', permission: 'payments.view', endpoint: '/admin/payments' },
  { key: 'refunds', href: '/admin/finance/refunds', permission: 'refunds.view', endpoint: '/admin/refunds' },
  { key: 'promotions', href: '/admin/promotions', permission: 'promotions.manage', endpoint: '/admin/promotions' },
  { key: 'reports', href: '/admin/reports', permission: 'reports.view', endpoint: `/admin/reports/bookings?from=${today}&to=${today}` },
  { key: 'pages', href: '/admin/content/pages', permission: 'content.manage', endpoint: '/admin/content/pages' },
  { key: 'faqs', href: '/admin/content/faqs', permission: 'content.manage', endpoint: '/admin/content/faqs' },
  { key: 'newsletter', href: '/admin/content/newsletter', permission: 'content.manage', endpoint: '/admin/newsletter/subscribers' },
  { key: 'users', href: '/admin/users', permission: 'users.view', endpoint: '/admin/users' },
  { key: 'audit', href: '/admin/audit', permission: 'audit.view', endpoint: '/admin/audit-logs' },
  { key: 'settings', href: '/admin/settings', permission: 'settings.manage', endpoint: '/admin/settings' },
];

/** Changes each permission guards, tried with ids that do not exist: the permission check comes first. */
const WRITES: { permission: Permission; method: 'POST' | 'PATCH' | 'PUT'; path: string; body?: unknown }[] = [
  { permission: 'bookings.manage', method: 'POST', path: '/admin/bookings/nope/approve' },
  { permission: 'bookings.manage', method: 'POST', path: '/admin/bookings/nope/cancel', body: { reason: 'not allowed' } },
  { permission: 'payments.record', method: 'POST', path: '/admin/bookings/nope/cash', body: { amountPaisa: 100 } },
  { permission: 'payments.reconcile', method: 'POST', path: '/admin/payments/nope/reconcile' },
  { permission: 'refunds.decide', method: 'POST', path: '/admin/refunds/nope/decision', body: { approve: true } },
  { permission: 'refunds.decide', method: 'POST', path: '/admin/refunds/nope/settle', body: { reference: 'REF-1' } },
  { permission: 'verification.review', method: 'POST', path: '/admin/documents/nope/review', body: { approve: true } },
  { permission: 'vehicles.manage', method: 'PATCH', path: '/admin/vehicles/nope', body: { status: 'ACTIVE' } },
  { permission: 'pricing.manage', method: 'PUT', path: '/admin/vehicles/nope/fares/nope', body: { oneWayPaisa: 1, roundTripPaisa: 1, extraDayPaisa: 0 } },
  { permission: 'drivers.manage', method: 'POST', path: '/admin/drivers', body: {} },
  { permission: 'promotions.manage', method: 'POST', path: '/admin/promotions/nope/deactivate' },
  { permission: 'content.manage', method: 'PATCH', path: '/admin/content/pages/nope', body: { title: 'x' } },
  { permission: 'users.manage', method: 'POST', path: '/admin/users/nope/suspend' },
  { permission: 'users.roles', method: 'PATCH', path: '/admin/users/nope/role', body: { role: 'SUPER_ADMIN' } },
  // Deliberately invalid bodies: a role that is allowed gets a validation error instead of making a change.
  { permission: 'users.roles', method: 'POST', path: '/admin/users/staff', body: { email: 'not-an-email', fullName: 'Not Allowed', role: 'SUPER_ADMIN' } },
  { permission: 'settings.manage', method: 'PATCH', path: '/admin/settings', body: { holdMinutes: 'six' } },
];

const ROLES: StaffRole[] = ['SUPER_ADMIN', 'FINANCE_MANAGER', 'OPERATIONS_MANAGER', 'SUPPORT_AGENT'];

for (const role of ROLES) {
  const granted = new Set<Permission>(ROLE_PERMISSIONS[role]);
  const allowed = SECTIONS.filter((s) => granted.has(s.permission));
  const forbidden = SECTIONS.filter((s) => !granted.has(s.permission));

  test.describe(`${role}`, () => {
    test(`sees exactly the ${allowed.length} navigation items its permissions allow`, async ({ page }) => {
      test.slow();
      const staff = await createStaff(role);
      await openAdminAs(page, staff);
      const links = page.getByTestId('admin-sidebar').locator('[data-testid^="admin-nav-"]');
      await expect(links.first()).toBeVisible();
      const shown = await links.evaluateAll((els) => els.map((el) => ({ key: el.getAttribute('data-testid')!.replace('admin-nav-', ''), href: el.getAttribute('href') })));
      expect(shown.map((s) => s.key).sort()).toEqual(allowed.map((s) => s.key).sort());
      // Each item leads where its section lives.
      for (const s of shown) expect(s.href, s.key).toBe(SECTIONS.find((x) => x.key === s.key)!.href);

      // Every section the role may see opens without the no-access notice.
      for (const s of allowed) {
        await page.getByTestId('admin-sidebar').getByTestId(`admin-nav-${s.key}`).click();
        await expect(page.getByTestId('admin-sidebar').getByTestId(`admin-nav-${s.key}`), s.key).toHaveAttribute('aria-current', 'page');
        await expect(page.getByTestId('admin-page-title'), s.key).toBeVisible();
        await expect(page.getByTestId('admin-forbidden'), s.key).toHaveCount(0);
      }
    });

    test(`is shown the no-access state on each of the ${forbidden.length} sections it may not see`, async ({ page }) => {
      test.skip(forbidden.length === 0, 'This role may see every section');
      test.slow();
      const staff = await createStaff(role);
      await openAdminAs(page, staff);
      const refused: string[] = [];
      const served: string[] = [];
      page.on('response', (r) => {
        const path = new URL(r.url()).pathname;
        if (!path.startsWith('/api/v1/admin/')) return;
        (r.status() === 403 ? refused : r.ok() ? served : []).push(`${r.request().method()} ${path}`);
      });
      for (const s of forbidden) {
        await page.goto(s.href);
        const notice = page.getByTestId('admin-forbidden');
        await expect(notice, s.href).toBeVisible();
        await expect(notice, s.href).toContainText('You do not have access to this section');
        // No data, and no way to it: the section's table and its "add" buttons are not on the page.
        await expect(page.getByTestId('admin-content').getByRole('table'), s.href).toHaveCount(0);
        await expect(page.getByTestId('admin-sidebar').getByTestId(`admin-nav-${s.key}`), s.href).toHaveCount(0);
      }
      // The screens did not ask the server for anything it then handed over.
      const forbiddenPaths = forbidden.map((s) => `/api/v1${s.endpoint.split('?')[0]}`);
      expect(served.filter((line) => forbiddenPaths.some((p) => line.endsWith(p)))).toEqual([]);
    });

    test('the API refuses what the role may not do, whatever the screens show', async () => {
      const staff = await createStaff(role);
      const api: Api = await staffApi(staff);
      try {
        for (const s of SECTIONS) {
          const res = await api.raw('GET', s.endpoint);
          if (granted.has(s.permission)) expect(res.status(), `GET ${s.endpoint} as ${role}`).toBe(200);
          else {
            expect(res.status(), `GET ${s.endpoint} as ${role}`).toBe(403);
            expect(await res.text(), `GET ${s.endpoint} as ${role}`).not.toContain('"items"');
          }
        }
        for (const w of WRITES) {
          const res = await api.raw(w.method, w.path, w.body, w.path.endsWith('/cash') ? { 'Idempotency-Key': 'e2e-forbidden-0001' } : {});
          if (granted.has(w.permission)) expect(res.status(), `${w.method} ${w.path} as ${role}`).not.toBe(403);
          else expect(res.status(), `${w.method} ${w.path} as ${role}`).toBe(403);
        }
      } finally {
        await api.dispose();
      }
    });
  });
}

test('a role cannot be raised by its holder: a support agent asking for super admin is refused and stays a support agent', async ({ page }) => {
  const staff = await createStaff('SUPPORT_AGENT');
  const api = await staffApi(staff);
  try {
    const res = await api.raw('PATCH', `/admin/users/${staff.id}/role`, { role: 'SUPER_ADMIN' });
    expect(res.status()).toBe(403);
  } finally {
    await api.dispose();
  }
  await openAdminAs(page, staff, '/admin/settings');
  await expect(page.getByTestId('admin-user-role')).toHaveText('Support agent');
  await expect(page.getByTestId('admin-forbidden')).toBeVisible();
});
