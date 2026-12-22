import { totp } from '../src/auth/totp';
import { Catalog, seedCatalog } from './fixtures';
import { lastMessage, PASSWORD, resetDb, Signed, signInStaff, signUpCustomer, TestApp } from './helpers';
import { ADMIN, API, createManageApp, makeBooking, PNG } from './manage-helpers';

const SECRET_KEYS = ['passwordHash', 'mfaSecretEnc', 'mfaRecoveryCodes', 'googleSub', 'mfaLastUsedStep', 'failedLoginCount', 'mfaFailedCount'];

describe('user management', () => {
  let t: TestApp;
  let root: Signed & { secret: string };
  let admin: Signed;
  let customer: Signed;

  beforeAll(async () => {
    t = await createManageApp();
  });
  beforeEach(async () => {
    await resetDb(t);
    root = await signInStaff(t, 'SUPER_ADMIN');
    admin = await signInStaff(t, 'ADMIN');
    customer = await signUpCustomer(t, undefined, 'Sita Sharma');
  });
  afterAll(() => t.close());

  const me = (who: Signed) => t.http.get(`${API}/auth/me`).set(who.auth);
  const user = (id: string) => t.prisma.user.findUniqueOrThrow({ where: { id } });
  const audit = (action: string, targetId: string) => t.prisma.auditLog.findFirst({ where: { action, targetId } });

  describe('reading', () => {
    it('lists and searches customers and staff, and never returns secrets', async () => {
      await t.prisma.user.update({ where: { id: customer.id }, data: { googleSub: 'google-subject-123', mfaRecoveryCodes: ['recovery-code-abc'], phone: '+9779800000001' } });
      const all = await t.http.get(`${ADMIN}/users`).set(admin.auth).expect(200);
      expect(all.body).toMatchObject({ total: 3, page: 1, pageSize: 20 });
      const rows = await t.prisma.user.findMany();
      const text = JSON.stringify(all.body);
      for (const key of SECRET_KEYS) expect(text).not.toContain(key);
      for (const row of rows) {
        expect(text).not.toContain(row.passwordHash!);
        if (row.mfaSecretEnc) expect(text).not.toContain(row.mfaSecretEnc);
      }
      expect(text).not.toContain('google-subject-123');
      expect(text).not.toContain('recovery-code-abc');
      expect(Object.keys(all.body.items[0]).sort()).toEqual(
        ['createdAt', 'email', 'emailVerifiedAt', 'fullName', 'id', 'lockedUntil', 'marketingOptIn', 'mfaEnabled', 'phone', 'phoneVerifiedAt', 'role', 'status', 'updatedAt'].sort(),
      );

      const list = (query: object) => t.http.get(`${ADMIN}/users`).query(query).set(admin.auth).expect(200);
      expect((await list({ kind: 'customer' })).body.items.map((u: { id: string }) => u.id)).toEqual([customer.id]);
      expect((await list({ kind: 'staff' })).body.total).toBe(2);
      expect((await list({ role: 'SUPER_ADMIN' })).body.items[0]).toMatchObject({ id: root.id, mfaEnabled: true });
      expect((await list({ kind: 'customer', role: 'ADMIN' })).body.total).toBe(0);
      expect((await list({ search: 'sita' })).body.total).toBe(1);
      expect((await list({ search: customer.email.toUpperCase() })).body.total).toBe(1);
      expect((await list({ search: '9800000001' })).body.total).toBe(1);
      expect((await list({ status: 'SUSPENDED' })).body.total).toBe(0);
      expect((await list({ pageSize: 1, page: 3 })).body.items).toHaveLength(1);
      await t.http.get(`${ADMIN}/users`).query({ role: 'GOD' }).set(admin.auth).expect(400);
      await t.http.get(`${ADMIN}/users`).query({ pageSize: 101 }).set(admin.auth).expect(400);
      await t.http.get(`${ADMIN}/users`).query({ orderBy: 'passwordHash' }).set(admin.auth).expect(400);
    });

    it('shows one account with booking counts and verification, still without secrets', async () => {
      const c: Catalog = await seedCatalog(t);
      const book = (status: 'CONFIRMED' | 'COMPLETED' | 'CANCELLED') => makeBooking(t, { userId: customer.id, vehicleId: c.car1.id, pickupLocationId: c.ktm.id, status });
      await book('CONFIRMED');
      await book('COMPLETED');
      await book('COMPLETED');
      await book('CANCELLED');
      await t.http.post(`${API}/users/me/documents`).set(customer.auth).field('type', 'DRIVING_LICENSE').attach('file', PNG, 'licence.png').expect(201);

      const res = await t.http.get(`${ADMIN}/users/${customer.id}`).set(admin.auth).expect(200);
      expect(res.body).toMatchObject({
        id: customer.id,
        email: customer.email,
        role: 'CUSTOMER',
        status: 'ACTIVE',
        mfaEnabled: false,
        bookings: { total: 4, byStatus: { CONFIRMED: 1, COMPLETED: 2, CANCELLED: 1 } },
        verification: { emailVerified: true, phoneVerified: false, documentsPending: 1, documentsApproved: 0 },
        activeSessions: 1,
      });
      expect(res.body.verification.documents).toEqual([expect.objectContaining({ type: 'DRIVING_LICENSE', status: 'PENDING' })]);
      const text = JSON.stringify(res.body);
      for (const key of [...SECRET_KEYS, 'fileId']) expect(text).not.toContain(key);
      expect(text).not.toContain((await user(customer.id)).passwordHash!);
      await t.http.get(`${ADMIN}/users/nope`).set(admin.auth).expect(404);
    });
  });

  describe('suspending', () => {
    it('suspends a customer, ends every session, and reactivates', async () => {
      const second = await t.http.post(`${API}/auth/login`).send({ email: customer.email, password: PASSWORD }).expect(200);
      const res = await t.http.post(`${ADMIN}/users/${customer.id}/suspend`).set(admin.auth).expect(200);
      expect(res.body).toMatchObject({ id: customer.id, status: 'SUSPENDED' });
      await me(customer).expect(401);
      await t.http.get(`${API}/auth/me`).set('Authorization', `Bearer ${second.body.accessToken}`).expect(401);
      await t.http.post(`${API}/auth/refresh`).set('Cookie', customer.cookie).expect(401);
      await t.http.post(`${API}/auth/login`).send({ email: customer.email, password: PASSWORD }).expect(401);
      expect(await t.prisma.session.count({ where: { userId: customer.id, revokedAt: null } })).toBe(0);
      expect(await audit('user.suspended', customer.id)).toMatchObject({ actorId: admin.id, actorRole: 'ADMIN', meta: { sessionsRevoked: 2 } });
      // Doing it again changes nothing and is not logged again.
      await t.http.post(`${ADMIN}/users/${customer.id}/suspend`).set(admin.auth).expect(200);
      expect(await t.prisma.auditLog.count({ where: { action: 'user.suspended' } })).toBe(1);

      const back = await t.http.post(`${ADMIN}/users/${customer.id}/reactivate`).set(admin.auth).expect(200);
      expect(back.body.status).toBe('ACTIVE');
      // Old sessions stay dead; a fresh sign-in works.
      await me(customer).expect(401);
      await t.http.post(`${API}/auth/login`).send({ email: customer.email, password: PASSWORD }).expect(200);
      expect(await audit('user.reactivated', customer.id)).toMatchObject({ actorId: admin.id });
    });

    it('takes no body, so nothing can be slipped in', async () => {
      await t.http.post(`${ADMIN}/users/${customer.id}/suspend`).set(admin.auth).send({ role: 'ADMIN' }).expect(200);
      expect(await user(customer.id)).toMatchObject({ role: 'CUSTOMER', status: 'SUSPENDED' });
    });

    it('an admin cannot suspend or reactivate staff; a super admin can', async () => {
      const agent = await signInStaff(t, 'SUPPORT_AGENT');
      await t.http.post(`${ADMIN}/users/${agent.id}/suspend`).set(admin.auth).expect(403);
      await t.http.post(`${ADMIN}/users/${root.id}/suspend`).set(admin.auth).expect(403);
      await me(agent).expect(200);
      await me(root).expect(200);
      await t.http.post(`${ADMIN}/users/${agent.id}/suspend`).set(root.auth).expect(200);
      await me(agent).expect(401);
      await t.http.post(`${ADMIN}/users/${agent.id}/reactivate`).set(admin.auth).expect(403);
      expect((await user(agent.id)).status).toBe('SUSPENDED');
      await t.http.post(`${ADMIN}/users/${agent.id}/reactivate`).set(root.auth).expect(200);
    });

    it('nobody suspends themselves, the last super admin, or an erased account', async () => {
      expect((await t.http.post(`${ADMIN}/users/${root.id}/suspend`).set(root.auth).expect(409)).body.code).toBe('LAST_SUPER_ADMIN');
      const second = await signInStaff(t, 'SUPER_ADMIN');
      expect((await t.http.post(`${ADMIN}/users/${root.id}/suspend`).set(root.auth).expect(409)).body.code).toBe('OWN_ACCOUNT');
      await t.http.post(`${ADMIN}/users/${second.id}/suspend`).set(root.auth).expect(200);
      // The other one is suspended, so root is again the last who can sign in.
      expect((await t.http.patch(`${ADMIN}/users/${root.id}/role`).set(root.auth).send({ role: 'ADMIN' }).expect(409)).body.code).toBe('LAST_SUPER_ADMIN');
      expect((await user(root.id)).status).toBe('ACTIVE');

      await t.prisma.user.update({ where: { id: customer.id }, data: { status: 'DELETED' } });
      await t.http.post(`${ADMIN}/users/${customer.id}/suspend`).set(admin.auth).expect(404);
      await t.http.post(`${ADMIN}/users/${customer.id}/reactivate`).set(admin.auth).expect(404);
      expect((await user(customer.id)).status).toBe('DELETED');
      await t.http.post(`${ADMIN}/users/nope/suspend`).set(admin.auth).expect(404);
    });
  });

  describe('roles', () => {
    it('a role change takes effect at once and ends every session of the target', async () => {
      const ops = await signInStaff(t, 'OPERATIONS_MANAGER');
      const other = await t.http.post(`${API}/auth/login`).send({ email: ops.email, password: PASSWORD }).expect(200);
      await t.http.get(`${ADMIN}/locations`).set(ops.auth).expect(200);

      const res = await t.http.patch(`${ADMIN}/users/${ops.id}/role`).set(root.auth).send({ role: 'SUPPORT_AGENT' }).expect(200);
      expect(res.body).toMatchObject({ id: ops.id, role: 'SUPPORT_AGENT' });
      // The old token is dead, not merely downgraded.
      await t.http.get(`${ADMIN}/locations`).set(ops.auth).expect(401);
      await me(ops).expect(401);
      await t.http.get(`${API}/auth/me`).set('Authorization', `Bearer ${other.body.accessToken}`).expect(401);
      await t.http.post(`${API}/auth/refresh`).set('Cookie', ops.cookie).expect(401);
      expect(await t.prisma.session.count({ where: { userId: ops.id, revokedAt: null } })).toBe(0);
      expect(await audit('user.role_changed', ops.id)).toMatchObject({ actorId: root.id, actorRole: 'SUPER_ADMIN', meta: { from: 'OPERATIONS_MANAGER', to: 'SUPPORT_AGENT', sessionsRevoked: 2 } });

      // Signing in again gives the new, smaller role.
      const login = await t.http.post(`${API}/auth/login`).send({ email: ops.email, password: PASSWORD }).expect(200);
      const auth = { Authorization: `Bearer ${login.body.accessToken}` };
      // The same authenticator code was used a moment ago to sign in; let it be used once more.
      await t.prisma.user.update({ where: { id: ops.id }, data: { mfaLastUsedStep: null } });
      await t.http.post(`${API}/auth/mfa/verify`).set(auth).send({ code: totp(ops.secret) }).expect(204);
      await t.http.get(`${ADMIN}/locations`).set(auth).expect(403);
      await t.http.get(`${ADMIN}/dashboard`).set(auth).expect(200);
    });

    it('promotion revokes sessions too, and a customer can be made staff and back', async () => {
      await t.http.patch(`${ADMIN}/users/${customer.id}/role`).set(root.auth).send({ role: 'SUPPORT_AGENT' }).expect(200);
      await me(customer).expect(401);
      expect((await user(customer.id)).role).toBe('SUPPORT_AGENT');
      await t.http.patch(`${ADMIN}/users/${customer.id}/role`).set(root.auth).send({ role: 'CUSTOMER' }).expect(200);
      expect((await user(customer.id)).role).toBe('CUSTOMER');
      expect(await t.prisma.auditLog.count({ where: { action: 'user.role_changed', targetId: customer.id } })).toBe(2);
    });

    it('setting the role a user already has changes nothing', async () => {
      await t.http.patch(`${ADMIN}/users/${admin.id}/role`).set(root.auth).send({ role: 'ADMIN' }).expect(200);
      await me(admin).expect(200);
      expect(await t.prisma.auditLog.count({ where: { action: 'user.role_changed' } })).toBe(0);
    });

    it('only a super admin changes roles, and never their own', async () => {
      await t.http.patch(`${ADMIN}/users/${customer.id}/role`).set(admin.auth).send({ role: 'ADMIN' }).expect(403);
      await t.http.patch(`${ADMIN}/users/${admin.id}/role`).set(admin.auth).send({ role: 'SUPER_ADMIN' }).expect(403);
      const second = await signInStaff(t, 'SUPER_ADMIN');
      expect((await t.http.patch(`${ADMIN}/users/${root.id}/role`).set(root.auth).send({ role: 'ADMIN' }).expect(409)).body.code).toBe('OWN_ROLE');
      expect((await t.http.patch(`${ADMIN}/users/${root.id}/role`).set(root.auth).send({ role: 'SUPER_ADMIN' }).expect(409)).body.code).toBe('OWN_ROLE');
      expect((await user(root.id)).role).toBe('SUPER_ADMIN');
      expect((await user(admin.id)).role).toBe('ADMIN');
      await me(root).expect(200);
      // One super admin may demote another while one remains.
      await t.http.patch(`${ADMIN}/users/${second.id}/role`).set(root.auth).send({ role: 'ADMIN' }).expect(200);
    });

    it('the last super admin cannot be demoted', async () => {
      const res = await t.http.patch(`${ADMIN}/users/${root.id}/role`).set(root.auth).send({ role: 'ADMIN' }).expect(409);
      expect(res.body.code).toBe('LAST_SUPER_ADMIN');
      expect((await user(root.id)).role).toBe('SUPER_ADMIN');
      await me(root).expect(200);
      expect(await t.prisma.auditLog.count({ where: { action: 'user.role_changed' } })).toBe(0);
    });

    it('two super admins demoting each other at the same moment still leave one', async () => {
      for (let round = 0; round < 5; round++) {
        await resetDb(t);
        const a = await signInStaff(t, 'SUPER_ADMIN');
        const b = await signInStaff(t, 'SUPER_ADMIN');
        const [ra, rb] = await Promise.all([
          t.http.patch(`${ADMIN}/users/${b.id}/role`).set(a.auth).send({ role: 'ADMIN' }),
          t.http.patch(`${ADMIN}/users/${a.id}/role`).set(b.auth).send({ role: 'ADMIN' }),
        ]);
        expect([ra.status, rb.status].filter((s) => s === 200)).toHaveLength(1);
        expect([401, 403]).toContain([ra.status, rb.status].find((s) => s !== 200));
        expect(await t.prisma.user.count({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE' } })).toBe(1);
      }
    });

    it('validates the role and refuses anything else in the body', async () => {
      const patch = (body: object) => t.http.patch(`${ADMIN}/users/${customer.id}/role`).set(root.auth).send(body);
      await patch({}).expect(400);
      await patch({ role: 'OWNER' }).expect(400);
      await patch({ role: 'ADMIN', status: 'ACTIVE' }).expect(400);
      await patch({ role: 'ADMIN', id: root.id }).expect(400);
      await patch({ role: 'ADMIN', userId: root.id }).expect(400);
      await patch({ role: 'ADMIN', passwordHash: 'x' }).expect(400);
      expect((await user(customer.id)).role).toBe('CUSTOMER');
      await me(customer).expect(200);
      await t.http.patch(`${ADMIN}/users/nope/role`).set(root.auth).send({ role: 'ADMIN' }).expect(404);
    });
  });

  describe('second factor reset', () => {
    it('clears the factor of a staff member and signs them out', async () => {
      await t.prisma.user.update({ where: { id: admin.id }, data: { mfaRecoveryCodes: ['hash-1', 'hash-2'], mfaFailedCount: 3 } });
      const res = await t.http.post(`${ADMIN}/users/${admin.id}/mfa-reset`).set(root.auth).expect(200);
      expect(res.body).toMatchObject({ id: admin.id, mfaEnabled: false });
      expect(await user(admin.id)).toMatchObject({ mfaSecretEnc: null, mfaEnabledAt: null, mfaRecoveryCodes: [], mfaFailedCount: 0, mfaLastUsedStep: null });
      await me(admin).expect(401);
      expect(await audit('user.mfa_reset', admin.id)).toMatchObject({ actorId: root.id, meta: { sessionsRevoked: 1 } });
      // They must enrol again before they can do anything.
      const login = await t.http.post(`${API}/auth/login`).send({ email: admin.email, password: PASSWORD }).expect(200);
      expect(login.body).toMatchObject({ mfaRequired: true, mfaEnrolled: false });
      await t.http.get(`${ADMIN}/users`).set('Authorization', `Bearer ${login.body.accessToken}`).expect(403);
    });

    it('is for a super admin only, on staff only, and not on oneself', async () => {
      const agent = await signInStaff(t, 'SUPPORT_AGENT');
      await t.http.post(`${ADMIN}/users/${agent.id}/mfa-reset`).set(admin.auth).expect(403);
      await t.http.post(`${ADMIN}/users/${customer.id}/mfa-reset`).set(root.auth).expect(400);
      await t.http.post(`${ADMIN}/users/${root.id}/mfa-reset`).set(root.auth).expect(409);
      await t.http.post(`${ADMIN}/users/nope/mfa-reset`).set(root.auth).expect(404);
      expect((await user(agent.id)).mfaEnabledAt).not.toBeNull();
      expect((await user(root.id)).mfaEnabledAt).not.toBeNull();
      await me(agent).expect(200);
    });
  });

  describe('creating and inviting staff', () => {
    const NEW_PASSWORD = 'copper-lantern-58-meadow';
    const create = async (email = 'new.agent@example.test', role = 'SUPPORT_AGENT') =>
      (await t.http.post(`${ADMIN}/users/staff`).set(root.auth).send({ email, fullName: 'Nima Lama', role }).expect(201)).body as { id: string; email: string };
    const inviteToken = async (email: string) => (await lastMessage(t, email)).match(/\/admin\/accept-invite#token=([A-Za-z0-9_-]+)/)![1];
    const accept = (token: string, password = NEW_PASSWORD) => t.http.post(`${API}/auth/invite/accept`).send({ token, password });
    const invites = (userId: string) => t.prisma.oneTimeCode.findMany({ where: { purpose: 'STAFF_INVITE', userId }, orderBy: { createdAt: 'asc' } });

    it('creates the account with a password nobody knows and emails a single-use invitation to set one', async () => {
      const email = 'new.agent@example.test';
      const res = await t.http.post(`${ADMIN}/users/staff`).set(root.auth).send({ email: '  New.Agent@Example.test ', fullName: ' Nima Lama ', role: 'SUPPORT_AGENT' }).expect(201);
      expect(res.body).toMatchObject({ email, fullName: 'Nima Lama', role: 'SUPPORT_AGENT', status: 'ACTIVE', mfaEnabled: false, emailVerifiedAt: null });
      for (const key of SECRET_KEYS) expect(JSON.stringify(res.body)).not.toContain(key);
      const row = await user(res.body.id);
      expect(row.passwordHash).toMatch(/^\$argon2id\$/);
      await t.http.post(`${API}/auth/login`).send({ email, password: PASSWORD }).expect(401);
      const log = await audit('user.staff_created', res.body.id);
      expect(log).toMatchObject({ actorId: root.id, meta: { role: 'SUPPORT_AGENT' } });
      expect(JSON.stringify(log)).not.toContain(email);

      // A dedicated invitation, not the 30-minute password-reset link.
      const mail = await lastMessage(t, email);
      expect(mail).toContain('http://localhost:3000/admin/accept-invite#token=');
      expect(mail).not.toContain('reset-password');
      expect(mail).not.toMatch(/[?&]token=/);
      expect(await t.prisma.oneTimeCode.count({ where: { purpose: 'PASSWORD_RESET', userId: res.body.id } })).toBe(0);
      const token = await inviteToken(email);
      const [invite] = await invites(res.body.id);
      // Hashed at rest, valid for 72 hours.
      expect(invite.secretHash).toMatch(/^[a-f0-9]{64}$/);
      expect(invite.secretHash).not.toBe(token);
      expect(JSON.stringify(invite)).not.toContain(token);
      const hours = (invite.expiresAt.getTime() - invite.createdAt.getTime()) / 3_600_000;
      expect(hours).toBeGreaterThan(71.9);
      expect(hours).toBeLessThan(72.1);
      // The invitation is not a password-reset token.
      await t.http.post(`${API}/auth/password/reset`).send({ token, password: NEW_PASSWORD }).expect(400);

      const before = await t.prisma.session.count({ where: { revokedAt: null } });
      await accept(token).expect(204);
      const after = await user(res.body.id);
      expect(after.emailVerifiedAt).not.toBeNull();
      expect(after.passwordHash).not.toBe(row.passwordHash);
      expect(after).toMatchObject({ role: 'SUPPORT_AGENT', status: 'ACTIVE', mfaEnabledAt: null });
      // Nothing else is touched: nobody is signed in or out by it.
      expect(await t.prisma.session.count({ where: { revokedAt: null } })).toBe(before);
      await me(root).expect(200);
      expect(await audit('auth.invite_accepted', res.body.id)).toMatchObject({ actorId: res.body.id, actorRole: 'SUPPORT_AGENT' });

      const login = await t.http.post(`${API}/auth/login`).send({ email, password: NEW_PASSWORD }).expect(200);
      expect(login.body).toMatchObject({ mfaRequired: true, mfaEnrolled: false });
      // No second factor yet, so no admin access yet.
      await t.http.get(`${ADMIN}/dashboard`).set('Authorization', `Bearer ${login.body.accessToken}`).expect(403);

      // Single use.
      const again = await accept(token, 'another-password-71-orchid').expect(400);
      expect(again.body.code).toBe('INVITE_INVALID');
      await t.http.post(`${API}/auth/login`).send({ email, password: 'another-password-71-orchid' }).expect(401);
    });

    it('an invitation applies the password rules and survives a refused attempt', async () => {
      const staff = await create();
      const token = await inviteToken(staff.email);
      await accept(token, 'short').expect(400);
      await accept(token, 'password1234').expect(400);
      await accept(token, 'nima-lama-is-my-name-99').expect(400);
      await t.http.post(`${API}/auth/invite/accept`).send({ token, password: NEW_PASSWORD, role: 'SUPER_ADMIN' }).expect(400);
      await t.http.post(`${API}/auth/invite/accept`).send({ password: NEW_PASSWORD }).expect(400);
      expect((await user(staff.id)).emailVerifiedAt).toBeNull();
      await accept(token).expect(204);
    });

    it('refuses unknown, expired and superseded tokens, and accounts that are no longer active staff', async () => {
      await accept('x'.repeat(43)).expect(400);
      // A customer's reset token is not an invitation.
      await t.http.post(`${API}/auth/password/forgot`).send({ email: customer.email }).expect(202);
      const resetToken = (await lastMessage(t, customer.email)).match(/reset-password#token=([A-Za-z0-9_-]+)/)![1];
      await accept(resetToken).expect(400);

      const expired = await create('expired@example.test');
      const expiredToken = await inviteToken(expired.email);
      // 71 hours on, it still works; after 72 it does not.
      await t.prisma.oneTimeCode.updateMany({ where: { userId: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      expect((await accept(expiredToken).expect(400)).body.code).toBe('INVITE_INVALID');

      const suspended = await create('suspended@example.test');
      const suspendedToken = await inviteToken(suspended.email);
      await t.http.post(`${ADMIN}/users/${suspended.id}/suspend`).set(root.auth).expect(200);
      await accept(suspendedToken).expect(400);

      const demoted = await create('demoted@example.test');
      const demotedToken = await inviteToken(demoted.email);
      await t.http.patch(`${ADMIN}/users/${demoted.id}/role`).set(root.auth).send({ role: 'CUSTOMER' }).expect(200);
      await accept(demotedToken).expect(400);

      for (const id of [expired.id, suspended.id, demoted.id]) expect((await user(id)).emailVerifiedAt).toBeNull();
      expect(await t.prisma.auditLog.count({ where: { action: 'auth.invite_accepted' } })).toBe(0);
    });

    it('two simultaneous acceptances of one invitation: exactly one wins', async () => {
      const staff = await create();
      const token = await inviteToken(staff.email);
      const results = await Promise.all([accept(token, 'first-choice-83-harbour'), accept(token, 'second-choice-27-willow')]);
      expect(results.map((r) => r.status).sort()).toEqual([204, 400]);
      expect(await t.prisma.auditLog.count({ where: { action: 'auth.invite_accepted', targetId: staff.id } })).toBe(1);
      const winner = results[0].status === 204 ? 'first-choice-83-harbour' : 'second-choice-27-willow';
      await t.http.post(`${API}/auth/login`).send({ email: staff.email, password: winner }).expect(200);
    });

    it('a super admin can send the invitation again; the earlier link stops working', async () => {
      const staff = await create();
      const first = await inviteToken(staff.email);
      // 71 hours later the first link would still have worked…
      const res = await t.http.post(`${ADMIN}/users/${staff.id}/invite`).set(root.auth).expect(200);
      expect(res.body).toMatchObject({ id: staff.id, email: staff.email, emailVerifiedAt: null });
      for (const key of SECRET_KEYS) expect(JSON.stringify(res.body)).not.toContain(key);
      const second = await inviteToken(staff.email);
      expect(second).not.toBe(first);
      expect(JSON.stringify(res.body)).not.toContain(second);
      expect(await audit('user.staff_invite_resent', staff.id)).toMatchObject({ actorId: root.id, actorRole: 'SUPER_ADMIN' });
      const rows = await invites(staff.id);
      expect(rows).toHaveLength(2);
      expect(rows[0].consumedAt).not.toBeNull();
      expect(rows[1].consumedAt).toBeNull();
      // …but now only the newest one does.
      await accept(first).expect(400);
      await accept(second).expect(204);

      // Once accepted there is nothing to re-send.
      expect((await t.http.post(`${ADMIN}/users/${staff.id}/invite`).set(root.auth).expect(409)).body.code).toBe('ALREADY_ACCEPTED');
      expect(await t.prisma.auditLog.count({ where: { action: 'user.staff_invite_resent' } })).toBe(1);
    });

    it('re-sending needs users.roles and a pending staff account', async () => {
      const staff = await create();
      await t.http.post(`${ADMIN}/users/${staff.id}/invite`).set(admin.auth).expect(403);
      await t.http.post(`${ADMIN}/users/${staff.id}/invite`).set(customer.auth).expect(403);
      await t.http.post(`${ADMIN}/users/${staff.id}/invite`).expect(401);
      await t.http.post(`${ADMIN}/users/${customer.id}/invite`).set(root.auth).expect(400);
      await t.http.post(`${ADMIN}/users/no-such-user/invite`).set(root.auth).expect(404);
      await t.http.post(`${ADMIN}/users/${admin.id}/invite`).set(root.auth).expect(409);
      await t.http.post(`${ADMIN}/users/${staff.id}/suspend`).set(root.auth).expect(200);
      expect((await t.http.post(`${ADMIN}/users/${staff.id}/invite`).set(root.auth).expect(409)).body.code).toBe('NOT_ACTIVE');
      expect(await invites(staff.id)).toHaveLength(1);
      expect(await t.prisma.auditLog.count({ where: { action: 'user.staff_invite_resent' } })).toBe(0);
    });

    it('choosing a password through "forgot password" retires the invitation', async () => {
      const staff = await create();
      const token = await inviteToken(staff.email);
      await t.http.post(`${API}/auth/password/forgot`).send({ email: staff.email }).expect(202);
      const resetToken = (await lastMessage(t, staff.email)).match(/reset-password#token=([A-Za-z0-9_-]+)/)![1];
      await t.http.post(`${API}/auth/password/reset`).send({ token: resetToken, password: NEW_PASSWORD }).expect(204);
      await accept(token, 'another-password-71-orchid').expect(400);
      await t.http.post(`${API}/auth/login`).send({ email: staff.email, password: NEW_PASSWORD }).expect(200);
    });

    it('the hourly clean-up of old codes leaves a live invitation alone', async () => {
      const staff = await create();
      const token = await inviteToken(staff.email);
      // Two and a half days old: past the clean-up age, but still inside its 72 hours.
      await t.prisma.$executeRaw`UPDATE "OneTimeCode" SET "createdAt" = "createdAt" - interval '60 hours', "expiresAt" = "expiresAt" - interval '60 hours' WHERE "userId" = ${staff.id}`;
      await t.jobs.runRecurring();
      expect(await invites(staff.id)).toHaveLength(1);
      await accept(token).expect(204);
      await t.prisma.$executeRaw`UPDATE "OneTimeCode" SET "createdAt" = "createdAt" - interval '60 hours', "expiresAt" = "expiresAt" - interval '60 hours' WHERE "userId" = ${staff.id}`;
      await t.jobs.runRecurring();
      expect(await invites(staff.id)).toHaveLength(0);
    });

    it('validates input, refuses a customer role, extra fields and an email already in use', async () => {
      const post = (body: object) => t.http.post(`${ADMIN}/users/staff`).set(root.auth).send(body);
      const ok = { email: 'staff@example.test', fullName: 'Staff Person', role: 'ADMIN' };
      await post({ ...ok, role: 'CUSTOMER' }).expect(400);
      await post({ ...ok, role: 'ROOT' }).expect(400);
      await post({ ...ok, email: 'not-an-email' }).expect(400);
      await post({ ...ok, fullName: 'X' }).expect(400);
      await post({ ...ok, password: 'chosen-by-the-admin-1' }).expect(400);
      await post({ ...ok, passwordHash: 'x' }).expect(400);
      await post({ ...ok, status: 'ACTIVE', mfaEnabledAt: new Date().toISOString() }).expect(400);
      await post({ ...ok, emailVerifiedAt: new Date().toISOString() }).expect(400);
      await post({ ...ok, email: customer.email }).expect(409);
      await post({ ...ok, email: customer.email.toUpperCase() }).expect(409);
      expect(await t.prisma.user.count()).toBe(3);
      expect((await user(customer.id)).role).toBe('CUSTOMER');
      await t.http.post(`${ADMIN}/users/staff`).set(admin.auth).send(ok).expect(403);
      expect(await t.prisma.user.count()).toBe(3);
    });
  });
});
