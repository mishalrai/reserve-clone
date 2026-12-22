import { contact, key, ktmAt, seedCatalog, Catalog } from './fixtures';
import { createTestApp, resetDb, Signed, signInStaff, signUpCustomer, TestApp } from './helpers';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

describe('admin: fleet and operations', () => {
  let t: TestApp;
  let c: Catalog;
  let u: Signed;
  let admin: Signed;
  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDb(t);
    c = await seedCatalog(t);
    u = await signUpCustomer(t);
    admin = await signInStaff(t, 'ADMIN');
  });
  afterAll(() => t.close());

  const A = '/api/v1/admin';
  const trip = (extra: Record<string, unknown> = {}) => ({ service: 'ONE_WAY', vehicleId: c.car1.id, pickupLocationId: c.ktm.id, destinationLocationId: c.pkr.id, pickupAt: ktmAt(5).toISOString(), ...extra });
  async function cashBooking(who: Signed = u, extra: Record<string, unknown> = {}) {
    const h = await t.http.post('/api/v1/bookings/holds').set(who.auth).set('Idempotency-Key', key()).send(trip(extra)).expect(201);
    await t.http.post(`/api/v1/bookings/${h.body.id}/confirm`).set(who.auth).send({ ...contact, paymentMethod: 'CASH' }).expect(200);
    return h.body.id as string;
  }
  const driver = (n = 1) => t.prisma.driver.create({ data: { fullName: `Driver ${n}`, phone: `+97798000010${n}`, licenseNumber: `LIC-${n}-${Date.now()}`, licenseExpiresOn: ktmAt(400) } });
  const post = (who: Signed, path: string, body: object = {}) => t.http.post(`${A}${path}`).set(who.auth).send(body);

  describe('authorisation', () => {
    const routes: [string, string, string][] = [
      ['get', '/suppliers', 'vehicles.view'], ['post', '/suppliers', 'suppliers.manage'], ['patch', '/suppliers/x', 'suppliers.manage'], ['post', '/suppliers/x/logo', 'suppliers.manage'],
      ['get', '/drivers', 'drivers.manage'], ['post', '/drivers', 'drivers.manage'], ['patch', '/drivers/x', 'drivers.manage'],
      ['get', '/vehicles', 'vehicles.view'], ['get', '/vehicles/x', 'vehicles.view'], ['post', '/vehicles', 'vehicles.manage'], ['patch', '/vehicles/x', 'vehicles.manage'],
      ['post', '/vehicles/x/images', 'vehicles.manage'], ['delete', '/vehicles/x/images/y', 'vehicles.manage'], ['put', '/vehicles/x/fares/y', 'pricing.manage'], ['delete', '/vehicles/x/fares/y', 'pricing.manage'],
      ['get', '/vehicles/x/calendar', 'vehicles.view'], ['post', '/vehicles/x/blocks', 'vehicles.manage'], ['delete', '/vehicles/x/blocks/y', 'vehicles.manage'],
      ['get', '/bookings', 'bookings.view'], ['get', '/bookings/x', 'bookings.view'], ['post', '/bookings/x/approve', 'bookings.manage'], ['post', '/bookings/x/reject', 'bookings.manage'],
      ['post', '/bookings/x/cancel', 'bookings.manage'], ['post', '/bookings/x/driver', 'bookings.manage'], ['post', '/bookings/x/start', 'bookings.manage'], ['post', '/bookings/x/complete', 'bookings.manage'],
      ['post', '/bookings/x/no-show', 'bookings.manage'], ['post', '/bookings/x/cash', 'payments.record'],
      ['get', '/payments', 'payments.view'], ['post', '/payments/x/reconcile', 'payments.reconcile'],
      ['get', '/refunds', 'refunds.view'], ['post', '/refunds/x/decision', 'refunds.decide'], ['post', '/refunds/x/settle', 'refunds.decide'],
      ['get', '/documents', 'verification.review'], ['post', '/documents/x/review', 'verification.review'],
      ['get', '/vehicles/x/documents', 'vehicles.view'], ['post', '/vehicles/x/documents', 'vehicles.manage'],
      // These two also need vehicles.view, which every role that reviews documents holds.
      ['get', '/vehicle-documents', 'verification.review'], ['post', '/vehicle-documents/x/review', 'verification.review'],
      ['get', '/assignable-drivers', 'bookings.manage'],
    ];
    const call = (method: string, path: string, auth?: { Authorization: string }) => {
      const req = (t.http as any)[method](`${A}${path}`);
      return auth ? req.set(auth) : req;
    };

    it('every admin route refuses anonymous callers and customers', async () => {
      for (const [method, path] of routes) {
        expect([method, path, (await call(method, path)).status]).toEqual([method, path, 401]);
        expect([method, path, (await call(method, path, u.auth)).status]).toEqual([method, path, 403]);
      }
    });

    it('each staff role reaches only what its permissions allow', async () => {
      const { ROLE_PERMISSIONS } = await import('../src/rbac/permissions');
      for (const role of ['SUPPORT_AGENT', 'FINANCE_MANAGER', 'OPERATIONS_MANAGER'] as const) {
        const staff = await signInStaff(t, role);
        for (const [method, path, permission] of routes) {
          const status = (await call(method, path, staff.auth)).status;
          const allowed = (ROLE_PERMISSIONS[role] as string[]).includes(permission);
          // Allowed callers get past the guard (and then fail on the fake ids or empty bodies); others are stopped at 403.
          expect([role, method, path, status === 403]).toEqual([role, method, path, !allowed]);
        }
      }
    });

    it('the table above lists every route these controllers declare, and each declares a permission', async () => {
      const { declaredRoutes } = await import('./manage-helpers');
      const { FleetController } = await import('../src/admin/fleet.controller');
      const { OperationsController } = await import('../src/admin/operations.controller');
      const declared = declaredRoutes([FleetController, OperationsController]);
      const listed = routes.map(([method, path]) => `${method.toUpperCase()} /admin${path.replace(/\/y(?=\/|$)/g, '/x')}`).sort();
      expect(declared.map((r) => `${r.method} ${r.path}`).sort()).toEqual(listed);
      for (const r of declared) {
        expect([r.path, r.rule?.kind]).toEqual([r.path, 'permissions']);
        const expected = routes.find(([method, path]) => method.toUpperCase() === r.method && `/admin${path.replace(/\/y(?=\/|$)/g, '/x')}` === r.path)![2];
        expect([r.path, r.rule?.kind === 'permissions' && (r.rule.permissions as string[]).includes(expected)]).toEqual([r.path, true]);
      }
    });

    it('a staff session without its second factor is refused everywhere', async () => {
      const login = await t.http.post('/api/v1/auth/login').send({ email: admin.email, password: 'violet-anchor-93-river' }).expect(200);
      const res = await t.http.get(`${A}/bookings`).set('Authorization', `Bearer ${login.body.accessToken}`).expect(403);
      expect(res.body.code).toBe('MFA_REQUIRED');
    });
  });

  describe('fleet', () => {
    const vehicleBody = () => ({ supplierId: c.supplier.id, vehicleTypeId: c.suv.id, name: 'Ridge EV', plateNumber: 'BA 3 PA 3001', engine: 'ELECTRIC', gear: 'AUTOMATIC', seats: 4, year: 2026, baseCityId: c.ktm.id });

    it('a new vehicle is unlisted until staff activate it', async () => {
      const created = await post(admin, '/vehicles', vehicleBody()).expect(201);
      expect(created.body.status).toBe('INACTIVE');
      const search = () => t.http.get('/api/v1/search/vehicles').query({ service: 'ONE_WAY', pickupLocationId: c.ktm.id, destinationLocationId: c.pkr.id, pickupAt: ktmAt(5).toISOString() });
      expect((await search()).body.items.map((i: any) => i.vehicle.name)).not.toContain('Ridge EV');
      await t.http.patch(`${A}/vehicles/${created.body.id}`).set(admin.auth).send({ status: 'ACTIVE' }).expect(200);
      expect((await search()).body.items.map((i: any) => i.vehicle.name)).toContain('Ridge EV');
      await t.http.patch(`${A}/vehicles/${created.body.id}`).set(admin.auth).send({ status: 'INACTIVE' }).expect(200);
      expect((await search()).body.items.map((i: any) => i.vehicle.name)).not.toContain('Ridge EV');
      expect(await t.prisma.auditLog.count({ where: { targetId: created.body.id } })).toBe(3);
    });

    it.each([
      [{ seats: 0 }], [{ year: 1800 }], [{ plateNumber: '<script>' }], [{ engine: 'STEAM' }], [{ baseCityId: 'nope' }], [{ supplierId: 'nope' }],
      [{ selfDrive: true }], [{ withDriver: false }], [{ discountBps: 9500 }], [{ status: 'ACTIVE' }], [{ id: 'chosen-id' }],
    ])('rejects invalid vehicle input %j', async (bad) => {
      await post(admin, '/vehicles', { ...vehicleBody(), ...bad }).expect(400);
    });

    it('refuses a duplicate plate and a base location that is not a city', async () => {
      await post(admin, '/vehicles', { ...vehicleBody(), plateNumber: c.car1.plateNumber }).expect(409);
      await post(admin, '/vehicles', { ...vehicleBody(), baseCityId: c.airport.id }).expect(400);
    });

    it('photos must be real images, are public, and are capped', async () => {
      await t.http.post(`${A}/vehicles/${c.car1.id}/images`).set(admin.auth).attach('file', Buffer.from('<svg onload=alert(1)>'), 'x.png').expect(400);
      await t.http.post(`${A}/vehicles/${c.car1.id}/images`).set(admin.auth).attach('file', Buffer.from('%PDF-1.4\n%%EOF'), 'x.pdf').expect(400);
      const img = await t.http.post(`${A}/vehicles/${c.car1.id}/images`).set(admin.auth).attach('file', PNG, 'car.png').expect(201);
      await t.http.get(img.body.url).expect(200);
      const search = await t.http.get('/api/v1/search/vehicles').query(trip({ vehicleId: undefined })).expect(200);
      expect(search.body.items.find((i: any) => i.vehicle.id === c.car1.id).vehicle.images).toEqual([img.body.url]);
      await t.http.delete(`${A}/vehicles/${c.car1.id}/images/${img.body.id}`).set(admin.auth).expect(204);
      await t.http.get(img.body.url).expect(404);
      await t.http.delete(`${A}/vehicles/${c.car2.id}/images/${img.body.id}`).set(admin.auth).expect(404);
    });

    it('a per-vehicle fare overrides the route fare in search', async () => {
      await t.http.put(`${A}/vehicles/${c.car2.id}/fares/${c.route.id}`).set(admin.auth).send({ oneWayPaisa: 1_000_000, roundTripPaisa: 1_800_000, extraDayPaisa: 300_000 }).expect(200);
      const res = await t.http.get('/api/v1/search/vehicles').query(trip({ vehicleId: undefined })).expect(200);
      expect(res.body.items.find((i: any) => i.vehicle.id === c.car2.id).price.totalPaisa).toBe(1_000_000);
      await t.http.put(`${A}/vehicles/${c.car2.id}/fares/${c.route.id}`).set(admin.auth).send({ oneWayPaisa: -5, roundTripPaisa: 1, extraDayPaisa: 0 }).expect(400);
      await t.http.delete(`${A}/vehicles/${c.car2.id}/fares/${c.route.id}`).set(admin.auth).expect(200);
    });

    it('a block takes the vehicle off sale, and cannot be placed over a booking', async () => {
      const block = await post(admin, `/vehicles/${c.car2.id}/blocks`, { startsAt: ktmAt(5, 6).toISOString(), endsAt: ktmAt(6, 6).toISOString(), reason: 'Servicing' }).expect(201);
      const res = await t.http.get('/api/v1/search/vehicles').query(trip({ vehicleId: undefined })).expect(200);
      expect(res.body.items.map((i: any) => i.vehicle.id)).not.toContain(c.car2.id);
      await t.http.post('/api/v1/bookings/holds').set(u.auth).set('Idempotency-Key', key()).send(trip({ vehicleId: c.car2.id })).expect(409);

      await cashBooking();
      const clash = await post(admin, `/vehicles/${c.car1.id}/blocks`, { startsAt: ktmAt(5, 6).toISOString(), endsAt: ktmAt(5, 20).toISOString(), reason: 'Servicing' }).expect(409);
      expect(clash.body.code).toBe('UNAVAILABLE');
      const cal = await t.http.get(`${A}/vehicles/${c.car1.id}/calendar`).query({ from: ktmAt(4).toISOString(), to: ktmAt(7).toISOString() }).set(admin.auth).expect(200);
      expect(cal.body).toEqual([expect.objectContaining({ kind: 'BOOKING', booking: expect.objectContaining({ status: 'PENDING_CONFIRMATION' }) })]);

      await post(admin, `/vehicles/${c.car2.id}/blocks`, { startsAt: ktmAt(6).toISOString(), endsAt: ktmAt(5).toISOString(), reason: 'Backwards' }).expect(400);
      await t.http.delete(`${A}/vehicles/${c.car1.id}/blocks/${block.body.id}`).set(admin.auth).expect(404);
      await t.http.delete(`${A}/vehicles/${c.car2.id}/blocks/${block.body.id}`).set(admin.auth).expect(204);
      await t.http.post('/api/v1/bookings/holds').set(u.auth).set('Idempotency-Key', key()).send(trip({ vehicleId: c.car2.id, pickupAt: ktmAt(5, 12).toISOString() })).expect(201);
    });

    it('suppliers and drivers can be managed; deactivating a supplier hides its vehicles', async () => {
      const s = await post(admin, '/suppliers', { name: 'Valley Rides' }).expect(201);
      await t.http.post(`${A}/suppliers/${s.body.id}/logo`).set(admin.auth).attach('file', PNG, 'logo.png').expect(201);
      await post(admin, '/suppliers', { name: 'X' }).expect(400);
      await t.http.patch(`${A}/suppliers/${c.supplier.id}`).set(admin.auth).send({ isActive: false }).expect(200);
      expect((await t.http.get('/api/v1/search/vehicles').query(trip({ vehicleId: undefined })).expect(200)).body.items).toHaveLength(0);

      const d = await post(admin, '/drivers', { fullName: 'Ram Thapa', phone: '+9779800000555', licenseNumber: '01-06-555555' }).expect(201);
      await post(admin, '/drivers', { fullName: 'Ram Thapa', phone: '+9779800000556', licenseNumber: '01-06-555555' }).expect(409);
      await post(admin, '/drivers', { fullName: 'Ram Thapa', phone: 'call me', licenseNumber: '01-06-555556' }).expect(400);
      await t.http.patch(`${A}/drivers/${d.body.id}`).set(admin.auth).send({ status: 'INACTIVE' }).expect(200);
      expect((await t.http.get(`${A}/drivers`).query({ search: 'ram' }).set(admin.auth).expect(200)).body.total).toBe(1);
    });
  });

  describe('bad values', () => {
    it('null for a field that cannot be empty is a 400, never a server error', async () => {
      const attempts: [string, object][] = [
        [`/locations/${c.ktm.id}`, { name: null }],
        [`/vehicle-types/${c.suv.id}`, { name: null }],
        [`/vehicles/${c.car1.id}`, { name: null }],
        [`/vehicles/${c.car1.id}`, { seats: null }],
      ];
      for (const [path, body] of attempts) {
        const res = await t.http.patch(`${A}${path}`).set(admin.auth).send(body);
        expect([path, JSON.stringify(body), res.status]).toEqual([path, JSON.stringify(body), 400]);
      }
      expect((await t.prisma.location.findUniqueOrThrow({ where: { id: c.ktm.id } })).name).toBe('Kathmandu');
    });
  });

  describe('booking operations', () => {
    it('runs a cash booking from request to completion', async () => {
      const id = await cashBooking();
      const list = await t.http.get(`${A}/bookings`).query({ status: 'PENDING_CONFIRMATION' }).set(admin.auth).expect(200);
      expect(list.body.items.map((b: any) => b.id)).toEqual([id]);
      const detail = await t.http.get(`${A}/bookings/${id}`).set(admin.auth).expect(200);
      expect(detail.body).toMatchObject({ plateNumber: c.car1.plateNumber, customer: { email: u.email } });

      expect((await post(admin, `/bookings/${id}/start`).expect(409)).body.code).toBe('INVALID_TRANSITION');
      await post(admin, `/bookings/${id}/approve`).expect(200);
      await post(admin, `/bookings/${id}/approve`).expect(409);
      expect((await post(admin, `/bookings/${id}/start`).expect(409)).body.code).toBe('DRIVER_REQUIRED');
      const d = await driver();
      await post(admin, `/bookings/${id}/driver`, { driverId: d.id }).expect(200);
      // The customer now sees who is coming.
      expect((await t.http.get(`/api/v1/bookings/${id}`).set(u.auth).expect(200)).body.driver).toEqual({ name: 'Driver 1', phone: d.phone });
      expect((await post(admin, `/bookings/${id}/start`).expect(409)).body.code).toBe('TOO_EARLY');
      await t.prisma.booking.update({ where: { id }, data: { pickupAt: new Date(Date.now() + 3_600_000) } });
      await post(admin, `/bookings/${id}/start`).expect(200);
      await post(admin, `/bookings/${id}/cancel`, { reason: 'Too late now' }).expect(409);
      await t.http.post(`/api/v1/bookings/${id}/cancel`).set(u.auth).send({ reason: 'Too late now' }).expect(409);

      await t.http.post(`${A}/bookings/${id}/cash`).set(admin.auth).set('Idempotency-Key', 'cash-key-0001').send({ amountPaisa: 900_000 }).expect(200);
      const done = await post(admin, `/bookings/${id}/complete`).expect(200);
      expect(done.body).toMatchObject({ status: 'COMPLETED', payment: { paidPaisa: 900_000, balancePaisa: 0 } });
      expect((await t.prisma.vehicleAllocation.findUniqueOrThrow({ where: { bookingId: id } })).active).toBe(false);
      const actions = (await t.prisma.auditLog.findMany({ where: { targetId: id } })).map((a) => a.action).sort();
      expect(actions).toEqual(['booking.approved', 'booking.completed', 'booking.driver_assigned', 'booking.started']);
    });

    it('cash is recorded once per key and never beyond what is owed', async () => {
      const id = await cashBooking();
      const cash = (amountPaisa: number, k: string) => t.http.post(`${A}/bookings/${id}/cash`).set(admin.auth).set('Idempotency-Key', k).send({ amountPaisa });
      await cash(400_000, 'cash-key-0001').expect(200);
      await Promise.all([cash(400_000, 'cash-key-0001'), cash(400_000, 'cash-key-0001')]);
      expect((await t.prisma.booking.findUniqueOrThrow({ where: { id } })).paidPaisa).toBe(400_000);
      await cash(600_000, 'cash-key-0002').expect(400);
      await cash(0, 'cash-key-0003').expect(400);
      await t.http.post(`${A}/bookings/${id}/cash`).set(admin.auth).send({ amountPaisa: 1 }).expect(400);
      await cash(500_000, 'cash-key-0004').expect(200);
      expect(await t.prisma.payment.count({ where: { bookingId: id, method: 'CASH', status: 'SUCCEEDED' } })).toBe(2);
    });

    it('a driver cannot be on two trips at once, and must be active with a valid licence', async () => {
      const other = await signUpCustomer(t);
      const a = await cashBooking();
      const b = await cashBooking(other, { vehicleId: c.car2.id });
      const d = await driver();
      await post(admin, `/bookings/${a}/driver`, { driverId: d.id }).expect(200);
      expect((await post(admin, `/bookings/${b}/driver`, { driverId: d.id }).expect(409)).body.code).toBe('DRIVER_BUSY');
      const expiring = await t.prisma.driver.create({ data: { fullName: 'Soon Expired', phone: '+9779800000999', licenseNumber: 'EXP-1', licenseExpiresOn: ktmAt(2) } });
      expect((await post(admin, `/bookings/${b}/driver`, { driverId: expiring.id }).expect(409)).body.code).toBe('LICENCE_EXPIRED');
      const inactive = await t.prisma.driver.create({ data: { fullName: 'Left', phone: '+9779800000998', licenseNumber: 'OFF-1', status: 'INACTIVE' } });
      await post(admin, `/bookings/${b}/driver`, { driverId: inactive.id }).expect(404);
      const d2 = await driver(2);
      await post(admin, `/bookings/${b}/driver`, { driverId: d2.id }).expect(200);
    });

    it('rejecting frees the vehicle and tells the customer', async () => {
      const id = await cashBooking();
      await post(admin, `/bookings/${id}/reject`, {}).expect(400);
      const res = await post(admin, `/bookings/${id}/reject`, { reason: 'Vehicle is under repair' }).expect(200);
      expect(res.body).toMatchObject({ status: 'REJECTED', cancelReason: 'Vehicle is under repair' });
      await t.http.post('/api/v1/bookings/holds').set(u.auth).set('Idempotency-Key', key()).send(trip()).expect(201);
      const note = await t.prisma.notification.findFirstOrThrow({ where: { userId: u.id }, orderBy: { createdAt: 'desc' } });
      expect(note.title).toMatch(/could not be confirmed/);
    });

    it('no-show only after the pickup time, with no refund', async () => {
      const id = await cashBooking();
      await post(admin, `/bookings/${id}/approve`).expect(200);
      expect((await post(admin, `/bookings/${id}/no-show`).expect(409)).body.code).toBe('TOO_EARLY');
      await t.prisma.booking.update({ where: { id }, data: { pickupAt: new Date(Date.now() - 3_600_000), paidPaisa: 100_000 } });
      expect((await post(admin, `/bookings/${id}/no-show`).expect(200)).body.status).toBe('NO_SHOW');
      expect(await t.prisma.refund.count({ where: { bookingId: id } })).toBe(0);
    });

    it('bookings nobody confirmed are released after the deadline (SF-15)', async () => {
      const id = await cashBooking();
      await t.jobs.runRecurring();
      expect((await t.prisma.booking.findUniqueOrThrow({ where: { id } })).status).toBe('PENDING_CONFIRMATION');
      // Touching the booking (here: assigning a driver) does not restart the deadline.
      const d = await driver(9);
      await post(admin, `/bookings/${id}/driver`, { driverId: d.id }).expect(200);
      await t.prisma.$executeRaw`UPDATE "Booking" SET "createdAt" = timezone('UTC', now()) - interval '13 hours' WHERE "id" = ${id}`;
      await t.jobs.runRecurring();
      const b = await t.prisma.booking.findUniqueOrThrow({ where: { id }, include: { allocation: true } });
      expect(b).toMatchObject({ status: 'REJECTED', cancelReason: 'Not confirmed in time' });
      expect(b.allocation!.active).toBe(false);
      expect(await t.prisma.auditLog.count({ where: { action: 'booking.auto_rejected', targetId: id } })).toBe(1);
    });

    it('search by reference, name, phone or email finds bookings', async () => {
      const id = await cashBooking();
      const ref = (await t.prisma.booking.findUniqueOrThrow({ where: { id } })).reference;
      for (const search of [ref.toLowerCase(), 'sita', '9800000000', u.email.slice(0, 8)]) {
        expect((await t.http.get(`${A}/bookings`).query({ search }).set(admin.auth).expect(200)).body.items.map((b: any) => b.id)).toEqual([id]);
      }
      expect((await t.http.get(`${A}/bookings`).query({ search: "'; DROP TABLE \"Booking\"; --" }).set(admin.auth).expect(200)).body.total).toBe(0);
      expect(await t.prisma.booking.count()).toBe(1);
    });
  });

  describe('refunds and reconciliation', () => {
    async function paidThenCancelledByStaff() {
      const id = await cashBooking();
      await post(admin, `/bookings/${id}/approve`).expect(200);
      await t.http.post(`${A}/bookings/${id}/cash`).set(admin.auth).set('Idempotency-Key', key()).send({ amountPaisa: 900_000 }).expect(200);
      return id;
    }

    it('a staff cancellation refunds in full by default, or less, never more', async () => {
      const id = await paidThenCancelledByStaff();
      await post(admin, `/bookings/${id}/cancel`, { reason: 'Road closed', refundPaisa: 900_001 }).expect(400);
      const res = await post(admin, `/bookings/${id}/cancel`, { reason: 'Road closed' }).expect(200);
      expect(res.body.refunds).toEqual([expect.objectContaining({ amountPaisa: 900_000, status: 'REQUESTED' })]);
    });

    it('refunds are approved then settled, by staff with the finance permission, exactly once', async () => {
      const id = await paidThenCancelledByStaff();
      await post(admin, `/bookings/${id}/cancel`, { reason: 'Road closed' }).expect(200);
      const refund = await t.prisma.refund.findFirstOrThrow({ where: { bookingId: id } });
      const ops = await signInStaff(t, 'OPERATIONS_MANAGER');
      const finance = await signInStaff(t, 'FINANCE_MANAGER');
      await post(ops, `/refunds/${refund.id}/decision`, { approve: true }).expect(403);
      expect((await post(finance, `/refunds/${refund.id}/settle`, { reference: 'BANK-123' }).expect(409)).body.code).toBe('INVALID_STATE');
      await post(finance, `/refunds/${refund.id}/decision`, { approve: true }).expect(200);
      await post(finance, `/refunds/${refund.id}/decision`, { approve: false, note: 'Changed my mind' }).expect(409);
      await post(finance, `/refunds/${refund.id}/settle`, { reference: '<img src=x>' }).expect(400);
      const results = await Promise.all([post(finance, `/refunds/${refund.id}/settle`, { reference: 'BANK-123' }), post(finance, `/refunds/${refund.id}/settle`, { reference: 'BANK-123' })]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect((await t.prisma.booking.findUniqueOrThrow({ where: { id } })).refundedPaisa).toBe(900_000);
      expect(await t.prisma.auditLog.count({ where: { action: 'refund.settled' } })).toBe(1);
    });

    it('a refund can be declined with a reason, but not one for money that was never owed', async () => {
      const id = await paidThenCancelledByStaff();
      await post(admin, `/bookings/${id}/cancel`, { reason: 'Road closed' }).expect(200);
      const refund = await t.prisma.refund.findFirstOrThrow({ where: { bookingId: id } });
      const finance = await signInStaff(t, 'FINANCE_MANAGER');
      await post(finance, `/refunds/${refund.id}/decision`, { approve: false }).expect(400);
      await post(finance, `/refunds/${refund.id}/decision`, { approve: false, note: 'Paid in cash, returned by hand' }).expect(200);
      // The customer is told, even though it was staff who raised the request.
      const told = await t.prisma.notification.findFirstOrThrow({ where: { userId: u.id, type: 'refund' } });
      expect(told.title).toBe('Refund request declined');
      const surplus = await t.prisma.refund.create({ data: { bookingId: id, amountPaisa: 5_000, reason: 'Duplicate', surplus: true, requestedById: u.id } });
      expect((await post(admin, `/refunds/${surplus.id}/decision`, { approve: false, note: 'No thanks' }).expect(409)).body.code).toBe('SURPLUS_REFUND');
      await post(admin, `/refunds/${surplus.id}/decision`, { approve: true }).expect(200);
      await post(admin, `/refunds/${surplus.id}/settle`, { reference: 'BANK-777' }).expect(200);
      // Surplus never entered the paid figure, so settling it does not touch the refunded figure.
      expect((await t.prisma.booking.findUniqueOrThrow({ where: { id } })).refundedPaisa).toBe(0);
    });

    it('nobody approves or settles their own refund, or handles money on their own booking', async () => {
      const id = await paidThenCancelledByStaff();
      await post(admin, `/bookings/${id}/cancel`, { reason: 'Road closed' }).expect(200);
      const refund = await t.prisma.refund.findFirstOrThrow({ where: { bookingId: id } });
      // The admin who cancelled (and so requested the refund) cannot wave it through.
      expect((await post(admin, `/refunds/${refund.id}/decision`, { approve: true }).expect(403)).body.code).toBe('SEPARATION_OF_DUTIES');
      const finance = await signInStaff(t, 'FINANCE_MANAGER');
      await post(finance, `/refunds/${refund.id}/decision`, { approve: true }).expect(200);
      expect((await post(admin, `/refunds/${refund.id}/settle`, { reference: 'BANK-1' }).expect(403)).body.code).toBe('SEPARATION_OF_DUTIES');
      await post(finance, `/refunds/${refund.id}/settle`, { reference: 'BANK-1' }).expect(200);

      // A staff member who books for themselves gets no say over that booking's money.
      const own = await cashBooking(finance, { vehicleId: c.car2.id, pickupAt: ktmAt(9).toISOString() });
      expect((await t.http.post(`${A}/bookings/${own}/cash`).set(finance.auth).set('Idempotency-Key', key()).send({ amountPaisa: 1000 }).expect(403)).body.code).toBe('SEPARATION_OF_DUTIES');
      const ownRefund = await t.prisma.refund.create({ data: { bookingId: own, amountPaisa: 1000, reason: 'Test', requestedById: admin.id } });
      await post(finance, `/refunds/${ownRefund.id}/decision`, { approve: true }).expect(403);
      // Nor may they reconcile a payment made on it, even one a colleague recorded.
      await t.http.post(`${A}/bookings/${own}/cash`).set(admin.auth).set('Idempotency-Key', key()).send({ amountPaisa: 1000 }).expect(200);
      const ownPayment = await t.prisma.payment.findFirstOrThrow({ where: { bookingId: own } });
      expect((await post(finance, `/payments/${ownPayment.id}/reconcile`).expect(403)).body.code).toBe('SEPARATION_OF_DUTIES');
      expect((await t.prisma.refund.findUniqueOrThrow({ where: { id: ownRefund.id } })).status).toBe('REQUESTED');
    });

    it('payments are listed without secrets and reconciled once', async () => {
      const id = await paidThenCancelledByStaff();
      const list = await t.http.get(`${A}/payments`).query({ method: 'CASH', reconciled: false }).set(admin.auth).expect(200);
      expect(list.body.items).toHaveLength(1);
      expect(JSON.stringify(list.body)).not.toMatch(/idempotencyKey|"raw"/);
      const support = await signInStaff(t, 'SUPPORT_AGENT');
      await post(support, `/payments/${list.body.items[0].id}/reconcile`).expect(403);
      // The admin recorded this cash, so someone else has to check it.
      expect((await post(admin, `/payments/${list.body.items[0].id}/reconcile`).expect(403)).body.code).toBe('SEPARATION_OF_DUTIES');
      const finance = await signInStaff(t, 'FINANCE_MANAGER');
      await post(finance, `/payments/${list.body.items[0].id}/reconcile`).expect(200);
      await post(finance, `/payments/${list.body.items[0].id}/reconcile`).expect(409);
      expect((await t.http.get(`${A}/payments`).query({ reconciled: true }).set(admin.auth).expect(200)).body.total).toBe(1);
      void id;
    });
  });

  describe('customer verification', () => {
    it('an approved licence unlocks self-drive; a rejection needs a reason', async () => {
      const up = await t.http.post('/api/v1/users/me/documents').set(u.auth).field('type', 'DRIVING_LICENSE').field('expiresOn', '2031-01-01').attach('file', PNG, 'licence.png').expect(201);
      const queue = await t.http.get(`${A}/documents`).set(admin.auth).expect(200);
      expect(queue.body.items).toEqual([expect.objectContaining({ id: up.body.id, user: expect.objectContaining({ email: u.email }) })]);
      await t.http.get(queue.body.items[0].file).set(admin.auth).expect(200);

      await post(admin, `/documents/${up.body.id}/review`, { approve: false }).expect(400);
      // The customer's own claimed date (2031) is not enough; the reviewer enters what the document says.
      await post(admin, `/documents/${up.body.id}/review`, { approve: true }).expect(400);
      expect((await post(admin, `/documents/${up.body.id}/review`, { approve: true, expiresOn: '2029-03-31' }).expect(200)).body.expiresOn).toBe('2029-03-31T00:00:00.000Z');
      await post(admin, `/documents/${up.body.id}/review`, { approve: false, note: 'Second thoughts' }).expect(409);

      const h = await t.http.post('/api/v1/bookings/holds').set(u.auth).set('Idempotency-Key', key())
        .send({ service: 'SELF_DRIVE', vehicleId: c.selfDrive.id, pickupLocationId: c.ktm.id, pickupAt: ktmAt(3).toISOString(), returnAt: ktmAt(5).toISOString() }).expect(201);
      await t.http.post(`/api/v1/bookings/${h.body.id}/confirm`).set(u.auth).send({ ...contact, paymentMethod: 'CASH' }).expect(200);
      const note = await t.prisma.notification.findFirstOrThrow({ where: { userId: u.id, type: 'verification' } });
      expect(note.title).toBe('Your document was approved');
    });
    it('a licence is never approved without a future expiry date, and staff cannot review their own', async () => {
      const up = await t.http.post('/api/v1/users/me/documents').set(u.auth).field('type', 'DRIVING_LICENSE').attach('file', PNG, 'licence.png').expect(201);
      await post(admin, `/documents/${up.body.id}/review`, { approve: true }).expect(400);
      await post(admin, `/documents/${up.body.id}/review`, { approve: true, expiresOn: '2020-01-01' }).expect(400);
      const ok = await post(admin, `/documents/${up.body.id}/review`, { approve: true, expiresOn: '2031-06-30' }).expect(200);
      expect(ok.body.expiresOn).toBe('2031-06-30T00:00:00.000Z');
      // Other document types have no such requirement.
      const pass = await t.http.post('/api/v1/users/me/documents').set(u.auth).field('type', 'PASSPORT').attach('file', PNG, 'p.png').expect(201);
      await post(admin, `/documents/${pass.body.id}/review`, { approve: true }).expect(200);

      const mine = await t.http.post('/api/v1/users/me/documents').set(admin.auth).field('type', 'DRIVING_LICENSE').field('expiresOn', '2031-01-01').attach('file', PNG, 'me.png').expect(201);
      expect((await post(admin, `/documents/${mine.body.id}/review`, { approve: true }).expect(403)).body.code).toBe('SEPARATION_OF_DUTIES');
      const ops = await signInStaff(t, 'OPERATIONS_MANAGER');
      await post(ops, `/documents/${mine.body.id}/review`, { approve: true, expiresOn: '2031-01-01' }).expect(200);
    });

    it('an approved licence with no recorded expiry does not unlock self-drive', async () => {
      await t.prisma.userDocument.create({ data: { userId: u.id, type: 'DRIVING_LICENSE', fileId: 'legacy', status: 'APPROVED' } });
      const h = await t.http.post('/api/v1/bookings/holds').set(u.auth).set('Idempotency-Key', key())
        .send({ service: 'SELF_DRIVE', vehicleId: c.selfDrive.id, pickupLocationId: c.ktm.id, pickupAt: ktmAt(3).toISOString(), returnAt: ktmAt(5).toISOString() }).expect(201);
      expect((await t.http.post(`/api/v1/bookings/${h.body.id}/confirm`).set(u.auth).send({ ...contact, paymentMethod: 'CASH' }).expect(409)).body.code).toBe('LICENCE_REQUIRED');
    });
  });
});
