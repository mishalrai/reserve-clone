import { Role } from '@prisma/client';
import { resetDb, Signed, signInStaff, signUpCustomer, TestApp } from './helpers';
import { ADMIN_CONTROLLERS, API, createManageApp, declaredRoutes, PUBLIC_CONTENT_CONTROLLERS } from './manage-helpers';

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
type Perm =
  | 'catalog.manage' | 'pricing.manage' | 'promotions.manage' | 'users.view' | 'users.manage' | 'users.roles'
  | 'audit.view' | 'settings.manage' | 'reports.view' | 'dashboard.view' | 'content.manage';

const STAFF: Role[] = ['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'FINANCE_MANAGER', 'SUPPORT_AGENT'];

/**
 * Who may do what, written out by hand from the role descriptions. It deliberately does not
 * import the application's permission table: this is the expectation the table is tested against.
 */
const HOLDERS: Record<Perm, Role[]> = {
  'catalog.manage': ['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER'],
  'pricing.manage': ['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER'],
  'promotions.manage': ['SUPER_ADMIN', 'ADMIN', 'FINANCE_MANAGER'],
  'users.view': ['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'FINANCE_MANAGER', 'SUPPORT_AGENT'],
  'users.manage': ['SUPER_ADMIN', 'ADMIN'],
  'users.roles': ['SUPER_ADMIN'],
  'audit.view': ['SUPER_ADMIN', 'ADMIN'],
  'settings.manage': ['SUPER_ADMIN'],
  'reports.view': ['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'FINANCE_MANAGER'],
  'dashboard.view': ['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'FINANCE_MANAGER', 'SUPPORT_AGENT'],
  'content.manage': ['SUPER_ADMIN', 'ADMIN'],
};

/** Every new admin route and the permissions it needs. `x` stands for any id. */
const ROUTES: [Method, string, Perm[]][] = [
  // catalogue
  ['GET', '/admin/locations', ['catalog.manage']],
  ['POST', '/admin/locations', ['catalog.manage']],
  ['PATCH', '/admin/locations/x', ['catalog.manage']],
  ['POST', '/admin/locations/x/deactivate', ['catalog.manage']],
  ['GET', '/admin/routes', ['catalog.manage']],
  ['POST', '/admin/routes', ['catalog.manage']],
  ['PATCH', '/admin/routes/x', ['catalog.manage']],
  ['PUT', '/admin/routes/x/fares/x', ['pricing.manage']],
  ['DELETE', '/admin/routes/x/fares/x', ['pricing.manage']],
  ['GET', '/admin/vehicle-types', ['catalog.manage']],
  ['POST', '/admin/vehicle-types', ['catalog.manage', 'pricing.manage']],
  ['PATCH', '/admin/vehicle-types/x', ['catalog.manage']],
  ['GET', '/admin/hourly-plans', ['catalog.manage']],
  ['POST', '/admin/hourly-plans', ['catalog.manage']],
  ['PATCH', '/admin/hourly-plans/x', ['catalog.manage']],
  ['PUT', '/admin/hourly-plans/x/prices/x', ['pricing.manage']],
  ['DELETE', '/admin/hourly-plans/x/prices/x', ['pricing.manage']],
  ['GET', '/admin/tour-packages', ['catalog.manage']],
  ['GET', '/admin/tour-packages/x', ['catalog.manage']],
  ['POST', '/admin/tour-packages', ['catalog.manage']],
  ['PATCH', '/admin/tour-packages/x', ['catalog.manage']],
  ['DELETE', '/admin/tour-packages/x', ['catalog.manage']],
  ['POST', '/admin/tour-packages/x/image', ['catalog.manage']],
  ['PUT', '/admin/tour-packages/x/prices/x', ['pricing.manage']],
  ['DELETE', '/admin/tour-packages/x/prices/x', ['pricing.manage']],
  ['GET', '/admin/hot-deals', ['catalog.manage']],
  ['POST', '/admin/hot-deals', ['catalog.manage', 'pricing.manage']],
  ['POST', '/admin/hot-deals/x/cancel', ['catalog.manage']],
  // promotions
  ['GET', '/admin/promotions', ['promotions.manage']],
  ['POST', '/admin/promotions', ['promotions.manage']],
  ['PATCH', '/admin/promotions/x', ['promotions.manage']],
  ['POST', '/admin/promotions/x/deactivate', ['promotions.manage']],
  ['GET', '/admin/promotions/x/redemptions', ['promotions.manage']],
  // users
  ['GET', '/admin/users', ['users.view']],
  ['GET', '/admin/users/x', ['users.view']],
  ['POST', '/admin/users/staff', ['users.roles']],
  ['POST', '/admin/users/x/suspend', ['users.manage']],
  ['POST', '/admin/users/x/reactivate', ['users.manage']],
  ['PATCH', '/admin/users/x/role', ['users.roles']],
  ['POST', '/admin/users/x/mfa-reset', ['users.roles']],
  ['POST', '/admin/users/x/invite', ['users.roles']],
  // audit, settings, reports, dashboard
  ['GET', '/admin/audit-logs', ['audit.view']],
  ['GET', '/admin/settings', ['settings.manage']],
  ['PATCH', '/admin/settings', ['settings.manage']],
  ['GET', '/admin/reports/bookings', ['reports.view']],
  ['GET', '/admin/reports/revenue', ['reports.view']],
  ['GET', '/admin/reports/top-routes', ['reports.view']],
  ['GET', '/admin/reports/vehicle-utilisation', ['reports.view']],
  ['GET', '/admin/dashboard', ['dashboard.view']],
  // content
  ['GET', '/admin/content/pages', ['content.manage']],
  ['GET', '/admin/content/pages/x', ['content.manage']],
  ['POST', '/admin/content/pages', ['content.manage']],
  ['PATCH', '/admin/content/pages/x', ['content.manage']],
  ['DELETE', '/admin/content/pages/x', ['content.manage']],
  ['GET', '/admin/content/faqs', ['content.manage']],
  ['POST', '/admin/content/faqs', ['content.manage']],
  ['PATCH', '/admin/content/faqs/x', ['content.manage']],
  ['DELETE', '/admin/content/faqs/x', ['content.manage']],
  ['GET', '/admin/newsletter/subscribers', ['content.manage']],
];

const isMutation = (m: Method) => m !== 'GET';

describe('authorisation of the management API', () => {
  let t: TestApp;
  let customer: Signed;
  const staff = {} as Record<Role, Signed>;

  beforeAll(async () => {
    t = await createManageApp();
    await resetDb(t);
    customer = await signUpCustomer(t);
    for (const role of STAFF) staff[role] = await signInStaff(t, role);
  });
  afterAll(() => t.close());

  const call = (method: Method, path: string, headers: Record<string, string> = {}) => {
    const url = `${API}${path.replace(/\/x(?=\/|$)/g, '/does-not-exist')}`;
    const req = { GET: t.http.get(url), POST: t.http.post(url), PATCH: t.http.patch(url), PUT: t.http.put(url), DELETE: t.http.delete(url) }[method];
    return req.set(headers);
  };

  it('the table below covers every admin route the new controllers declare, and each declares permissions', () => {
    const declared = declaredRoutes(ADMIN_CONTROLLERS);
    expect(declared.length).toBeGreaterThan(50);
    for (const r of declared) {
      expect(r.path.startsWith('/admin/')).toBe(true);
      expect(r.rule?.kind).toBe('permissions');
    }
    const key = (m: string, p: string) => `${m} ${p}`;
    expect(declared.map((r) => key(r.method, r.path)).sort()).toEqual(ROUTES.map(([m, p]) => key(m, p)).sort());
    // And the permissions each route declares are the ones this table expects.
    for (const [m, p, perms] of ROUTES) {
      const rule = declared.find((r) => r.method === m && r.path === p)!.rule;
      expect(rule?.kind === 'permissions' ? [...rule.permissions].sort() : null).toEqual([...perms].sort());
    }
  });

  it('the public content routes are the only ones open without signing in', () => {
    const open = declaredRoutes(PUBLIC_CONTENT_CONTROLLERS);
    expect(open.map((r) => `${r.method} ${r.path}`).sort()).toEqual(['GET /content/faqs', 'GET /content/pages/x', 'POST /newsletter']);
    expect(open.every((r) => r.rule?.kind === 'public')).toBe(true);
  });

  describe.each(ROUTES)('%s %s', (method, path, perms) => {
    it('401 without a session or with a bad token', async () => {
      await call(method, path).expect(401);
      await call(method, path, { Authorization: 'Bearer not-a-token' }).expect(401);
    });

    it('403 for a customer', async () => {
      await call(method, path, customer.auth).expect(403);
    });

    it.each(STAFF)('%s is let in only with the permission', async (role) => {
      const allowed = perms.every((p) => HOLDERS[p].includes(role));
      const res = await call(method, path, staff[role].auth);
      if (allowed) expect([401, 403]).not.toContain(res.status);
      else expect(res.status).toBe(403);
    });
  });

  describe('role boundaries', () => {
    const denied = (role: Role) => ROUTES.filter(([, , perms]) => !perms.every((p) => HOLDERS[p].includes(role)));
    const paths = (rows: [Method, string, Perm[]][]) => rows.map(([m, p]) => `${m} ${p}`);

    it('a support agent cannot change anything', () => {
      const mutations = ROUTES.filter(([m]) => isMutation(m));
      expect(mutations.length).toBeGreaterThan(30);
      expect(paths(denied('SUPPORT_AGENT'))).toEqual(expect.arrayContaining(paths(mutations)));
    });

    it('finance cannot manage the catalogue or prices', () => {
      const catalogue = ROUTES.filter(([, , perms]) => perms.includes('catalog.manage') || perms.includes('pricing.manage'));
      expect(catalogue.length).toBeGreaterThan(20);
      expect(paths(denied('FINANCE_MANAGER'))).toEqual(expect.arrayContaining(paths(catalogue)));
    });

    it('operations cannot manage promotions, settings, content, roles or accounts', () => {
      const off = ROUTES.filter(([m, p]) => /^\/admin\/(promotions|settings|content|newsletter|audit-logs)/.test(p) || (p.startsWith('/admin/users') && isMutation(m)));
      expect(paths(denied('OPERATIONS_MANAGER'))).toEqual(expect.arrayContaining(paths(off)));
    });

    it('an admin cannot change roles, create staff, reset second factors or touch settings', () => {
      expect(paths(denied('ADMIN')).sort()).toEqual(
        ['GET /admin/settings', 'PATCH /admin/settings', 'PATCH /admin/users/x/role', 'POST /admin/users/staff', 'POST /admin/users/x/mfa-reset', 'POST /admin/users/x/invite'].sort(),
      );
    });

    it('a denied mutation with a valid body changes nothing', async () => {
      const ktm = await t.prisma.location.create({ data: { name: 'Kathmandu', district: 'Kathmandu', type: 'CITY' } });
      const before = await t.prisma.auditLog.count();
      await t.http.post(`${API}/admin/locations`).set(staff.FINANCE_MANAGER.auth).send({ name: 'Bhaktapur', district: 'Bhaktapur', type: 'CITY' }).expect(403);
      await t.http.post(`${API}/admin/locations/${ktm.id}/deactivate`).set(staff.SUPPORT_AGENT.auth).expect(403);
      await t.http.post(`${API}/admin/promotions`).set(staff.OPERATIONS_MANAGER.auth)
        .send({ code: 'OPS10', description: 'x', type: 'PERCENT', value: 10, startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + 86_400_000).toISOString() }).expect(403);
      await t.http.patch(`${API}/admin/settings`).set(staff.ADMIN.auth).send({ holdMinutes: 10 }).expect(403);
      await t.http.patch(`${API}/admin/users/${customer.id}/role`).set(staff.ADMIN.auth).send({ role: 'ADMIN' }).expect(403);
      await t.http.post(`${API}/admin/users/${customer.id}/suspend`).set(staff.OPERATIONS_MANAGER.auth).expect(403);
      await t.http.post(`${API}/admin/content/pages`).set(staff.FINANCE_MANAGER.auth).send({ slug: 'terms', title: 'Terms', bodyMd: 'x' }).expect(403);
      expect(await t.prisma.location.count()).toBe(1);
      expect((await t.prisma.location.findUniqueOrThrow({ where: { id: ktm.id } })).isActive).toBe(true);
      expect(await t.prisma.promoCode.count()).toBe(0);
      expect(await t.prisma.setting.count()).toBe(0);
      expect(await t.prisma.contentPage.count()).toBe(0);
      expect(await t.prisma.user.findUniqueOrThrow({ where: { id: customer.id } })).toMatchObject({ role: 'CUSTOMER', status: 'ACTIVE' });
      expect(await t.prisma.auditLog.count()).toBe(before);
    });

    it('staff who have not passed the second factor get nothing', async () => {
      const login = await t.http.post(`${API}/auth/login`).send({ email: staff.SUPER_ADMIN.email, password: 'violet-anchor-93-river' }).expect(200);
      const res = await t.http.get(`${API}/admin/users`).set('Authorization', `Bearer ${login.body.accessToken}`).expect(403);
      expect(res.body.code).toBe('MFA_REQUIRED');
    });
  });
});
