import { contact, key, ktmAt, seedCatalog, Catalog } from './fixtures';
import { createTestApp, resetDb, Signed, signUpCustomer, TestApp } from './helpers';

describe('search and bookings', () => {
  let t: TestApp;
  let c: Catalog;
  let u: Signed;
  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDb(t);
    c = await seedCatalog(t);
    u = await signUpCustomer(t);
  });
  afterAll(() => t.close());

  const oneWay = (extra: Record<string, unknown> = {}) => ({
    service: 'ONE_WAY',
    pickupLocationId: c.ktm.id,
    destinationLocationId: c.pkr.id,
    pickupAt: ktmAt(3).toISOString(),
    ...extra,
  });
  const search = (q: Record<string, unknown>) => t.http.get('/api/v1/search/vehicles').query(q);
  const hold = (who: Signed, body: Record<string, unknown>, k = key()) =>
    t.http.post('/api/v1/bookings/holds').set(who.auth).set('Idempotency-Key', k).send(body);

  describe('search', () => {
    it('lists bookable vehicles with a server-side price, cheapest first', async () => {
      const res = await search(oneWay({ vehicleTypeId: c.suv.id })).expect(200);
      expect(res.body.total).toBe(2);
      expect(res.body.items.map((i: any) => i.vehicle.name)).toEqual(['Atlas EV', 'Compact SUV']);
      expect(res.body.items[0].price).toMatchObject({ transportPaisa: 1_200_000, discountPaisa: 300_000, pickupDropPaisa: 0, totalPaisa: 900_000 });
      expect(res.body.items[1].price.totalPaisa).toBe(1_200_000);
      expect(res.body.summary.etaAt).toBe(new Date(ktmAt(3).getTime() + 320 * 60_000).toISOString());
      expect(res.body.terms.badges).toEqual(['Fuel', 'Driver']);
      // Nothing private leaks into public results.
      expect(JSON.stringify(res.body)).not.toMatch(/plateNumber|BA 1 PA/);
    });

    it('never offers vehicles that are not approved, or self-drive-only cars for driven trips', async () => {
      const res = await search(oneWay()).expect(200);
      const names = res.body.items.map((i: any) => i.vehicle.name);
      expect(names).not.toContain('Unlisted');
      expect(names).not.toContain('City Hatch');
    });

    it('filters by engine and sorts by year', async () => {
      const petrol = await search(oneWay({ engine: 'PETROL' })).expect(200);
      expect(petrol.body.items.map((i: any) => i.vehicle.name)).toEqual(['Compact SUV']);
      const oldest = await search(oneWay({ sort: 'year_asc' })).expect(200);
      expect(oldest.body.items[0].vehicle.name).toBe('Compact SUV');
    });

    it('adds the airport pickup charge and resolves airports and hotels to their city route', async () => {
      const res = await search(oneWay({ pickupLocationId: c.airport.id, destinationLocationId: c.hotel.id })).expect(200);
      expect(res.body.items[0].price).toMatchObject({ pickupDropPaisa: 50_000, totalPaisa: 950_000 });
    });

    it('prices self-drive per day and hides driver badges', async () => {
      const res = await search({ service: 'SELF_DRIVE', pickupLocationId: c.ktm.id, pickupAt: ktmAt(3).toISOString(), returnAt: ktmAt(5).toISOString() }).expect(200);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0].price.totalPaisa).toBe(2_700_000);
      expect(res.body.terms.badges).toEqual(['Self Drive']);
    });

    it('prices hourly hire and tour packages from their fixed prices', async () => {
      const hourly = await search({ service: 'HOURLY', pickupLocationId: c.ktm.id, hourlyPlanId: c.plan.id, pickupAt: ktmAt(3).toISOString() }).expect(200);
      expect(hourly.body.items[1].price.totalPaisa).toBe(500_000);
      const pkg = await search({ service: 'TOUR_PACKAGE', pickupLocationId: c.ktm.id, tourPackageId: c.pkg.id, pickupAt: ktmAt(3).toISOString() }).expect(200);
      expect(pkg.body.items[1].price.totalPaisa).toBe(1_650_000);
    });

    it.each([
      ['past pickup', { pickupAt: ktmAt(-1).toISOString() }, 'TOO_SOON'],
      ['off-slot time', { pickupAt: new Date(ktmAt(3).getTime() + 7 * 60_000).toISOString() }, 'INVALID_REQUEST'],
      ['too far ahead', { pickupAt: ktmAt(500).toISOString() }, 'TOO_FAR'],
      ['a malformed date', { pickupAt: 'tomorrow-ish' }, undefined],
      ['an unknown service', { service: 'TELEPORT' }, undefined],
    ])('rejects %s', async (_name, extra, code) => {
      const res = await search(oneWay(extra)).expect(400);
      if (code) expect(res.body.code).toBe(code);
    });

    it('rejects pickup and destination in the same city, and unknown locations', async () => {
      await search(oneWay({ destinationLocationId: c.airport.id })).expect(400);
      await search(oneWay({ destinationLocationId: 'missing' })).expect(404);
      await search(oneWay({ pickupLocationId: 'missing' })).expect(404);
    });

    it('rejects a return before pickup and a route that is not served', async () => {
      await search({ service: 'ROUND_TRIP', pickupLocationId: c.ktm.id, destinationLocationId: c.pkr.id, pickupAt: ktmAt(3).toISOString(), returnAt: ktmAt(2).toISOString() }).expect(400);
      const far = await t.prisma.location.create({ data: { name: 'Jumla', district: 'Jumla', type: 'CITY' } });
      const res = await search(oneWay({ destinationLocationId: far.id })).expect(400);
      expect(res.body.code).toBe('ROUTE_NOT_SERVED');
    });

    it('location search matches by name, excludes the chosen pickup and is case-insensitive', async () => {
      const res = await t.http.get('/api/v1/locations').query({ search: 'pok' }).expect(200);
      expect(res.body.items.map((l: any) => l.name)).toEqual(['Pokhara']);
      const ex = await t.http.get('/api/v1/locations').query({ exclude: c.ktm.id }).expect(200);
      expect(ex.body.items.map((l: any) => l.id)).not.toContain(c.ktm.id);
    });
  });

  describe('holds', () => {
    it('requires sign-in and an idempotency key', async () => {
      await t.http.post('/api/v1/bookings/holds').send(oneWay({ vehicleId: c.car1.id })).expect(401);
      await t.http.post('/api/v1/bookings/holds').set(u.auth).send(oneWay({ vehicleId: c.car1.id })).expect(400);
    });

    it('holds the vehicle, fixes the price and removes it from search', async () => {
      const res = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      expect(res.body).toMatchObject({ status: 'HELD', price: { totalPaisa: 900_000 } });
      expect(res.body.reference).toMatch(/^SW-[A-Z2-9]{10}$/);
      const left = new Date(res.body.holdExpiresAt).getTime() - Date.now();
      expect(left).toBeGreaterThan(5 * 60_000);
      expect(left).toBeLessThanOrEqual(6 * 60_000);
      const after = await search(oneWay()).expect(200);
      expect(after.body.items.map((i: any) => i.vehicle.name)).toEqual(['Compact SUV']);
    });

    it('ignores any price the client sends', async () => {
      await hold(u, oneWay({ vehicleId: c.car1.id, totalPaisa: 1, price: { totalPaisa: 1 } })).expect(400);
    });

    it('returns the same booking for a repeated request', async () => {
      const k = key();
      const a = await hold(u, oneWay({ vehicleId: c.car1.id }), k).expect(201);
      const b = await hold(u, oneWay({ vehicleId: c.car1.id }), k).expect(201);
      expect(b.body.id).toBe(a.body.id);
      expect(await t.prisma.booking.count()).toBe(1);
    });

    it('refuses a second customer for an overlapping time', async () => {
      const other = await signUpCustomer(t);
      await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      const res = await hold(other, oneWay({ vehicleId: c.car1.id, pickupAt: new Date(ktmAt(3).getTime() + 2 * 3_600_000).toISOString() })).expect(409);
      expect(res.body.code).toBe('UNAVAILABLE');
      // A later, non-overlapping time is fine.
      await hold(other, oneWay({ vehicleId: c.car1.id, pickupAt: ktmAt(4).toISOString() })).expect(201);
    });

    it('lets exactly one of many simultaneous customers hold the vehicle', async () => {
      const customers = await Promise.all(Array.from({ length: 8 }, () => signUpCustomer(t)));
      const results = await Promise.all(customers.map((who) => hold(who, oneWay({ vehicleId: c.car1.id }))));
      const statuses = results.map((r) => r.status).sort();
      expect(statuses.filter((s) => s === 201)).toHaveLength(1);
      expect(statuses.filter((s) => s === 409)).toHaveLength(7);
      expect(await t.prisma.vehicleAllocation.count({ where: { vehicleId: c.car1.id, active: true } })).toBe(1);
    });

    it('the database itself refuses overlapping active allocations', async () => {
      const data = { vehicleId: c.car1.id, startsAt: ktmAt(3), endsAt: ktmAt(4), kind: 'BLOCK' as const };
      await t.prisma.vehicleAllocation.create({ data });
      await expect(t.prisma.vehicleAllocation.create({ data: { ...data, startsAt: ktmAt(3, 12) } })).rejects.toThrow();
      // Back-to-back periods and inactive rows are allowed.
      await t.prisma.vehicleAllocation.create({ data: { ...data, startsAt: ktmAt(4), endsAt: ktmAt(5) } });
      await t.prisma.vehicleAllocation.create({ data: { ...data, active: false } });
    });

    it('limits how many vehicles one customer can hold at once', async () => {
      await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      await hold(u, oneWay({ vehicleId: c.car2.id })).expect(201);
      const res = await hold(u, { service: 'SELF_DRIVE', vehicleId: c.selfDrive.id, pickupLocationId: c.ktm.id, pickupAt: ktmAt(3).toISOString(), returnAt: ktmAt(4).toISOString() }).expect(409);
      expect(res.body.code).toBe('TOO_MANY_HOLDS');
    });

    it('refuses vehicles that are not bookable for the request', async () => {
      await hold(u, oneWay({ vehicleId: c.draft.id })).expect(404);
      await hold(u, oneWay({ vehicleId: c.selfDrive.id })).expect(404);
      await hold(u, oneWay({ vehicleId: 'does-not-exist' })).expect(404);
    });

    it('an expired hold frees the vehicle for the next customer', async () => {
      const first = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      await t.prisma.booking.update({ where: { id: first.body.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
      await t.prisma.vehicleAllocation.update({ where: { bookingId: first.body.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      // Search already shows it as free, before any sweep has run.
      const res = await search(oneWay()).expect(200);
      expect(res.body.items.map((i: any) => i.vehicle.name)).toContain('Atlas EV');
      const other = await signUpCustomer(t);
      await hold(other, oneWay({ vehicleId: c.car1.id })).expect(201);
      expect((await t.prisma.booking.findUniqueOrThrow({ where: { id: first.body.id } })).status).toBe('EXPIRED');
      // The first customer can no longer confirm.
      const late = await t.http.post(`/api/v1/bookings/${first.body.id}/confirm`).set(u.auth).send({ ...contact, paymentMethod: 'CASH' }).expect(409);
      expect(late.body.code).toBe('NOT_HELD');
    });

    it('a hold that has just run out is shown as expired before the sweeper records it', async () => {
      const first = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      await t.prisma.booking.update({ where: { id: first.body.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
      const seen = await t.http.get(`/api/v1/bookings/${first.body.id}`).set(u.auth).expect(200);
      expect(seen.body).toMatchObject({ status: 'EXPIRED', holdExpiresAt: null });
      expect((await t.prisma.booking.findUniqueOrThrow({ where: { id: first.body.id } })).status).toBe('HELD');
    });

    it('the sweeper expires stale holds', async () => {
      const first = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      await t.prisma.booking.update({ where: { id: first.body.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
      await t.jobs.runRecurring();
      const b = await t.prisma.booking.findUniqueOrThrow({ where: { id: first.body.id }, include: { allocation: true } });
      expect(b.status).toBe('EXPIRED');
      expect(b.allocation!.active).toBe(false);
    });
  });

  describe('confirmation', () => {
    const confirm = (who: Signed, id: string, body: Record<string, unknown>) => t.http.post(`/api/v1/bookings/${id}/confirm`).set(who.auth).send(body);

    it('cash bookings wait for staff confirmation and keep the vehicle', async () => {
      const h = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      const res = await confirm(u, h.body.id, { ...contact, paymentMethod: 'CASH' }).expect(200);
      expect(res.body).toMatchObject({ status: 'PENDING_CONFIRMATION', payment: { method: 'CASH', duePaisa: 0, balancePaisa: 900_000 }, holdExpiresAt: null });
      const alloc = await t.prisma.vehicleAllocation.findUniqueOrThrow({ where: { bookingId: h.body.id } });
      expect(alloc).toMatchObject({ active: true, expiresAt: null });
      const note = await t.prisma.notification.findFirstOrThrow({ where: { userId: u.id } });
      expect(note.title).toMatch(/received/);
    });

    it('online bookings move to payment with the right amount due', async () => {
      const h = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      const res = await confirm(u, h.body.id, { ...contact, paymentMethod: 'CONNECT_IPS', paymentPlan: 'ADVANCE' }).expect(200);
      expect(res.body).toMatchObject({ status: 'PENDING_PAYMENT', payment: { plan: 'ADVANCE', duePaisa: 180_000 } });
      expect(new Date(res.body.holdExpiresAt).getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
    });

    it('does not offer card until a gateway exists', async () => {
      const h = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      const res = await confirm(u, h.body.id, { ...contact, paymentMethod: 'CARD' }).expect(409);
      expect(res.body.code).toBe('PAYMENT_METHOD_UNAVAILABLE');
      const methods = await t.http.get('/api/v1/bookings/payment-methods').set(u.auth).expect(200);
      expect(methods.body.methods).toEqual(['CASH', 'CONNECT_IPS']);
    });

    it.each([
      [{ contactPhone: '9800000000' }],
      [{ contactEmail: 'nope' }],
      [{ pickupPoint: '' }],
      [{ passengers: 0 }],
      [{ paymentMethod: 'BITCOIN' }],
      [{ totalPaisa: 1 }],
      [{ status: 'CONFIRMED' }],
    ])('rejects invalid checkout input %j', async (bad) => {
      const h = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      await confirm(u, h.body.id, { ...contact, paymentMethod: 'CASH', ...bad }).expect(400);
    });

    it('refuses more passengers than seats', async () => {
      const h = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      await confirm(u, h.body.id, { ...contact, paymentMethod: 'CASH', passengers: 5 }).expect(400);
    });

    it('cannot be confirmed twice, and only by its owner', async () => {
      const other = await signUpCustomer(t);
      const h = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      await confirm(other, h.body.id, { ...contact, paymentMethod: 'CASH' }).expect(404);
      await t.http.get(`/api/v1/bookings/${h.body.id}`).set(other.auth).expect(404);
      const [a, b] = await Promise.all([
        confirm(u, h.body.id, { ...contact, paymentMethod: 'CASH' }),
        confirm(u, h.body.id, { ...contact, paymentMethod: 'CASH' }),
      ]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
    });

    it('self-drive needs an approved, unexpired licence', async () => {
      const body = { service: 'SELF_DRIVE', vehicleId: c.selfDrive.id, pickupLocationId: c.ktm.id, pickupAt: ktmAt(3).toISOString(), returnAt: ktmAt(5).toISOString() };
      const h = await hold(u, body).expect(201);
      const res = await confirm(u, h.body.id, { ...contact, paymentMethod: 'CASH' }).expect(409);
      expect(res.body.code).toBe('LICENCE_REQUIRED');
      const doc = await t.prisma.userDocument.create({ data: { userId: u.id, type: 'DRIVING_LICENSE', fileId: 'f', status: 'PENDING' } });
      await confirm(u, h.body.id, { ...contact, paymentMethod: 'CASH' }).expect(409);
      await t.prisma.userDocument.update({ where: { id: doc.id }, data: { status: 'APPROVED', expiresOn: ktmAt(4) } });
      await confirm(u, h.body.id, { ...contact, paymentMethod: 'CASH' }).expect(409);
      await t.prisma.userDocument.update({ where: { id: doc.id }, data: { expiresOn: ktmAt(400) } });
      await confirm(u, h.body.id, { ...contact, paymentMethod: 'CASH' }).expect(200);
    });
  });

  describe('promo codes', () => {
    const promo = (data: Record<string, unknown> = {}) =>
      t.prisma.promoCode.create({
        data: { code: 'WELCOME10', description: '10% off', type: 'PERCENT', value: 10, startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 86_400_000), ...data } as any,
      });
    const apply = (who: Signed, id: string, code: string) => t.http.post(`/api/v1/bookings/${id}/promo`).set(who.auth).send({ code });

    it('applies, shows the new total, and is only counted at confirmation', async () => {
      const p = await promo();
      const h = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      const res = await apply(u, h.body.id, 'welcome10').expect(200);
      expect(res.body.price).toMatchObject({ promoDiscountPaisa: 90_000, totalPaisa: 810_000 });
      expect((await t.prisma.promoCode.findUniqueOrThrow({ where: { id: p.id } })).usedCount).toBe(0);
      await t.http.post(`/api/v1/bookings/${h.body.id}/confirm`).set(u.auth).send({ ...contact, paymentMethod: 'CASH' }).expect(200);
      expect((await t.prisma.promoCode.findUniqueOrThrow({ where: { id: p.id } })).usedCount).toBe(1);
    });

    it('can be removed again', async () => {
      await promo();
      const h = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      await apply(u, h.body.id, 'WELCOME10').expect(200);
      const res = await t.http.delete(`/api/v1/bookings/${h.body.id}/promo`).set(u.auth).expect(200);
      expect(res.body.price).toMatchObject({ promoDiscountPaisa: 0, totalPaisa: 900_000 });
    });

    it.each([
      ['unknown', {}, 'NOPE123'],
      ['expired', { endsAt: new Date(Date.now() - 500), startsAt: new Date(Date.now() - 5000) }, 'WELCOME10'],
      ['inactive', { isActive: false }, 'WELCOME10'],
      ['wrong service', { serviceTypes: ['HOURLY'] }, 'WELCOME10'],
      ['below minimum', { minAmountPaisa: 5_000_000 }, 'WELCOME10'],
      ['used up', { usageLimit: 1, usedCount: 1 }, 'WELCOME10'],
    ])('rejects a code that is %s', async (_n, data, code) => {
      await promo(data);
      const h = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      const res = await apply(u, h.body.id, code).expect(400);
      expect(res.body.code).toBe('PROMO_INVALID');
    });

    it('a single-use code cannot be spent by two bookings confirming together', async () => {
      const p = await promo({ usageLimit: 1 });
      const other = await signUpCustomer(t);
      const h1 = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      const h2 = await hold(other, oneWay({ vehicleId: c.car2.id })).expect(201);
      await apply(u, h1.body.id, 'WELCOME10').expect(200);
      await apply(other, h2.body.id, 'WELCOME10').expect(200);
      const results = await Promise.all([
        t.http.post(`/api/v1/bookings/${h1.body.id}/confirm`).set(u.auth).send({ ...contact, paymentMethod: 'CASH' }),
        t.http.post(`/api/v1/bookings/${h2.body.id}/confirm`).set(other.auth).send({ ...contact, paymentMethod: 'CASH' }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
      expect((await t.prisma.promoCode.findUniqueOrThrow({ where: { id: p.id } })).usedCount).toBe(1);
    });

    it('gives the use back when the booking is cancelled', async () => {
      const p = await promo({ usageLimit: 1 });
      const h = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      await apply(u, h.body.id, 'WELCOME10').expect(200);
      await t.http.post(`/api/v1/bookings/${h.body.id}/confirm`).set(u.auth).send({ ...contact, paymentMethod: 'CASH' }).expect(200);
      await t.http.post(`/api/v1/bookings/${h.body.id}/cancel`).set(u.auth).send({ reason: 'Plans changed' }).expect(200);
      expect((await t.prisma.promoCode.findUniqueOrThrow({ where: { id: p.id } })).usedCount).toBe(0);
    });
  });

  describe('regressions from security review', () => {
    it('a promo code cannot be applied to, or removed from, a booking that is already confirmed', async () => {
      await t.prisma.promoCode.create({ data: { code: 'HALF', description: '50% off', type: 'PERCENT', value: 50, startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 86_400_000) } });
      const h = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      // Fire the promo and the confirmation together, many times over.
      const results = await Promise.all([
        t.http.post(`/api/v1/bookings/${h.body.id}/confirm`).set(u.auth).send({ ...contact, paymentMethod: 'CASH' }),
        ...Array.from({ length: 6 }, () => t.http.post(`/api/v1/bookings/${h.body.id}/promo`).set(u.auth).send({ code: 'HALF' })),
      ]);
      expect(results[0].status).toBe(200);
      const b = await t.prisma.booking.findUniqueOrThrow({ where: { id: h.body.id } });
      const redeemed = await t.prisma.promoRedemption.count({ where: { bookingId: b.id } });
      // Either the promo landed before confirmation and was properly redeemed, or it did not apply at all.
      expect(b.totalPaisa).toBe(redeemed ? 450_000 : 900_000);
      expect(b.promoDiscountPaisa).toBe(redeemed ? 450_000 : 0);
      // Afterwards the price is frozen.
      await t.http.post(`/api/v1/bookings/${h.body.id}/promo`).set(u.auth).send({ code: 'HALF' }).expect(409);
      await t.http.delete(`/api/v1/bookings/${h.body.id}/promo`).set(u.auth).expect(409);
      expect((await t.prisma.booking.findUniqueOrThrow({ where: { id: h.body.id } })).totalPaisa).toBe(b.totalPaisa);
    });

    it('caps how many unpaid bookings one customer can keep open', async () => {
      // Three more bookable cars so availability is not what stops the fourth booking.
      const cars = [c.car1, c.car2];
      for (let i = 0; i < 3; i++) {
        cars.push(await t.prisma.vehicle.create({ data: { supplierId: c.supplier.id, vehicleTypeId: c.suv.id, name: `Extra ${i}`, plateNumber: `BA 2 PA 200${i}`, engine: 'PETROL', gear: 'MANUAL', seats: 4, year: 2022, baseCityId: c.ktm.id, status: 'ACTIVE' } }));
      }
      for (let i = 0; i < 3; i++) {
        const h = await hold(u, oneWay({ vehicleId: cars[i].id })).expect(201);
        await t.http.post(`/api/v1/bookings/${h.body.id}/confirm`).set(u.auth).send({ ...contact, paymentMethod: 'CASH' }).expect(200);
      }
      const res = await hold(u, oneWay({ vehicleId: cars[3].id })).expect(409);
      expect(res.body.code).toBe('TOO_MANY_UNPAID');
      // Holds count towards the cap as well: two unpaid bookings plus one hold is the limit.
      const other = await signUpCustomer(t);
      for (let i = 0; i < 2; i++) {
        const h = await hold(other, oneWay({ vehicleId: cars[3 + i].id, pickupAt: ktmAt(8 + i).toISOString() })).expect(201);
        await t.http.post(`/api/v1/bookings/${h.body.id}/confirm`).set(other.auth).send({ ...contact, paymentMethod: 'CASH' }).expect(200);
      }
      await hold(other, oneWay({ vehicleId: cars[3].id, pickupAt: ktmAt(12).toISOString() })).expect(201);
      expect((await hold(other, oneWay({ vehicleId: cars[4].id, pickupAt: ktmAt(13).toISOString() })).expect(409)).body.code).toBe('TOO_MANY_UNPAID');
      // Paying for one (or cancelling one) frees a slot.
      const first = await t.prisma.booking.findFirstOrThrow({ where: { userId: u.id } });
      await t.prisma.booking.update({ where: { id: first.id }, data: { paidPaisa: 900_000 } });
      await hold(u, oneWay({ vehicleId: cars[3].id })).expect(201);
    });
  });

  describe('history and cancellation', () => {
    it('lists own bookings only, hiding cancelled ones unless asked', async () => {
      const other = await signUpCustomer(t);
      const mine = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      const theirs = await hold(other, oneWay({ vehicleId: c.car2.id })).expect(201);
      await t.http.post(`/api/v1/bookings/${mine.body.id}/confirm`).set(u.auth).send({ ...contact, paymentMethod: 'CASH' }).expect(200);
      await t.http.post(`/api/v1/bookings/${theirs.body.id}/confirm`).set(other.auth).send({ ...contact, paymentMethod: 'CASH' }).expect(200);
      const list = await t.http.get('/api/v1/bookings').set(u.auth).expect(200);
      expect(list.body.items.map((b: any) => b.id)).toEqual([mine.body.id]);

      await t.http.post(`/api/v1/bookings/${mine.body.id}/cancel`).set(u.auth).send({ reason: 'Plans changed' }).expect(200);
      expect((await t.http.get('/api/v1/bookings').set(u.auth).expect(200)).body.items).toHaveLength(0);
      const all = await t.http.get('/api/v1/bookings').query({ includeCancelled: true }).set(u.auth).expect(200);
      expect(all.body.items[0]).toMatchObject({ id: mine.body.id, status: 'CANCELLED', cancelReason: 'Plans changed' });
    });

    it('cancelling frees the vehicle and cannot be repeated or done by someone else', async () => {
      const other = await signUpCustomer(t);
      const h = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      await t.http.post(`/api/v1/bookings/${h.body.id}/confirm`).set(u.auth).send({ ...contact, paymentMethod: 'CASH' }).expect(200);
      await t.http.post(`/api/v1/bookings/${h.body.id}/cancel`).set(other.auth).send({ reason: 'Not mine' }).expect(404);
      await t.http.post(`/api/v1/bookings/${h.body.id}/cancel`).set(u.auth).send({ reason: 'Plans changed' }).expect(200);
      const again = await t.http.post(`/api/v1/bookings/${h.body.id}/cancel`).set(u.auth).send({ reason: 'Plans changed' }).expect(409);
      expect(again.body.code).toBe('NOT_CANCELLABLE');
      await hold(other, oneWay({ vehicleId: c.car1.id })).expect(201);
    });

    it('quotes and raises the refund the policy allows', async () => {
      const h = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      await t.http.post(`/api/v1/bookings/${h.body.id}/confirm`).set(u.auth).send({ ...contact, paymentMethod: 'CASH' }).expect(200);
      // Pretend it was paid in full online.
      await t.prisma.booking.update({ where: { id: h.body.id }, data: { status: 'CONFIRMED', paidPaisa: 900_000, paymentPlan: 'FULL' } });
      const quote = await t.http.get(`/api/v1/bookings/${h.body.id}/cancellation-quote`).set(u.auth).expect(200);
      expect(quote.body).toMatchObject({ allowed: true, refundPercent: 90, refundPaisa: 810_000 });
      const res = await t.http.post(`/api/v1/bookings/${h.body.id}/cancel`).set(u.auth).send({ reason: 'Plans changed' }).expect(200);
      expect(res.body.refunds).toEqual([expect.objectContaining({ amountPaisa: 810_000, status: 'REQUESTED' })]);
    });

    it('a trip under way or finished cannot be cancelled by the customer', async () => {
      const h = await hold(u, oneWay({ vehicleId: c.car1.id })).expect(201);
      await t.http.post(`/api/v1/bookings/${h.body.id}/confirm`).set(u.auth).send({ ...contact, paymentMethod: 'CASH' }).expect(200);
      for (const status of ['IN_PROGRESS', 'COMPLETED'] as const) {
        await t.prisma.booking.update({ where: { id: h.body.id }, data: { status } });
        await t.http.post(`/api/v1/bookings/${h.body.id}/cancel`).set(u.auth).send({ reason: 'Too late' }).expect(409);
      }
    });
  });

  describe('hot deals', () => {
    it('lists live deals with route counts and books one exactly once', async () => {
      const deal = await t.prisma.hotDeal.create({
        data: { vehicleId: c.car2.id, fromLocationId: c.ktm.id, toLocationId: c.pkr.id, availableFrom: ktmAt(2, 6), availableUntil: ktmAt(2, 17), pricePaisa: 700_000 },
      });
      await t.prisma.hotDeal.create({
        data: { vehicleId: c.car1.id, fromLocationId: c.ktm.id, toLocationId: c.pkr.id, availableFrom: new Date(Date.now() - 7_200_000), availableUntil: new Date(Date.now() - 3_600_000), pricePaisa: 600_000 },
      });
      const list = await t.http.get('/api/v1/hot-deals').expect(200);
      expect(list.body.items).toHaveLength(1);
      expect(list.body.items[0]).toMatchObject({ id: deal.id, pricePaisa: 700_000, from: { name: 'Kathmandu' }, to: { name: 'Pokhara' } });
      expect(list.body.routes).toEqual([expect.objectContaining({ count: 1 })]);

      const body = { service: 'HOT_DEAL', vehicleId: c.car2.id, pickupLocationId: c.ktm.id, hotDealId: deal.id, pickupAt: ktmAt(2, 9).toISOString() };
      const outside = await hold(u, { ...body, pickupAt: ktmAt(2, 19).toISOString() }).expect(400);
      expect(outside.body.code).toBe('OUTSIDE_DEAL_WINDOW');
      await hold(u, { ...body, vehicleId: c.car1.id }).expect(404);
      const h = await hold(u, body).expect(201);
      expect(h.body.price.totalPaisa).toBe(700_000);
      const other = await signUpCustomer(t);
      await hold(other, { ...body, pickupAt: ktmAt(2, 16, 30).toISOString() }).expect(409);

      await t.http.post(`/api/v1/bookings/${h.body.id}/confirm`).set(u.auth).send({ ...contact, paymentMethod: 'CASH' }).expect(200);
      expect((await t.http.get('/api/v1/hot-deals').expect(200)).body.items).toHaveLength(0);
      await t.http.post(`/api/v1/bookings/${h.body.id}/cancel`).set(u.auth).send({ reason: 'Plans changed' }).expect(200);
      expect((await t.http.get('/api/v1/hot-deals').expect(200)).body.items).toHaveLength(1);
    });

    it('a deal withdrawn during checkout cannot be confirmed, and stays withdrawn', async () => {
      const deal = await t.prisma.hotDeal.create({
        data: { vehicleId: c.car2.id, fromLocationId: c.ktm.id, toLocationId: c.pkr.id, availableFrom: ktmAt(2, 6), availableUntil: ktmAt(2, 17), pricePaisa: 700_000 },
      });
      const body = { service: 'HOT_DEAL', vehicleId: c.car2.id, pickupLocationId: c.ktm.id, hotDealId: deal.id, pickupAt: ktmAt(2, 9).toISOString() };
      const h = await hold(u, body).expect(201);
      await t.prisma.hotDeal.update({ where: { id: deal.id }, data: { status: 'CANCELLED' } });
      const res = await t.http.post(`/api/v1/bookings/${h.body.id}/confirm`).set(u.auth).send({ ...contact, paymentMethod: 'CASH' }).expect(409);
      expect(res.body.code).toBe('UNAVAILABLE');
      expect((await t.prisma.hotDeal.findUniqueOrThrow({ where: { id: deal.id } })).status).toBe('CANCELLED');
      expect((await t.prisma.booking.findUniqueOrThrow({ where: { id: h.body.id } })).status).toBe('HELD');
      const other = await signUpCustomer(t);
      await hold(other, { ...body, pickupAt: ktmAt(2, 15).toISOString() }).expect(404);
    });
  });
});
