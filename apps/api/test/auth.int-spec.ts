import { totp } from '../src/auth/totp';
import { createTestApp, lastCode, lastMessage, PASSWORD, pickCookie, resetDb, signInStaff, signUpCustomer, TestApp, uniqueEmail } from './helpers';

describe('auth', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(() => resetDb(t));
  afterAll(() => t.close());

  const api = '/api/v1/auth';

  describe('registration', () => {
    it('registers, verifies by emailed code and signs in', async () => {
      const email = uniqueEmail();
      await t.http.post(`${api}/register`).send({ fullName: 'Sita Sharma', email, password: PASSWORD }).expect(202);
      const user = await t.prisma.user.findUniqueOrThrow({ where: { email } });
      expect(user.passwordHash).toMatch(/^\$argon2id\$/);
      expect(user.emailVerifiedAt).toBeNull();

      // Cannot sign in before verifying.
      const early = await t.http.post(`${api}/login`).send({ email, password: PASSWORD }).expect(403);
      expect(early.body.code).toBe('EMAIL_NOT_VERIFIED');

      const res = await t.http.post(`${api}/verify-email`).send({ email, code: await lastCode(t, email), password: PASSWORD }).expect(200);
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(res.body.refreshToken).toBeUndefined();
      const cookie = (res.headers['set-cookie'] as unknown as string[])[0];
      expect(cookie).toMatch(/sw_rt=.+HttpOnly/);
      expect(cookie).toMatch(/SameSite=Strict/);
      expect(cookie).toMatch(/Path=\/api\/v1\/auth/);

      const me = await t.http.get(`${api}/me`).set('Authorization', `Bearer ${res.body.accessToken}`).expect(200);
      expect(me.body).toMatchObject({ email, role: 'CUSTOMER', emailVerified: true, permissions: [] });
      expect(me.body.passwordHash).toBeUndefined();
    });

    it('answers identically for a new and an already-registered email', async () => {
      const existing = await signUpCustomer(t);
      const a = await t.http.post(`${api}/register`).send({ fullName: 'Someone', email: existing.email, password: PASSWORD }).expect(202);
      const b = await t.http.post(`${api}/register`).send({ fullName: 'Someone', email: uniqueEmail(), password: PASSWORD }).expect(202);
      expect(a.body).toEqual(b.body);
      expect(await t.prisma.user.count({ where: { email: existing.email } })).toBe(1);
      expect(await lastMessage(t, existing.email)).toMatch(/already have an account/);
    });

    it.each([
      [{ fullName: 'A B', email: 'not-an-email', password: PASSWORD }],
      [{ fullName: 'A B', email: 'a@example.test', password: 'short' }],
      [{ fullName: 'A B', email: 'a@example.test', password: 'password123' }],
      [{ fullName: '', email: 'a@example.test', password: PASSWORD }],
    ])('rejects invalid input %j', async (body) => {
      await t.http.post(`${api}/register`).send(body).expect(400);
    });

    it('ignores attempts to set privileged fields', async () => {
      const email = uniqueEmail();
      await t.http.post(`${api}/register`).send({ fullName: 'Mallory', email, password: PASSWORD, role: 'SUPER_ADMIN' }).expect(400);
      expect(await t.prisma.user.findUnique({ where: { email } })).toBeNull();
    });

    it('kills a verification code after five wrong guesses', async () => {
      const email = uniqueEmail();
      await t.http.post(`${api}/register`).send({ fullName: 'Sita Sharma', email, password: PASSWORD }).expect(202);
      const code = await lastCode(t, email);
      const wrong = code === '000000' ? '111111' : '000000';
      for (let i = 0; i < 5; i++) await t.http.post(`${api}/verify-email`).send({ email, code: wrong, password: PASSWORD }).expect(400);
      await t.http.post(`${api}/verify-email`).send({ email, code, password: PASSWORD }).expect(400);
    });

    it('does not resend a code within the cool-down', async () => {
      const email = uniqueEmail();
      await t.http.post(`${api}/register`).send({ fullName: 'Sita Sharma', email, password: PASSWORD }).expect(202);
      await t.http.post(`${api}/resend-verification`).send({ email }).expect(202);
      expect(await t.prisma.notificationDelivery.count({ where: { recipient: email } })).toBe(1);
    });
  });

  describe('password sign-in', () => {
    it('rejects a wrong password and an unknown account with the same response', async () => {
      const u = await signUpCustomer(t);
      const a = await t.http.post(`${api}/login`).send({ email: u.email, password: 'wrong-password-1' }).expect(401);
      const b = await t.http.post(`${api}/login`).send({ email: uniqueEmail(), password: 'wrong-password-1' }).expect(401);
      expect(a.body).toEqual(b.body);
    });

    it('locks the account after repeated failures, even for the right password', async () => {
      const u = await signUpCustomer(t);
      for (let i = 0; i < 5; i++) await t.http.post(`${api}/login`).send({ email: u.email, password: 'wrong-password-1' }).expect(401);
      // Locked accounts answer exactly like a wrong password, and the owner is told by email.
      const locked = await t.http.post(`${api}/login`).send({ email: u.email, password: PASSWORD }).expect(401);
      expect(locked.body.message).toBe('Invalid email or password');
      expect(await lastMessage(t, u.email)).toMatch(/paused/);
      await t.prisma.user.update({ where: { id: u.id }, data: { lockedUntil: new Date(Date.now() - 1000) } });
      await t.http.post(`${api}/login`).send({ email: u.email, password: PASSWORD }).expect(200);
      expect((await t.prisma.user.findUniqueOrThrow({ where: { id: u.id } })).failedLoginCount).toBe(0);
    });

    it('refuses a suspended account', async () => {
      const u = await signUpCustomer(t);
      await t.prisma.user.update({ where: { id: u.id }, data: { status: 'SUSPENDED' } });
      await t.http.post(`${api}/login`).send({ email: u.email, password: PASSWORD }).expect(401);
      // An existing token stops working immediately.
      await t.http.get(`${api}/me`).set(u.auth).expect(401);
    });
  });

  describe('one-time code sign-in', () => {
    it('signs in with an emailed code', async () => {
      const u = await signUpCustomer(t);
      await t.prisma.oneTimeCode.deleteMany();
      await t.http.post(`${api}/otp/request`).send({ identifier: u.email }).expect(202);
      const res = await t.http.post(`${api}/otp/verify`).send({ identifier: u.email, code: await lastCode(t, u.email) }).expect(200);
      expect(res.body.accessToken).toEqual(expect.any(String));
    });

    it('sends nothing for an unknown identifier but answers the same', async () => {
      const email = uniqueEmail();
      const res = await t.http.post(`${api}/otp/request`).send({ identifier: email }).expect(202);
      expect(res.body.message).toMatch(/If the details are valid/);
      expect(await t.prisma.notificationDelivery.count({ where: { recipient: email } })).toBe(0);
    });

    it('a code cannot be used twice', async () => {
      const u = await signUpCustomer(t);
      await t.prisma.oneTimeCode.deleteMany();
      await t.http.post(`${api}/otp/request`).send({ identifier: u.email }).expect(202);
      const code = await lastCode(t, u.email);
      await t.http.post(`${api}/otp/verify`).send({ identifier: u.email, code }).expect(200);
      await t.http.post(`${api}/otp/verify`).send({ identifier: u.email, code }).expect(400);
    });

    it('only sends phone codes to a verified phone', async () => {
      const u = await signUpCustomer(t);
      await t.prisma.user.update({ where: { id: u.id }, data: { phone: '+9779800000001' } });
      await t.http.post(`${api}/otp/request`).send({ identifier: '+9779800000001' }).expect(202);
      expect(await t.prisma.notificationDelivery.count({ where: { recipient: '+9779800000001' } })).toBe(0);
      await t.prisma.user.update({ where: { id: u.id }, data: { phoneVerifiedAt: new Date() } });
      await t.http.post(`${api}/otp/request`).send({ identifier: '+9779800000001' }).expect(202);
      const res = await t.http.post(`${api}/otp/verify`).send({ identifier: '+9779800000001', code: await lastCode(t, '+9779800000001') }).expect(200);
      expect(res.body.accessToken).toEqual(expect.any(String));
    });
  });

  describe('Google sign-in', () => {
    it('creates an account from a verified Google identity', async () => {
      const email = uniqueEmail('g');
      t.google.tokens.set('g'.repeat(30), { sub: 'sub-1', email, emailVerified: true, name: 'Gita Rai' });
      const res = await t.http.post(`${api}/google`).send({ idToken: 'g'.repeat(30) }).expect(200);
      const me = await t.http.get(`${api}/me`).set('Authorization', `Bearer ${res.body.accessToken}`).expect(200);
      expect(me.body).toMatchObject({ email, fullName: 'Gita Rai', hasPassword: false, emailVerified: true });
    });

    it('rejects an invalid token and an unverified Google email', async () => {
      await t.http.post(`${api}/google`).send({ idToken: 'x'.repeat(30) }).expect(401);
      t.google.tokens.set('u'.repeat(30), { sub: 'sub-2', email: uniqueEmail(), emailVerified: false, name: 'U' });
      await t.http.post(`${api}/google`).send({ idToken: 'u'.repeat(30) }).expect(401);
    });

    it('removes the password of an unverified local account before linking it', async () => {
      // An attacker pre-registers the victim's address and never verifies it.
      const email = uniqueEmail('victim');
      await t.http.post(`${api}/register`).send({ fullName: 'Attacker', email, password: PASSWORD }).expect(202);
      t.google.tokens.set('v'.repeat(30), { sub: 'sub-3', email, emailVerified: true, name: 'Victim' });
      await t.http.post(`${api}/google`).send({ idToken: 'v'.repeat(30) }).expect(200);
      // The attacker's password no longer opens the account.
      await t.http.post(`${api}/login`).send({ email, password: PASSWORD }).expect(401);
    });
  });

  describe('sessions', () => {
    it('rotates the refresh token and revokes the session when an old one is replayed', async () => {
      const u = await signUpCustomer(t);
      const first = await t.http.post(`${api}/refresh`).set('Cookie', u.cookie).expect(200);
      const cookie2 = pickCookie(first);
      expect(cookie2).not.toBe(u.cookie);
      await t.http.get(`${api}/me`).set('Authorization', `Bearer ${first.body.accessToken}`).expect(200);

      // Replay well after the grace window.
      await t.prisma.refreshToken.updateMany({ where: { usedAt: { not: null } }, data: { usedAt: new Date(Date.now() - 60_000) } });
      await t.http.post(`${api}/refresh`).set('Cookie', u.cookie).expect(401);
      // The whole session is dead, including the legitimately rotated token.
      await t.http.post(`${api}/refresh`).set('Cookie', cookie2).expect(401);
      await t.http.get(`${api}/me`).set('Authorization', `Bearer ${first.body.accessToken}`).expect(401);
    });

    it('treats two simultaneous refreshes as a race, not theft', async () => {
      const u = await signUpCustomer(t);
      const [a, b] = await Promise.all([
        t.http.post(`${api}/refresh`).set('Cookie', u.cookie),
        t.http.post(`${api}/refresh`).set('Cookie', u.cookie),
      ]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      const session = await t.prisma.session.findFirstOrThrow({ where: { userId: u.id } });
      expect(session.revokedAt).toBeNull();
    });

    it('refuses refresh without a cookie, with a forged cookie, or from another origin', async () => {
      const u = await signUpCustomer(t);
      await t.http.post(`${api}/refresh`).expect(401);
      await t.http.post(`${api}/refresh`).set('Cookie', 'sw_rt=forged').expect(401);
      await t.http.post(`${api}/refresh`).set('Cookie', u.cookie).set('Origin', 'https://evil.example').expect(403);
    });

    it('logout ends the session', async () => {
      const u = await signUpCustomer(t);
      await t.http.post(`${api}/logout`).set('Cookie', u.cookie).expect(204);
      await t.http.get(`${api}/me`).set(u.auth).expect(401);
      await t.http.post(`${api}/refresh`).set('Cookie', u.cookie).expect(401);
    });

    it('lists own sessions and cannot revoke someone else\'s', async () => {
      const a = await signUpCustomer(t);
      const b = await signUpCustomer(t);
      const list = await t.http.get(`${api}/sessions`).set(a.auth).expect(200);
      expect(list.body).toHaveLength(1);
      expect(list.body[0].current).toBe(true);
      const bSession = await t.prisma.session.findFirstOrThrow({ where: { userId: b.id } });
      await t.http.delete(`${api}/sessions/${bSession.id}`).set(a.auth).expect(400);
      await t.http.get(`${api}/me`).set(b.auth).expect(200);
    });

    it('rejects missing, malformed and wrongly signed access tokens', async () => {
      await t.http.get(`${api}/me`).expect(401);
      await t.http.get(`${api}/me`).set('Authorization', 'Bearer nonsense').expect(401);
      // alg=none token
      const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from('{"sub":"x","sid":"y"}').toString('base64url')}.`;
      await t.http.get(`${api}/me`).set('Authorization', `Bearer ${none}`).expect(401);
    });
  });

  describe('passwords', () => {
    it('resets by emailed single-use link and ends all sessions', async () => {
      const u = await signUpCustomer(t);
      await t.http.post(`${api}/password/forgot`).send({ email: u.email }).expect(202);
      const token = (await lastMessage(t, u.email)).match(/token=([\w-]+)/)![1];
      const stored = await t.prisma.oneTimeCode.findFirstOrThrow({ where: { purpose: 'PASSWORD_RESET' } });
      expect(stored.secretHash).not.toContain(token);

      await t.http.post(`${api}/password/reset`).send({ token, password: 'short' }).expect(400);
      await t.http.post(`${api}/password/reset`).send({ token, password: 'new-harbour-lantern-42' }).expect(204);
      await t.http.get(`${api}/me`).set(u.auth).expect(401);
      await t.http.post(`${api}/login`).send({ email: u.email, password: PASSWORD }).expect(401);
      await t.http.post(`${api}/login`).send({ email: u.email, password: 'new-harbour-lantern-42' }).expect(200);
      // Single use.
      await t.http.post(`${api}/password/reset`).send({ token, password: 'another-harbour-lantern-7' }).expect(400);
    });

    it('answers the same for unknown emails and sends nothing', async () => {
      const email = uniqueEmail();
      await t.http.post(`${api}/password/forgot`).send({ email }).expect(202);
      expect(await t.prisma.notificationDelivery.count({ where: { recipient: email } })).toBe(0);
    });

    it('rejects an expired reset token', async () => {
      const u = await signUpCustomer(t);
      await t.http.post(`${api}/password/forgot`).send({ email: u.email }).expect(202);
      const token = (await lastMessage(t, u.email)).match(/token=([\w-]+)/)![1];
      await t.prisma.oneTimeCode.updateMany({ where: { purpose: 'PASSWORD_RESET' }, data: { expiresAt: new Date(Date.now() - 1000) } });
      await t.http.post(`${api}/password/reset`).send({ token, password: 'new-harbour-lantern-42' }).expect(400);
    });

    it('changes password only with the current one, and signs out other sessions', async () => {
      const u = await signUpCustomer(t);
      const other = await t.http.post(`${api}/login`).send({ email: u.email, password: PASSWORD }).expect(200);
      await t.http.post(`${api}/password/change`).set(u.auth).send({ currentPassword: 'wrong-wrong-wrong', newPassword: 'new-harbour-lantern-42' }).expect(403);
      await t.http.post(`${api}/password/change`).set(u.auth).send({ newPassword: 'new-harbour-lantern-42' }).expect(403);
      await t.http.post(`${api}/password/change`).set(u.auth).send({ currentPassword: PASSWORD, newPassword: 'short' }).expect(400);
      await t.http.post(`${api}/password/change`).set(u.auth).send({ currentPassword: PASSWORD, newPassword: 'new-harbour-lantern-42' }).expect(204);
      await t.http.get(`${api}/me`).set(u.auth).expect(200);
      await t.http.get(`${api}/me`).set('Authorization', `Bearer ${other.body.accessToken}`).expect(401);
    });

    it('a passwordless account needs an emailed code to set its first password', async () => {
      const email = uniqueEmail('g');
      t.google.tokens.set('s'.repeat(30), { sub: 'sub-9', email, emailVerified: true, name: 'Gita Rai' });
      const res = await t.http.post(`${api}/google`).send({ idToken: 's'.repeat(30) }).expect(200);
      const auth = { Authorization: `Bearer ${res.body.accessToken}` };
      // A session alone cannot plant a password.
      await t.http.post(`${api}/password/change`).set(auth).send({ newPassword: 'new-harbour-lantern-42' }).expect(403);
      await t.http.post(`${api}/password/change`).set(auth).send({ currentPassword: 'anything-at-all-1', newPassword: 'new-harbour-lantern-42' }).expect(403);
      expect((await t.prisma.user.findUniqueOrThrow({ where: { email } })).passwordHash).toBeNull();
      await t.http.post(`${api}/step-up/request`).set(auth).expect(202);
      await t.http.post(`${api}/password/change`).set(auth).send({ stepUpCode: await lastCode(t, email), newPassword: 'new-harbour-lantern-42' }).expect(204);
      await t.http.post(`${api}/login`).send({ email, password: 'new-harbour-lantern-42' }).expect(200);
    });
  });

  describe('staff second factor', () => {
    it('blocks staff routes until the second factor is verified', async () => {
      const staff = await signInStaff(t, 'ADMIN');
      const fresh = await t.http.post(`${api}/login`).send({ email: staff.email, password: PASSWORD }).expect(200);
      expect(fresh.body).toMatchObject({ mfaRequired: true, mfaEnrolled: true });
      const auth = { Authorization: `Bearer ${fresh.body.accessToken}` };
      const blocked = await t.http.get(`${api}/sessions`).set(auth).expect(403);
      expect(blocked.body.code).toBe('MFA_REQUIRED');
      await t.http.post(`${api}/mfa/verify`).set(auth).send({ code: '000000' }).expect(401);
      // The helper already used the current code, so use the next step's.
      await t.http.post(`${api}/mfa/verify`).set(auth).send({ code: totp(staff.secret, Date.now() + 30_000) }).expect(204);
      await t.http.get(`${api}/sessions`).set(auth).expect(200);
    });

    it('enrols a new staff member and issues single-use recovery codes', async () => {
      const { hashPassword } = await import('../src/auth/password');
      const email = uniqueEmail('ops');
      await t.prisma.user.create({ data: { email, fullName: 'Ops', role: 'OPERATIONS_MANAGER', passwordHash: await hashPassword(PASSWORD), emailVerifiedAt: new Date() } });
      const login = await t.http.post(`${api}/login`).send({ email, password: PASSWORD }).expect(200);
      expect(login.body).toMatchObject({ mfaRequired: true, mfaEnrolled: false });
      const auth = { Authorization: `Bearer ${login.body.accessToken}` };
      const setup = await t.http.post(`${api}/mfa/setup`).set(auth).expect(200);
      expect(setup.body.otpauthUri).toMatch(/^otpauth:\/\/totp\//);
      const stored = await t.prisma.user.findUniqueOrThrow({ where: { email } });
      expect(stored.mfaSecretEnc).not.toContain(setup.body.secret);
      await t.http.post(`${api}/mfa/enable`).set(auth).send({ code: '000000' }).expect(400);
      const enabled = await t.http.post(`${api}/mfa/enable`).set(auth).send({ code: totp(setup.body.secret) }).expect(200);
      expect(enabled.body.recoveryCodes).toHaveLength(8);
      await t.http.get(`${api}/sessions`).set(auth).expect(200);

      // A recovery code works once on a new session.
      const again = await t.http.post(`${api}/login`).send({ email, password: PASSWORD }).expect(200);
      const auth2 = { Authorization: `Bearer ${again.body.accessToken}` };
      await t.http.post(`${api}/mfa/verify`).set(auth2).send({ code: enabled.body.recoveryCodes[0] }).expect(204);
      const third = await t.http.post(`${api}/login`).send({ email, password: PASSWORD }).expect(200);
      await t.http.post(`${api}/mfa/verify`).set('Authorization', `Bearer ${third.body.accessToken}`).send({ code: enabled.body.recoveryCodes[0] }).expect(401);
    });
  });

  describe('regressions from security review', () => {
    it('a password planted before verification never survives onto the verified account', async () => {
      const email = uniqueEmail('victim');
      const attackerPassword = 'planted-secret-phrase-77';
      await t.http.post(`${api}/register`).send({ fullName: 'Attacker', email, password: attackerPassword }).expect(202);
      // The real owner registers later; their details replace the pending ones.
      await t.prisma.oneTimeCode.deleteMany();
      await t.http.post(`${api}/register`).send({ fullName: 'Real Owner', email, password: PASSWORD }).expect(202);
      const code = await lastCode(t, email);
      // Knowing the code is not enough without the password that goes with it.
      await t.http.post(`${api}/verify-email`).send({ email, code, password: attackerPassword }).expect(400);
      await t.http.post(`${api}/verify-email`).send({ email, code, password: PASSWORD }).expect(200);
      await t.http.post(`${api}/login`).send({ email, password: attackerPassword }).expect(401);
      const me = await t.prisma.user.findUniqueOrThrow({ where: { email } });
      expect(me.fullName).toBe('Real Owner');
    });

    it('code sign-in on a never-verified account drops the planted password and sessions', async () => {
      const email = uniqueEmail('victim');
      await t.http.post(`${api}/register`).send({ fullName: 'Attacker', email, password: PASSWORD }).expect(202);
      await t.prisma.oneTimeCode.deleteMany();
      await t.http.post(`${api}/otp/request`).send({ identifier: email }).expect(202);
      await t.http.post(`${api}/otp/verify`).send({ identifier: email, code: await lastCode(t, email) }).expect(200);
      const user = await t.prisma.user.findUniqueOrThrow({ where: { email } });
      expect(user.passwordHash).toBeNull();
      expect(user.emailVerifiedAt).not.toBeNull();
      await t.http.post(`${api}/login`).send({ email, password: PASSWORD }).expect(401);
    });

    it('signing in again with the password does not reset the second-factor lock', async () => {
      const staff = await signInStaff(t, 'ADMIN');
      const attempt = async () => {
        const login = await t.http.post(`${api}/login`).send({ email: staff.email, password: PASSWORD }).expect(200);
        return t.http.post(`${api}/mfa/verify`).set('Authorization', `Bearer ${login.body.accessToken}`).send({ code: '000000' });
      };
      for (let i = 0; i < 5; i++) expect((await attempt()).status).toBe(401);
      // Sixth try on yet another fresh session is locked out, even with the right code.
      const login = await t.http.post(`${api}/login`).send({ email: staff.email, password: PASSWORD }).expect(200);
      const res = await t.http.post(`${api}/mfa/verify`).set('Authorization', `Bearer ${login.body.accessToken}`).send({ code: totp(staff.secret, Date.now() + 30_000) });
      expect(res.status).toBe(429);
    });

    it('an authenticator code cannot be used twice', async () => {
      const staff = await signInStaff(t, 'ADMIN');
      const code = totp(staff.secret, Date.now() + 30_000);
      const a = await t.http.post(`${api}/login`).send({ email: staff.email, password: PASSWORD }).expect(200);
      await t.http.post(`${api}/mfa/verify`).set('Authorization', `Bearer ${a.body.accessToken}`).send({ code }).expect(204);
      const b = await t.http.post(`${api}/login`).send({ email: staff.email, password: PASSWORD }).expect(200);
      await t.http.post(`${api}/mfa/verify`).set('Authorization', `Bearer ${b.body.accessToken}`).send({ code }).expect(401);
    });

    it('a customer promoted to staff cannot use a session opened as a customer', async () => {
      const u = await signUpCustomer(t);
      expect((await t.prisma.session.findFirstOrThrow({ where: { userId: u.id } })).mfaVerified).toBe(false);
      await t.http.get(`${api}/sessions`).set(u.auth).expect(200);
      await t.prisma.user.update({ where: { id: u.id }, data: { role: 'ADMIN' } });
      const res = await t.http.get(`${api}/sessions`).set(u.auth).expect(403);
      expect(res.body.code).toBe('MFA_REQUIRED');
    });

    it('counts every one of several simultaneous wrong passwords', async () => {
      const u = await signUpCustomer(t);
      await Promise.all(Array.from({ length: 6 }, () => t.http.post(`${api}/login`).send({ email: u.email, password: 'wrong-password-1' })));
      const user = await t.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
      expect(user.failedLoginCount).toBe(5);
      expect(user.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
    });

    it('asking for new codes does not buy more guesses', async () => {
      const u = await signUpCustomer(t);
      await t.prisma.oneTimeCode.deleteMany();
      // Fifteen wrong guesses already made today, spread over earlier codes.
      await t.prisma.oneTimeCode.createMany({
        data: [0, 1, 2].map(() => ({ purpose: 'LOGIN' as const, identifier: u.email, userId: u.id, secretHash: 'x', attempts: 5, expiresAt: new Date(Date.now() - 1000), createdAt: new Date(Date.now() - 600_000) })),
      });
      const before = await t.prisma.notificationDelivery.count({ where: { recipient: u.email } });
      await t.http.post(`${api}/otp/request`).send({ identifier: u.email }).expect(202);
      expect(await t.prisma.notificationDelivery.count({ where: { recipient: u.email } })).toBe(before);
    });

    it('caps simultaneous second-factor guesses at the allowance', async () => {
      const staff = await signInStaff(t, 'ADMIN');
      const login = await t.http.post(`${api}/login`).send({ email: staff.email, password: PASSWORD }).expect(200);
      const auth = { Authorization: `Bearer ${login.body.accessToken}` };
      const results = await Promise.all(Array.from({ length: 12 }, () => t.http.post(`${api}/mfa/verify`).set(auth).send({ code: '000000' })));
      const statuses = results.map((r) => r.status);
      expect(statuses.filter((s) => s === 401)).toHaveLength(5);
      expect(statuses.filter((s) => s === 429)).toHaveLength(7);
    });

    it('caps simultaneous password guesses at the allowance', async () => {
      const u = await signUpCustomer(t);
      await Promise.all(Array.from({ length: 12 }, () => t.http.post(`${api}/login`).send({ email: u.email, password: 'wrong-password-1' })));
      expect((await t.prisma.user.findUniqueOrThrow({ where: { id: u.id } })).failedLoginCount).toBe(5);
    });

    it('wrong passwords at verification are not charged to the emailed code', async () => {
      const email = uniqueEmail();
      await t.http.post(`${api}/register`).send({ fullName: 'Sita Sharma', email, password: PASSWORD }).expect(202);
      const code = await lastCode(t, email);
      for (let i = 0; i < 8; i++) await t.http.post(`${api}/verify-email`).send({ email, code, password: 'not-the-password-1' }).expect(400);
      expect((await t.prisma.oneTimeCode.findFirstOrThrow({ where: { identifier: email } })).attempts).toBe(0);
      await t.http.post(`${api}/verify-email`).send({ email, code, password: PASSWORD }).expect(200);
    });

    it('re-registering after the owner verified changes nothing', async () => {
      const u = await signUpCustomer(t);
      await t.http.post(`${api}/register`).send({ fullName: 'Someone Else', email: u.email, password: 'planted-secret-phrase-77' }).expect(202);
      await t.http.post(`${api}/login`).send({ email: u.email, password: 'planted-secret-phrase-77' }).expect(401);
      await t.http.post(`${api}/login`).send({ email: u.email, password: PASSWORD }).expect(200);
      await t.http.get(`${api}/me`).set(u.auth).expect(200);
    });

    it('very high failure counts cannot break sign-in once the lock has expired', async () => {
      const u = await signUpCustomer(t);
      const past = new Date(Date.now() - 1000);
      await t.prisma.user.update({ where: { id: u.id }, data: { failedLoginCount: 40, lockedUntil: past } });
      await t.http.post(`${api}/login`).send({ email: u.email, password: 'wrong-password-1' }).expect(401);
      const locked = await t.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
      expect(locked.lockedUntil!.getTime() - Date.now()).toBeLessThanOrEqual(60 * 60_000 + 1000);
      await t.prisma.user.update({ where: { id: u.id }, data: { lockedUntil: past } });
      await t.http.post(`${api}/login`).send({ email: u.email, password: PASSWORD }).expect(200);

      const staff = await signInStaff(t, 'ADMIN');
      await t.prisma.user.update({ where: { id: staff.id }, data: { mfaFailedCount: 40, mfaLockedUntil: past } });
      const login = await t.http.post(`${api}/login`).send({ email: staff.email, password: PASSWORD }).expect(200);
      const auth = { Authorization: `Bearer ${login.body.accessToken}` };
      await t.http.post(`${api}/mfa/verify`).set(auth).send({ code: '000000' }).expect(401);
      await t.prisma.user.update({ where: { id: staff.id }, data: { mfaLockedUntil: past } });
      await t.http.post(`${api}/mfa/verify`).set(auth).send({ code: totp(staff.secret, Date.now() + 30_000) }).expect(204);
    });

    it('a sign-in code sent to a phone stops working once the number is replaced', async () => {
      const u = await signUpCustomer(t);
      const oldPhone = '+9779800000301';
      const newPhone = '+9779800000302';
      const me = '/api/v1/users/me';
      await t.http.post(`${me}/phone`).set(u.auth).send({ phone: oldPhone }).expect(202);
      await t.http.post(`${me}/phone/verify`).set(u.auth).send({ phone: oldPhone, code: await lastCode(t, oldPhone), password: PASSWORD }).expect(200);
      // A sign-in code goes out to the old number...
      await t.http.post(`${api}/otp/request`).send({ identifier: oldPhone }).expect(202);
      const stale = await lastCode(t, oldPhone);
      // ...and then the owner replaces the number.
      await t.http.post(`${me}/phone`).set(u.auth).send({ phone: newPhone }).expect(202);
      await t.http.post(`${me}/phone/verify`).set(u.auth).send({ phone: newPhone, code: await lastCode(t, newPhone), password: PASSWORD }).expect(200);
      await t.http.post(`${api}/otp/verify`).send({ identifier: oldPhone, code: stale }).expect(400);
      // Even a code row that somehow survived is refused, because the number no longer maps to the account.
      await t.prisma.oneTimeCode.updateMany({ where: { identifier: oldPhone }, data: { consumedAt: null } });
      await t.http.post(`${api}/otp/verify`).send({ identifier: oldPhone, code: stale }).expect(400);
    });

    it('signing in ends the session the browser was carrying, even for a different account', async () => {
      const first = await signUpCustomer(t);
      const second = await signUpCustomer(t);
      // The browser still holds the first account's cookie (its sign-out never reached the server).
      const login = await t.http.post(`${api}/login`).set('Cookie', first.cookie).send({ email: second.email, password: PASSWORD }).expect(200);
      await t.http.get(`${api}/me`).set(first.auth).expect(401);
      await t.http.post(`${api}/refresh`).set('Cookie', first.cookie).expect(401);
      await t.http.get(`${api}/me`).set('Authorization', `Bearer ${login.body.accessToken}`).expect(200);
      // A failed sign-in must not end the session already in the browser.
      const third = await signUpCustomer(t);
      await t.http.post(`${api}/login`).set('Cookie', third.cookie).send({ email: second.email, password: 'wrong-password-1' }).expect(401);
      await t.http.get(`${api}/me`).set(third.auth).expect(200);
      // A forged or unknown cookie is simply ignored.
      await t.http.post(`${api}/login`).set('Cookie', 'sw_rt=not-a-real-token').send({ email: second.email, password: PASSWORD }).expect(200);
    });

    it('stores one-time content encrypted for real providers and erases it after sending', async () => {
      const { NotificationsService } = await import('../src/notifications/notifications.service');
      const svc = t.app.get(NotificationsService) as any;
      const original = svc.email;
      const sent: string[] = [];
      svc.email = { name: 'fake-smtp', send: async (m: { body: string }) => void sent.push(m.body) };
      try {
        await svc.send('EMAIL', 'someone@example.test', 'Your code is 123456', { sensitive: true });
        const stored = await t.prisma.notificationDelivery.findFirstOrThrow({ where: { recipient: 'someone@example.test' } });
        expect(stored.body.startsWith('enc:')).toBe(true);
        expect(stored.body).not.toContain('123456');
        await t.jobs.drain();
        expect(sent).toEqual(['Your code is 123456']);
        const after = await t.prisma.notificationDelivery.findUniqueOrThrow({ where: { id: stored.id } });
        expect(after).toMatchObject({ status: 'SENT', body: '[removed]' });
      } finally {
        svc.email = original;
      }
    });
  });

  describe('rate limiting', () => {
    afterEach(() => {
      process.env.RATE_LIMIT_DISABLED = 'true';
    });

    it('throttles repeated sign-in attempts from one address', async () => {
      process.env.RATE_LIMIT_DISABLED = 'false';
      const statuses: number[] = [];
      for (let i = 0; i < 12; i++) {
        const res = await t.http.post(`${api}/login`).send({ email: `nobody${i}@example.test`, password: 'wrong-password-1' });
        statuses.push(res.status);
      }
      expect(statuses.filter((s) => s === 401)).toHaveLength(10);
      expect(statuses.slice(10)).toEqual([429, 429]);
    });
  });
});
