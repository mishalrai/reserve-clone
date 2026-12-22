import { createTestApp, lastCode, PASSWORD, resetDb, Signed, signInStaff, signUpCustomer, TestApp } from './helpers';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');

describe('profile, phone and documents', () => {
  let t: TestApp;
  let u: Signed;
  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDb(t);
    u = await signUpCustomer(t);
  });
  afterAll(() => t.close());

  const me = '/api/v1/users/me';
  const upload = (who: Signed, file: Buffer, name: string, fields: Record<string, string> = { type: 'DRIVING_LICENSE' }) => {
    const req = t.http.post(`${me}/documents`).set(who.auth);
    for (const [k, v] of Object.entries(fields)) req.field(k, v);
    return req.attach('file', file, name);
  };

  describe('profile', () => {
    it('updates name and marketing preference, and nothing else', async () => {
      const res = await t.http.patch(me).set(u.auth).send({ fullName: '  Sita Kumari Sharma ', marketingOptIn: true }).expect(200);
      expect(res.body).toMatchObject({ fullName: 'Sita Kumari Sharma', marketingOptIn: true });
      for (const bad of [{ role: 'ADMIN' }, { email: 'x@example.test' }, { status: 'ACTIVE' }, { emailVerifiedAt: new Date() }, { phone: '+9779811111111' }]) {
        await t.http.patch(me).set(u.auth).send(bad).expect(400);
      }
      expect((await t.prisma.user.findUniqueOrThrow({ where: { id: u.id } })).role).toBe('CUSTOMER');
      await t.http.patch(me).send({ fullName: 'Nobody' }).expect(401);
    });
  });

  describe('phone verification', () => {
    const phone = '+9779800000123';

    it('attaches the number only after the texted code is confirmed', async () => {
      await t.http.post(`${me}/phone`).set(u.auth).send({ phone }).expect(202);
      expect((await t.prisma.user.findUniqueOrThrow({ where: { id: u.id } })).phone).toBeNull();
      await t.http.post(`${me}/phone/verify`).set(u.auth).send({ phone, code: '000000', password: PASSWORD }).expect(400);
      const res = await t.http.post(`${me}/phone/verify`).set(u.auth).send({ phone, code: await lastCode(t, phone), password: PASSWORD }).expect(200);
      expect(res.body).toMatchObject({ phone, phoneVerified: true });
    });

    it('rejects malformed numbers', async () => {
      for (const bad of ['9800000123', '+97798', 'phone', '+0123456789']) await t.http.post(`${me}/phone`).set(u.auth).send({ phone: bad }).expect(400);
    });

    it('a code sent to one account cannot verify the number on another', async () => {
      const other = await signUpCustomer(t);
      await t.http.post(`${me}/phone`).set(u.auth).send({ phone }).expect(202);
      const code = await lastCode(t, phone);
      await t.http.post(`${me}/phone/verify`).set(other.auth).send({ phone, code, password: PASSWORD }).expect(400);
      expect((await t.prisma.user.findUniqueOrThrow({ where: { id: other.id } })).phone).toBeNull();
      // The rightful account can still use it.
      await t.http.post(`${me}/phone/verify`).set(u.auth).send({ phone, code, password: PASSWORD }).expect(200);
    });

    it('does not reveal or disturb a number that belongs to someone else', async () => {
      await t.http.post(`${me}/phone`).set(u.auth).send({ phone }).expect(202);
      await t.http.post(`${me}/phone/verify`).set(u.auth).send({ phone, code: await lastCode(t, phone), password: PASSWORD }).expect(200);
      const other = await signUpCustomer(t);
      const before = await t.prisma.notificationDelivery.count({ where: { recipient: phone } });
      const res = await t.http.post(`${me}/phone`).set(other.auth).send({ phone }).expect(202);
      expect(res.body.message).toMatch(/If the number can be used/);
      expect(await t.prisma.notificationDelivery.count({ where: { recipient: phone } })).toBe(before);
      expect((await t.prisma.user.findUniqueOrThrow({ where: { id: u.id } })).phone).toBe(phone);
    });
  });

  describe('identity documents', () => {
    it('accepts an image or PDF, stores it privately and lists it', async () => {
      const res = await upload(u, PNG, 'licence.png', { type: 'DRIVING_LICENSE', number: '01-06-123456', expiresOn: '2030-01-01' }).expect(201);
      expect(res.body).toMatchObject({ type: 'DRIVING_LICENSE', status: 'PENDING', number: '01-06-123456' });
      await upload(u, PDF, 'passport.pdf', { type: 'PASSPORT' }).expect(201);
      const list = await t.http.get(`${me}/documents`).set(u.auth).expect(200);
      expect(list.body).toHaveLength(2);
      const stored = await t.prisma.storedFile.findFirstOrThrow({ where: { mime: 'image/png' } });
      expect(stored).toMatchObject({ visibility: 'PRIVATE', ownerUserId: u.id, size: PNG.length });
      expect(stored.key).toMatch(/^identity\/[a-f0-9]{32}\.png$/);
    });

    it('decides the type from the bytes, not the name or claimed type', async () => {
      const html = Buffer.from('<html><script>alert(1)</script></html>');
      await upload(u, html, 'licence.png').expect(400);
      await t.http.post(`${me}/documents`).set(u.auth).field('type', 'DRIVING_LICENSE').attach('file', html, { filename: 'a.png', contentType: 'image/png' }).expect(400);
      const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)]);
      await upload(u, exe, 'licence.pdf').expect(400);
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
      await upload(u, svg, 'licence.svg').expect(400);
      // A real PNG with a hostile name is stored under a server-generated key.
      await upload(u, PNG, '../../../../etc/passwd').expect(201);
      const stored = await t.prisma.storedFile.findFirstOrThrow();
      expect(stored.key).not.toMatch(/passwd|\.\./);
      expect(await t.prisma.storedFile.count()).toBe(1);
    });

    it('rejects missing files, oversized files, bad fields and expired documents', async () => {
      await t.http.post(`${me}/documents`).set(u.auth).field('type', 'DRIVING_LICENSE').expect(400);
      await upload(u, Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]), 'big.png').expect(413);
      await upload(u, PNG, 'a.png', { type: 'LIBRARY_CARD' }).expect(400);
      await upload(u, PNG, 'a.png', { type: 'DRIVING_LICENSE', expiresOn: '2020-01-01' }).expect(400);
      await upload(u, PNG, 'a.png', { type: 'DRIVING_LICENSE', status: 'APPROVED' }).expect(400);
      expect(await t.prisma.userDocument.count()).toBe(0);
    });

    it('serves a private document to its owner and reviewing staff only', async () => {
      const res = await upload(u, PNG, 'licence.png').expect(201);
      const url = res.body.file as string;
      const mine = await t.http.get(url).set(u.auth).expect(200);
      expect(mine.headers['content-type']).toBe('image/png');
      expect(mine.headers['x-content-type-options']).toBe('nosniff');
      expect(mine.headers['cache-control']).toMatch(/no-store/);

      const other = await signUpCustomer(t);
      await t.http.get(url).set(other.auth).expect(404);
      await t.http.get(url).expect(404);
      await t.http.get(url).set('Authorization', 'Bearer garbage').expect(404);
      await t.http.get('/api/v1/files/does-not-exist').set(u.auth).expect(404);

      const ops = await signInStaff(t, 'OPERATIONS_MANAGER');
      await t.http.get(url).set(ops.auth).expect(200);
      // Finance staff have no business reading identity documents.
      const finance = await signInStaff(t, 'FINANCE_MANAGER');
      await t.http.get(url).set(finance.auth).expect(404);
    });

    it('PDFs are sent as downloads, never rendered inline', async () => {
      const res = await upload(u, PDF, 'passport.pdf', { type: 'PASSPORT' }).expect(201);
      const file = await t.http.get(res.body.file).set(u.auth).expect(200);
      expect(file.headers['content-disposition']).toMatch(/^attachment/);
    });

    it('a pending document can be withdrawn by its owner only; an approved one stays', async () => {
      const other = await signUpCustomer(t);
      const a = await upload(u, PNG, 'a.png').expect(201);
      await t.http.delete(`${me}/documents/${a.body.id}`).set(other.auth).expect(404);
      await t.http.delete(`${me}/documents/${a.body.id}`).set(u.auth).expect(204);
      expect(await t.prisma.storedFile.count()).toBe(0);
      const b = await upload(u, PNG, 'b.png').expect(201);
      await t.prisma.userDocument.update({ where: { id: b.body.id }, data: { status: 'APPROVED' } });
      await t.http.delete(`${me}/documents/${b.body.id}`).set(u.auth).expect(409);
    });

    it('limits how many documents can wait for review', async () => {
      for (let i = 0; i < 5; i++) await upload(u, PNG, `${i}.png`).expect(201);
      await upload(u, PNG, 'six.png').expect(409);
    });
  });

  describe('account deletion', () => {
    it('erases personal data, ends sessions and frees the email for re-registration', async () => {
      await upload(u, PNG, 'licence.png').expect(201);
      await t.http.post(`${me}/delete`).set(u.auth).send({ password: PASSWORD }).expect(204);
      const user = await t.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
      expect(user).toMatchObject({ status: 'DELETED', fullName: 'Deleted user', phone: null, passwordHash: null });
      expect(user.email).toMatch(/@deleted\.invalid$/);
      expect(await t.prisma.userDocument.count()).toBe(0);
      expect(await t.prisma.storedFile.count()).toBe(0);
      await t.http.get('/api/v1/auth/me').set(u.auth).expect(401);
      await t.http.post('/api/v1/auth/register').send({ fullName: 'Back Again', email: u.email, password: 'violet-anchor-93-river' }).expect(202);
      expect(await t.prisma.user.count({ where: { email: u.email } })).toBe(1);
    });

    it('needs the password, and a stolen session alone cannot delete the account or add a phone', async () => {
      for (const body of [{}, { password: 'not-the-password-1' }, { code: '123456' }]) {
        expect((await t.http.post(`${me}/delete`).set(u.auth).send(body).expect(403)).body.code).toBe('STEP_UP_REQUIRED');
      }
      expect((await t.prisma.user.findUniqueOrThrow({ where: { id: u.id } })).status).toBe('ACTIVE');
      const phone = '+9779800000777';
      await t.http.post(`${me}/phone`).set(u.auth).send({ phone }).expect(202);
      await t.http.post(`${me}/phone/verify`).set(u.auth).send({ phone, code: await lastCode(t, phone) }).expect(403);
      expect((await t.prisma.user.findUniqueOrThrow({ where: { id: u.id } })).phone).toBeNull();
    });

    it('wrong step-up passwords lock like wrong sign-in passwords', async () => {
      for (let i = 0; i < 5; i++) await t.http.post(`${me}/delete`).set(u.auth).send({ password: 'not-the-password-1' }).expect(403);
      await t.http.post(`${me}/delete`).set(u.auth).send({ password: PASSWORD }).expect(403);
      expect((await t.prisma.user.findUniqueOrThrow({ where: { id: u.id } })).status).toBe('ACTIVE');
    });

    it('an account without a password confirms with an emailed code', async () => {
      const email = `g-${Date.now()}@example.test`;
      t.google.tokens.set('d'.repeat(30), { sub: 'sub-del', email, emailVerified: true, name: 'Gita Rai' });
      const login = await t.http.post('/api/v1/auth/google').send({ idToken: 'd'.repeat(30) }).expect(200);
      const auth = { Authorization: `Bearer ${login.body.accessToken}` };
      await t.http.post(`${me}/delete`).set(auth).send({ password: 'anything-at-all-1' }).expect(403);
      await t.http.post('/api/v1/auth/step-up/request').set(auth).expect(202);
      const code = await lastCode(t, email);
      await t.http.post(`${me}/delete`).set(auth).send({ code: code === '000000' ? '111111' : '000000' }).expect(403);
      await t.http.post(`${me}/delete`).set(auth).send({ code }).expect(204);
      const notice = await t.prisma.notificationDelivery.findFirstOrThrow({ where: { recipient: email }, orderBy: { createdAt: 'desc' } });
      expect(notice.subject).toBe('Your account has been closed');
    });

    it('adding a phone signs out other sessions, is audited, and the owner is told by email', async () => {
      const other = await t.http.post('/api/v1/auth/login').send({ email: u.email, password: PASSWORD }).expect(200);
      const phone = '+9779800000888';
      await t.http.post(`${me}/phone`).set(u.auth).send({ phone }).expect(202);
      await t.http.post(`${me}/phone/verify`).set(u.auth).send({ phone, code: await lastCode(t, phone), password: PASSWORD }).expect(200);
      await t.http.get('/api/v1/auth/me').set('Authorization', `Bearer ${other.body.accessToken}`).expect(401);
      await t.http.get('/api/v1/auth/me').set(u.auth).expect(200);
      expect(await t.prisma.auditLog.count({ where: { action: 'user.phone_changed', targetId: u.id } })).toBe(1);
      const mail = await t.prisma.notificationDelivery.findFirstOrThrow({ where: { recipient: u.email }, orderBy: { createdAt: 'desc' } });
      expect(mail.subject).toBe('Phone number added to your account');
    });

    it('deleting an account does not reset the limit on code guesses for its address', async () => {
      await t.prisma.oneTimeCode.createMany({
        data: [0, 1, 2].map(() => ({ purpose: 'LOGIN' as const, identifier: u.email, userId: u.id, secretHash: 'x', attempts: 5, expiresAt: new Date(Date.now() - 1000) })),
      });
      await t.http.post(`${me}/delete`).set(u.auth).send({ password: PASSWORD }).expect(204);
      const rows = await t.prisma.oneTimeCode.findMany({ where: { identifier: u.email, purpose: 'LOGIN' } });
      expect(rows).toHaveLength(3);
      expect(rows.every((r) => r.userId === null && r.consumedAt !== null && r.attempts === 5)).toBe(true);
      // They are purged once they have aged out.
      // Three days on. (The clean-up never removes a code that could still be used, so the expiry ages with it.)
      await t.prisma.oneTimeCode.updateMany({ data: { createdAt: new Date(Date.now() - 3 * 86_400_000), expiresAt: new Date(Date.now() - 3 * 86_400_000 + 600_000) } });
      await t.jobs.runRecurring();
      expect(await t.prisma.oneTimeCode.count({ where: { identifier: u.email } })).toBe(0);
    });

    it('a reservation still in checkout is released when the account is closed', async () => {
      const { seedCatalog, ktmAt, key } = await import('./fixtures');
      const c = await seedCatalog(t);
      const h = await t.http.post('/api/v1/bookings/holds').set(u.auth).set('Idempotency-Key', key())
        .send({ service: 'ONE_WAY', vehicleId: c.car1.id, pickupLocationId: c.ktm.id, destinationLocationId: c.pkr.id, pickupAt: ktmAt(3).toISOString() }).expect(201);
      await t.http.post(`${me}/delete`).set(u.auth).send({ password: PASSWORD }).expect(204);
      const b = await t.prisma.booking.findUniqueOrThrow({ where: { id: h.body.id }, include: { allocation: true } });
      expect(b.status).toBe('CANCELLED');
      expect(b.allocation!.active).toBe(false);
    });

    it('is refused while a booking is open', async () => {
      const { seedCatalog, ktmAt, key, contact } = await import('./fixtures');
      const c = await seedCatalog(t);
      const h = await t.http.post('/api/v1/bookings/holds').set(u.auth).set('Idempotency-Key', key())
        .send({ service: 'ONE_WAY', vehicleId: c.car1.id, pickupLocationId: c.ktm.id, destinationLocationId: c.pkr.id, pickupAt: ktmAt(3).toISOString() }).expect(201);
      await t.http.post(`/api/v1/bookings/${h.body.id}/confirm`).set(u.auth).send({ ...contact, paymentMethod: 'CASH' }).expect(200);
      expect((await t.http.post(`${me}/delete`).set(u.auth).send({ password: PASSWORD }).expect(409)).body.code).toBe('OPEN_BOOKINGS');
      await t.http.post(`/api/v1/bookings/${h.body.id}/cancel`).set(u.auth).send({ reason: 'Leaving' }).expect(200);
      await t.http.post(`${me}/delete`).set(u.auth).send({ password: PASSWORD }).expect(204);
      // The booking survives as a record, stripped of contact details.
      const b = await t.prisma.booking.findUniqueOrThrow({ where: { id: h.body.id } });
      expect(b).toMatchObject({ contactName: null, contactPhone: null, contactEmail: null, pickupPoint: null });
    });
  });
});
