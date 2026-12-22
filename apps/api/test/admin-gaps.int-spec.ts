import { contact, key, ktmAt, seedCatalog, Catalog } from './fixtures';
import { createTestApp, resetDb, Signed, signInStaff, signUpCustomer, TestApp } from './helpers';
import { PNG } from './manage-helpers';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');

describe('admin: vehicle paperwork, clearing fields and the driver picker', () => {
  let t: TestApp;
  let c: Catalog;
  let admin: Signed;
  /** A second member of staff: whoever uploaded a document cannot approve it. */
  let checker: Signed;
  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDb(t);
    c = await seedCatalog(t);
    admin = await signInStaff(t, 'ADMIN');
    checker = await signInStaff(t, 'ADMIN');
  });
  afterAll(() => t.close());

  const A = '/api/v1/admin';
  const upload = (who: Signed, vehicleId: string, file: Buffer, name: string, fields: Record<string, string> = { type: 'BLUEBOOK' }) => {
    const req = t.http.post(`${A}/vehicles/${vehicleId}/documents`).set(who.auth);
    for (const [k, v] of Object.entries(fields)) req.field(k, v);
    return req.attach('file', file, name);
  };
  const review = (who: Signed, id: string, body: object) => t.http.post(`${A}/vehicle-documents/${id}/review`).set(who.auth).send(body);
  const future = () => ktmAt(400).toISOString().slice(0, 10);

  describe('vehicle documents', () => {
    it('uploads a document for a vehicle, stores the file privately and lists it', async () => {
      const res = await upload(admin, c.car1.id, PNG, 'bluebook.png', { type: 'bluebook', expiresOn: future() }).expect(201);
      expect(res.body).toMatchObject({ vehicleId: c.car1.id, type: 'BLUEBOOK', status: 'PENDING', reviewNote: null, reviewedAt: null });
      expect(res.body.expiresOn.slice(0, 10)).toBe(future());
      expect(res.body.file).toMatch(/^\/api\/v1\/files\/[a-z0-9]+$/);
      expect(Object.keys(res.body).sort()).toEqual(['createdAt', 'expiresOn', 'file', 'id', 'reviewNote', 'reviewedAt', 'status', 'type', 'vehicleId']);
      await upload(admin, c.car1.id, PDF, 'insurance.pdf', { type: 'INSURANCE' }).expect(201);
      await upload(admin, c.car2.id, PNG, 'permit.png', { type: 'PERMIT' }).expect(201);

      const list = await t.http.get(`${A}/vehicles/${c.car1.id}/documents`).set(admin.auth).expect(200);
      expect(list.body.map((d: any) => d.type).sort()).toEqual(['BLUEBOOK', 'INSURANCE']);
      expect((await t.http.get(`${A}/vehicles/${c.car2.id}/documents`).set(admin.auth).expect(200)).body).toHaveLength(1);

      const stored = await t.prisma.storedFile.findFirstOrThrow({ where: { id: res.body.file.split('/').pop() } });
      expect(stored).toMatchObject({ visibility: 'PRIVATE', purpose: 'vehicledoc', mime: 'image/png', size: PNG.length });
      expect(stored.key).toMatch(/^vehicledoc\/[a-f0-9]{32}\.png$/);
      const row = await t.prisma.vehicleDocument.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(row.uploadedById).toBe(admin.id);

      const audit = await t.prisma.auditLog.findMany({ where: { action: 'vehicle.document_added' } });
      expect(audit).toHaveLength(3);
      expect(audit.find((a) => a.targetId === res.body.id)).toMatchObject({ actorId: admin.id, targetType: 'VehicleDocument', meta: { vehicleId: c.car1.id, type: 'BLUEBOOK' } });
    });

    it('validates the upload: a file, a known type, a future expiry, an existing vehicle, real file bytes', async () => {
      await t.http.post(`${A}/vehicles/${c.car1.id}/documents`).set(admin.auth).field('type', 'BLUEBOOK').expect(400);
      await upload(admin, c.car1.id, PNG, 'x.png', {}).expect(400);
      await upload(admin, c.car1.id, PNG, 'x.png', { type: 'SELFIE' }).expect(400);
      await upload(admin, c.car1.id, PNG, 'x.png', { type: 'BLUEBOOK', expiresOn: 'soon' }).expect(400);
      await upload(admin, c.car1.id, PNG, 'x.png', { type: 'BLUEBOOK', expiresOn: '2020-01-01' }).expect(400);
      await upload(admin, c.car1.id, PNG, 'x.png', { type: 'BLUEBOOK', status: 'APPROVED' }).expect(400);
      await upload(admin, c.car1.id, PNG, 'x.png', { type: 'BLUEBOOK', vehicleId: c.car2.id }).expect(400);
      await upload(admin, 'missing', PNG, 'x.png').expect(404);
      await upload(admin, c.car1.id, Buffer.from('<html><script>alert(1)</script></html>'), 'bluebook.png').expect(400);
      await upload(admin, c.car1.id, Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)]), 'bluebook.pdf').expect(400);
      await upload(admin, c.car1.id, Buffer.alloc(5 * 1024 * 1024 + 1, 1), 'big.png').expect(413);
      await t.http.get(`${A}/vehicles/missing/documents`).set(admin.auth).expect(404);
      // An empty expiry field (as a browser form sends it) means "none".
      const blank = await upload(admin, c.car1.id, PNG, 'x.png', { type: 'OTHER', expiresOn: '' }).expect(201);
      expect(blank.body.expiresOn).toBeNull();
      expect(await t.prisma.vehicleDocument.count()).toBe(1);
      // Nothing is left behind by the refused uploads.
      expect(await t.prisma.storedFile.count({ where: { purpose: 'vehicledoc' } })).toBe(1);
    });

    it('caps the documents waiting for review on one vehicle', async () => {
      for (let i = 0; i < 10; i++) await upload(admin, c.car1.id, PNG, `d${i}.png`, { type: 'OTHER' }).expect(201);
      const res = await upload(admin, c.car1.id, PNG, 'd11.png', { type: 'OTHER' }).expect(409);
      expect(res.body.code).toBe('TOO_MANY_PENDING');
      expect(await t.prisma.storedFile.count({ where: { purpose: 'vehicledoc' } })).toBe(10);
      await upload(admin, c.car2.id, PNG, 'other-vehicle.png', { type: 'OTHER' }).expect(201);
    });

    it('the file is served only to staff who may see vehicles', async () => {
      const doc = (await upload(admin, c.car1.id, PNG, 'bluebook.png').expect(201)).body;
      const ok = await t.http.get(doc.file).set(admin.auth).expect(200);
      expect(ok.headers['content-type']).toBe('image/png');
      expect(ok.headers['cache-control']).toBe('private, no-store');
      expect(Buffer.compare(ok.body, PNG)).toBe(0);
      // Support agents hold vehicles.view (and nothing about verification).
      await t.http.get(doc.file).set((await signInStaff(t, 'SUPPORT_AGENT')).auth).expect(200);

      await t.http.get(doc.file).expect(404);
      await t.http.get(doc.file).set((await signUpCustomer(t)).auth).expect(404);
      // Finance has neither vehicles.view nor verification.review.
      await t.http.get(doc.file).set((await signInStaff(t, 'FINANCE_MANAGER')).auth).expect(404);
      // A staff session that has not passed its second factor.
      const login = await t.http.post('/api/v1/auth/login').send({ email: admin.email, password: 'violet-anchor-93-river' }).expect(200);
      await t.http.get(doc.file).set('Authorization', `Bearer ${login.body.accessToken}`).expect(404);
    });

    it('having uploaded the file gives no lasting access once the role is gone', async () => {
      const ops = await signInStaff(t, 'OPERATIONS_MANAGER');
      const doc = (await upload(ops, c.car1.id, PNG, 'bluebook.png').expect(201)).body;
      await t.http.get(doc.file).set(ops.auth).expect(200);
      await t.prisma.user.update({ where: { id: ops.id }, data: { role: 'CUSTOMER' } });
      await t.http.get(doc.file).set(ops.auth).expect(404);
    });

    it('customer identity files stay with their owner and the verification reviewers', async () => {
      const u = await signUpCustomer(t);
      const up = await t.http.post('/api/v1/users/me/documents').set(u.auth).field('type', 'PASSPORT').attach('file', PNG, 'p.png').expect(201);
      await t.http.get(up.body.file).set(u.auth).expect(200);
      await t.http.get(up.body.file).set(admin.auth).expect(200);
      // vehicles.view alone opens vehicle paperwork, not people's identity documents.
      await t.http.get(up.body.file).set((await signInStaff(t, 'SUPPORT_AGENT')).auth).expect(404);
    });

    it('lists the pending queue across vehicles, oldest first, and other statuses on request', async () => {
      const first = (await upload(admin, c.car2.id, PNG, 'a.png', { type: 'INSURANCE' }).expect(201)).body;
      const second = (await upload(admin, c.car1.id, PNG, 'b.png', { type: 'BLUEBOOK' }).expect(201)).body;
      const third = (await upload(admin, c.car1.id, PNG, 'c.png', { type: 'PERMIT' }).expect(201)).body;
      await review(checker, third.id, { approve: true }).expect(200);

      const queue = await t.http.get(`${A}/vehicle-documents`).set(admin.auth).expect(200);
      expect(queue.body).toMatchObject({ total: 2, page: 1, pageSize: 20 });
      expect(queue.body.items.map((d: any) => d.id)).toEqual([first.id, second.id]);
      expect(queue.body.items[0]).toMatchObject({ type: 'INSURANCE', status: 'PENDING', vehicle: { id: c.car2.id, name: 'Compact SUV', plateNumber: 'BA 1 PA 1002', supplier: { name: 'Himal Wheels' } } });
      expect(queue.body.items[0].file).toMatch(/^\/api\/v1\/files\//);

      const approved = await t.http.get(`${A}/vehicle-documents`).query({ status: 'APPROVED' }).set(admin.auth).expect(200);
      expect(approved.body.items.map((d: any) => d.id)).toEqual([third.id]);
      const paged = await t.http.get(`${A}/vehicle-documents`).query({ pageSize: 1, page: 2 }).set(admin.auth).expect(200);
      expect(paged.body.items.map((d: any) => d.id)).toEqual([second.id]);
      await t.http.get(`${A}/vehicle-documents`).query({ status: 'LOST' }).set(admin.auth).expect(400);
      await t.http.get(`${A}/vehicle-documents`).query({ pageSize: 101 }).set(admin.auth).expect(400);

      // The dashboard's count is the customer queue plus this one.
      const dash = await t.http.get(`${A}/dashboard`).set(admin.auth).expect(200);
      expect(dash.body.pendingDocumentReviews).toBe(2);
    });

    it('approves once; a rejection needs a reason and keeps it', async () => {
      const a = (await upload(admin, c.car1.id, PNG, 'a.png', { type: 'BLUEBOOK', expiresOn: future() }).expect(201)).body;
      const b = (await upload(admin, c.car1.id, PNG, 'b.png', { type: 'INSURANCE' }).expect(201)).body;
      const reviewer = await signInStaff(t, 'OPERATIONS_MANAGER');

      const ok = await review(reviewer, a.id, { approve: true }).expect(200);
      expect(ok.body).toMatchObject({ id: a.id, status: 'APPROVED', reviewNote: null });
      expect(ok.body.reviewedAt).toBeTruthy();
      const again = await review(reviewer, a.id, { approve: false, note: 'Changed my mind' }).expect(409);
      expect(again.body.code).toBe('INVALID_STATE');

      await review(reviewer, b.id, { approve: false }).expect(400);
      await review(reviewer, b.id, { approve: false, note: '  ' }).expect(400);
      await review(reviewer, b.id, { approve: false, note: 'no' }).expect(400);
      await review(reviewer, b.id, { approve: 'yes' }).expect(400);
      await review(reviewer, b.id, {}).expect(400);
      await review(reviewer, b.id, { approve: true, status: 'APPROVED' }).expect(400);
      const no = await review(reviewer, b.id, { approve: false, note: ' The policy page is cut off ' }).expect(200);
      expect(no.body).toMatchObject({ status: 'REJECTED', reviewNote: 'The policy page is cut off' });
      await review(reviewer, 'missing', { approve: true }).expect(404);

      const rows = await t.prisma.vehicleDocument.findMany({ orderBy: { createdAt: 'asc' } });
      expect(rows.map((r) => [r.status, r.reviewedById])).toEqual([['APPROVED', reviewer.id], ['REJECTED', reviewer.id]]);
      const listed = await t.http.get(`${A}/vehicles/${c.car1.id}/documents`).set(admin.auth).expect(200);
      expect(listed.body.find((d: any) => d.id === b.id).reviewNote).toBe('The policy page is cut off');

      const audit = await t.prisma.auditLog.findMany({ where: { action: { in: ['vehicle.document_approved', 'vehicle.document_rejected'] } }, orderBy: { createdAt: 'asc' } });
      expect(audit.map((x) => [x.action, x.targetId, x.actorId])).toEqual([['vehicle.document_approved', a.id, reviewer.id], ['vehicle.document_rejected', b.id, reviewer.id]]);
      expect(audit[1].meta).toMatchObject({ vehicleId: c.car1.id, type: 'INSURANCE', note: 'The policy page is cut off' });
    });

    it('two reviewers deciding at once: exactly one decision is recorded', async () => {
      const doc = (await upload(admin, c.car1.id, PNG, 'a.png').expect(201)).body;
      const other = await signInStaff(t, 'OPERATIONS_MANAGER');
      const results = await Promise.all([review(checker, doc.id, { approve: true }), review(other, doc.id, { approve: false, note: 'Not readable' }), review(checker, doc.id, { approve: true })]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
      expect(await t.prisma.auditLog.count({ where: { targetId: doc.id, action: { in: ['vehicle.document_approved', 'vehicle.document_rejected'] } } })).toBe(1);
    });

    it('whoever uploaded a document cannot approve it; someone else can, and the uploader may still reject it', async () => {
      const mine = (await upload(admin, c.car1.id, PNG, 'a.png').expect(201)).body;
      const refused = await review(admin, mine.id, { approve: true }).expect(403);
      expect(refused.body).toMatchObject({ statusCode: 403, code: 'SEPARATION_OF_DUTIES', message: 'A document you uploaded must be approved by someone else' });
      // Asking many times at once changes nothing.
      const burst = await Promise.all([1, 2, 3].map(() => review(admin, mine.id, { approve: true })));
      expect(burst.map((r) => r.status)).toEqual([403, 403, 403]);
      expect(await t.prisma.vehicleDocument.findUniqueOrThrow({ where: { id: mine.id } })).toMatchObject({ status: 'PENDING', reviewedById: null, reviewedAt: null });
      expect(await t.prisma.auditLog.count({ where: { action: 'vehicle.document_approved' } })).toBe(0);
      expect((await review(checker, mine.id, { approve: true }).expect(200)).body.status).toBe('APPROVED');

      // Rejecting your own upload only withdraws it.
      const wrong = (await upload(admin, c.car1.id, PNG, 'b.png').expect(201)).body;
      expect((await review(admin, wrong.id, { approve: false, note: 'Uploaded the wrong scan' }).expect(200)).body.status).toBe('REJECTED');

      // A document with no recorded uploader (older rows) can be approved by any reviewer.
      const old = (await upload(admin, c.car2.id, PNG, 'c.png').expect(201)).body;
      await t.prisma.vehicleDocument.update({ where: { id: old.id }, data: { uploadedById: null } });
      await review(admin, old.id, { approve: true }).expect(200);
    });

    it('a document that has expired since it was uploaded cannot be approved, only rejected', async () => {
      const doc = (await upload(admin, c.car1.id, PNG, 'a.png', { type: 'INSURANCE', expiresOn: future() }).expect(201)).body;
      await t.prisma.vehicleDocument.update({ where: { id: doc.id }, data: { expiresOn: new Date(Date.now() - 86_400_000) } });
      await review(checker, doc.id, { approve: true }).expect(400);
      await review(checker, doc.id, { approve: false, note: 'Insurance has lapsed' }).expect(200);
    });

    it('viewing, uploading and reviewing each need their own permission', async () => {
      const doc = (await upload(admin, c.car1.id, PNG, 'a.png').expect(201)).body;
      const support = await signInStaff(t, 'SUPPORT_AGENT'); // vehicles.view only
      const finance = await signInStaff(t, 'FINANCE_MANAGER'); // none of them
      await t.http.get(`${A}/vehicles/${c.car1.id}/documents`).set(support.auth).expect(200);
      await upload(support, c.car1.id, PNG, 'b.png').expect(403);
      await t.http.get(`${A}/vehicle-documents`).set(support.auth).expect(403);
      await review(support, doc.id, { approve: true }).expect(403);
      await t.http.get(`${A}/vehicles/${c.car1.id}/documents`).set(finance.auth).expect(403);
      await t.http.get(`${A}/vehicle-documents`).set(finance.auth).expect(403);
      await review(finance, doc.id, { approve: true }).expect(403);
      expect((await t.prisma.vehicleDocument.findUniqueOrThrow({ where: { id: doc.id } })).status).toBe('PENDING');
      expect(await t.prisma.vehicleDocument.count()).toBe(1);
    });
  });

  describe('clearing optional fields with null', () => {
    it('supplier phone and email', async () => {
      const s = (await t.http.post(`${A}/suppliers`).set(admin.auth).send({ name: 'Valley Rides', phone: '+9779800000001', email: 'rides@example.test' }).expect(201)).body;
      const patch = (body: object) => t.http.patch(`${A}/suppliers/${s.id}`).set(admin.auth).send(body);
      expect((await patch({ phone: null }).expect(200)).body).toMatchObject({ phone: null, email: 'rides@example.test', name: 'Valley Rides' });
      expect((await patch({ email: null, phone: '+9779800000002' }).expect(200)).body).toMatchObject({ phone: '+9779800000002', email: null });
      // Leaving a field out changes nothing.
      expect((await patch({ name: 'Valley Rides Pvt' }).expect(200)).body).toMatchObject({ phone: '+9779800000002', email: null, name: 'Valley Rides Pvt' });
      // An empty string is not a way to clear, and values are still validated.
      await patch({ phone: '' }).expect(400);
      await patch({ email: 'not-an-email' }).expect(400);
      // What cannot be empty refuses null with a 400 rather than failing in the database.
      await patch({ name: null }).expect(400);
      await patch({ isActive: null }).expect(400);
      const audit = await t.prisma.auditLog.findMany({ where: { action: 'supplier.updated', targetId: s.id }, orderBy: { createdAt: 'asc' } });
      expect(audit).toHaveLength(3);
      expect(audit[0].meta).toEqual({ phone: null });
    });

    it('driver supplier and licence expiry', async () => {
      const d = (await t.http.post(`${A}/drivers`).set(admin.auth).send({ fullName: 'Ram Thapa', phone: '+9779800000555', licenseNumber: '01-06-555555', licenseExpiresOn: '2031-01-01', supplierId: c.supplier.id }).expect(201)).body;
      const patch = (body: object) => t.http.patch(`${A}/drivers/${d.id}`).set(admin.auth).send(body);
      expect((await patch({ supplierId: null }).expect(200)).body).toMatchObject({ supplierId: null, fullName: 'Ram Thapa' });
      expect((await patch({ licenseExpiresOn: null }).expect(200)).body).toMatchObject({ licenseExpiresOn: null, licenseNumber: '01-06-555555' });
      const listed = await t.http.get(`${A}/drivers`).query({ search: 'ram' }).set(admin.auth).expect(200);
      expect(listed.body.items[0]).toMatchObject({ supplier: null, supplierId: null, licenseExpiresOn: null });
      // Both can be set again.
      expect((await patch({ supplierId: c.supplier.id, licenseExpiresOn: '2032-06-30' }).expect(200)).body).toMatchObject({ supplierId: c.supplier.id });
      await patch({ supplierId: 'missing' }).expect(400);
      await patch({ licenseExpiresOn: '' }).expect(400);
      await patch({ fullName: null }).expect(400);
      await patch({ phone: null }).expect(400);
      await patch({ licenseNumber: null }).expect(400);
      await patch({ status: null }).expect(400);
      const audit = await t.prisma.auditLog.findMany({ where: { action: 'driver.updated', targetId: d.id }, orderBy: { createdAt: 'asc' } });
      expect(audit.map((a) => (a.meta as any).fields)).toEqual([['supplierId'], ['licenseExpiresOn'], ['licenseExpiresOn', 'supplierId']]);
    });

    it('vehicle colour, and nothing that a vehicle cannot be without', async () => {
      const patch = (body: object) => t.http.patch(`${A}/vehicles/${c.car1.id}`).set(admin.auth).send(body);
      expect((await patch({ color: 'Pearl white' }).expect(200)).body.color).toBe('Pearl white');
      expect((await patch({ color: null }).expect(200)).body).toMatchObject({ color: null, name: 'Atlas EV' });
      expect((await t.prisma.vehicle.findUniqueOrThrow({ where: { id: c.car1.id } })).color).toBeNull();
      for (const field of ['name', 'plateNumber', 'supplierId', 'vehicleTypeId', 'baseCityId', 'engine', 'gear', 'seats', 'year', 'withDriver', 'selfDrive', 'discountBps', 'features', 'status']) {
        expect([field, (await patch({ [field]: null })).status]).toEqual([field, 400]);
      }
      // The self-drive rate could already be cleared, and still can when the vehicle is not self-drive.
      await patch({ selfDriveDailyPaisa: null }).expect(200);
      await t.http.patch(`${A}/vehicles/${c.selfDrive.id}`).set(admin.auth).send({ selfDriveDailyPaisa: null }).expect(400);
    });
  });

  describe('driver picker for bookings', () => {
    const makeDriver = (n: number, extra: Record<string, unknown> = {}) =>
      t.prisma.driver.create({ data: { fullName: `Driver ${n}`, phone: `+97798000010${n}`, licenseNumber: `LIC-${n}-${Date.now()}`, licenseExpiresOn: ktmAt(400), supplierId: c.supplier.id, ...extra } });

    it('returns only what the picker needs, active drivers first', async () => {
      const d2 = await makeDriver(2);
      const d1 = await makeDriver(1, { status: 'INACTIVE' });
      const d3 = await makeDriver(3, { licenseExpiresOn: null });
      const res = await t.http.get(`${A}/assignable-drivers`).set(admin.auth).expect(200);
      expect(res.body).toMatchObject({ total: 3, page: 1, pageSize: 20 });
      expect(res.body.items.map((d: any) => d.id)).toEqual([d2.id, d3.id, d1.id]);
      expect(res.body.items[0]).toEqual({ id: d2.id, name: 'Driver 2', phone: '+977980000102', status: 'ACTIVE', licenseExpiresOn: d2.licenseExpiresOn!.toISOString() });
      expect(res.body.items[1].licenseExpiresOn).toBeNull();
      expect(res.body.items[2].status).toBe('INACTIVE');
      // No licence number, supplier or timestamps.
      for (const item of res.body.items) expect(Object.keys(item).sort()).toEqual(['id', 'licenseExpiresOn', 'name', 'phone', 'status']);

      expect((await t.http.get(`${A}/assignable-drivers`).query({ search: 'driver 3' }).set(admin.auth).expect(200)).body.items.map((d: any) => d.id)).toEqual([d3.id]);
      expect((await t.http.get(`${A}/assignable-drivers`).query({ search: '0000101' }).set(admin.auth).expect(200)).body.total).toBe(1);
      // The licence number is not searchable here: it is not something this endpoint reveals.
      expect((await t.http.get(`${A}/assignable-drivers`).query({ search: 'LIC-' }).set(admin.auth).expect(200)).body.total).toBe(0);
      expect((await t.http.get(`${A}/assignable-drivers`).query({ pageSize: 2, page: 2 }).set(admin.auth).expect(200)).body.items).toHaveLength(1);
      await t.http.get(`${A}/assignable-drivers`).query({ pageSize: 500 }).set(admin.auth).expect(400);
      await t.http.get(`${A}/assignable-drivers`).query({ status: 'ACTIVE' }).set(admin.auth).expect(400);
    });

    it('is open to whoever may manage bookings, even without the drivers permission', async () => {
      const { ROLE_PERMISSIONS } = await import('../src/rbac/permissions');
      await makeDriver(1);
      for (const role of ['OPERATIONS_MANAGER', 'FINANCE_MANAGER', 'SUPPORT_AGENT'] as const) {
        const staff = await signInStaff(t, role);
        const allowed = ROLE_PERMISSIONS[role].includes('bookings.manage');
        expect([role, (await t.http.get(`${A}/assignable-drivers`).set(staff.auth)).status]).toEqual([role, allowed ? 200 : 403]);
      }
      await t.http.get(`${A}/assignable-drivers`).expect(401);
      await t.http.get(`${A}/assignable-drivers`).set((await signUpCustomer(t)).auth).expect(403);
    });

    it('a role with bookings.manage but not drivers.manage can pick and assign a driver', async () => {
      const { ROLE_PERMISSIONS } = await import('../src/rbac/permissions');
      const saved = [...ROLE_PERMISSIONS.SUPPORT_AGENT];
      // No built-in role has exactly this mix today; give it to support for the length of this test.
      ROLE_PERMISSIONS.SUPPORT_AGENT.push('bookings.manage');
      try {
        const agent = await signInStaff(t, 'SUPPORT_AGENT');
        const d = await makeDriver(1);
        const u = await signUpCustomer(t);
        const hold = await t.http.post('/api/v1/bookings/holds').set(u.auth).set('Idempotency-Key', key()).send({ service: 'ONE_WAY', vehicleId: c.car1.id, pickupLocationId: c.ktm.id, destinationLocationId: c.pkr.id, pickupAt: ktmAt(5).toISOString() }).expect(201);
        await t.http.post(`/api/v1/bookings/${hold.body.id}/confirm`).set(u.auth).send({ ...contact, paymentMethod: 'CASH' }).expect(200);

        await t.http.get(`${A}/drivers`).set(agent.auth).expect(403);
        const picker = await t.http.get(`${A}/assignable-drivers`).set(agent.auth).expect(200);
        expect(picker.body.items.map((x: any) => x.id)).toEqual([d.id]);
        const assigned = await t.http.post(`${A}/bookings/${hold.body.id}/driver`).set(agent.auth).send({ driverId: picker.body.items[0].id }).expect(200);
        expect(assigned.body.driver).toMatchObject({ id: d.id, name: 'Driver 1' });
      } finally {
        ROLE_PERMISSIONS.SUPPORT_AGENT.splice(0, ROLE_PERMISSIONS.SUPPORT_AGENT.length, ...saved);
      }
    });
  });
});
