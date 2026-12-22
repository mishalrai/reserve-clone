import { AuditService } from '../src/audit/audit.service';
import { SETTINGS_TTL_MS, SettingsService } from '../src/settings/settings.service';
import { Catalog, contact, key, ktmAt, seedCatalog } from './fixtures';
import { createTestApp, PASSWORD, resetDb, Signed, signInStaff, signUpCustomer, TestApp } from './helpers';

const API = '/api/v1';
const ADMIN = `${API}/admin`;

describe('hardening', () => {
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
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => t.close());

  const hold = (who: Signed, body: Record<string, unknown>) => t.http.post(`${API}/bookings/holds`).set(who.auth).set('Idempotency-Key', key()).send(body);
  const confirm = (who: Signed, id: string, paymentMethod = 'CASH') =>
    t.http.post(`${API}/bookings/${id}/confirm`).set(who.auth).send({ ...contact, paymentMethod });

  describe('public settings', () => {
    const PUBLIC_KEYS = ['advancePercent', 'advanceRefundMinHours', 'fullPaymentRefundTiers', 'holdMinutes', 'maxAdvanceDays', 'minLeadMinutes', 'supportEmail', 'supportPhone'];

    it('gives anyone the customer-facing values, and only those', async () => {
      const res = await t.http.get(`${API}/settings/public`).expect(200);
      expect(Object.keys(res.body).sort()).toEqual(PUBLIC_KEYS);
      expect(res.body).toEqual({
        holdMinutes: 6,
        minLeadMinutes: 60,
        maxAdvanceDays: 365,
        advancePercent: 20,
        supportPhone: '+977-0000000000',
        supportEmail: 'support@example.test',
        fullPaymentRefundTiers: [{ minHoursBefore: 48, refundPercent: 90 }, { minHoursBefore: 12, refundPercent: 50 }],
        advanceRefundMinHours: 48,
      });
      expect(res.headers['cache-control']).toBe('public, max-age=30');
      // Internal rules never appear, under any spelling.
      expect(JSON.stringify(res.body)).not.toMatch(/maxUnpaid|cashConfirmation|confirmationDeadline|lumpSum|roundTrip|TransactionFee/i);
    });

    it('reflects a change made by staff, and still leaks nothing internal', async () => {
      const root = await signInStaff(t, 'SUPER_ADMIN');
      await t.http
        .patch(`${ADMIN}/settings`)
        .set(root.auth)
        .send({ advancePercent: 35, supportPhone: '+977-1-5550100', maxUnpaidBookings: 7, refundTransactionFeePaisa: 12_345, fullPaymentRefundTiers: [{ minHoursBefore: 24, refundPercent: 75 }] })
        .expect(200);
      const res = await t.http.get(`${API}/settings/public`).expect(200);
      expect(res.body).toMatchObject({ advancePercent: 35, supportPhone: '+977-1-5550100', fullPaymentRefundTiers: [{ minHoursBefore: 24, refundPercent: 75 }] });
      expect(Object.keys(res.body).sort()).toEqual(PUBLIC_KEYS);
      expect(Object.keys(res.body.fullPaymentRefundTiers[0]).sort()).toEqual(['minHoursBefore', 'refundPercent']);
      expect(JSON.stringify(res.body)).not.toContain('12345');
    });
  });

  describe('settings freshness', () => {
    it('another API instance sees a change within the cache lifetime', async () => {
      const root = await signInStaff(t, 'SUPER_ADMIN');
      // A second instance: its own cache, the same database.
      const other = new SettingsService(t.prisma);
      expect((await other.get()).holdMinutes).toBe(6);
      await t.http.patch(`${ADMIN}/settings`).set(root.auth).send({ holdMinutes: 9 }).expect(200);
      // The instance that made the change serves it at once.
      expect((await t.app.get(SettingsService).get()).holdMinutes).toBe(9);
      const real = Date.now();
      const clock = jest.spyOn(Date, 'now');
      clock.mockReturnValue(real + SETTINGS_TTL_MS - 500);
      expect((await other.get()).holdMinutes).toBe(6);
      clock.mockReturnValue(real + SETTINGS_TTL_MS + 1);
      expect((await other.get()).holdMinutes).toBe(9);
      expect(SETTINGS_TTL_MS).toBeLessThanOrEqual(2_000);
    });

    it('a settings change and its audit entry commit together or not at all', async () => {
      const root = await signInStaff(t, 'SUPER_ADMIN');
      const log = jest.spyOn(t.app.get(AuditService), 'log').mockRejectedValueOnce(new Error('audit store unavailable'));
      await t.http.patch(`${ADMIN}/settings`).set(root.auth).send({ holdMinutes: 9 }).expect(500);
      expect(log).toHaveBeenCalledTimes(1);
      expect(await t.prisma.setting.count()).toBe(0);
      expect((await t.http.get(`${API}/settings/public`).expect(200)).body.holdMinutes).toBe(6);

      await t.http.patch(`${ADMIN}/settings`).set(root.auth).send({ holdMinutes: 9 }).expect(200);
      expect(await t.prisma.setting.count()).toBe(1);
      expect(await t.prisma.auditLog.count({ where: { action: 'settings.updated' } })).toBe(1);
    });

    it('update() runs inside a caller transaction and rolls back with it', async () => {
      const settings = t.app.get(SettingsService);
      await expect(
        t.prisma.$transaction(async (tx) => {
          const next = await settings.update({ advancePercent: 40 }, tx);
          expect(next.advancePercent).toBe(40);
          throw new Error('caller changed its mind');
        }),
      ).rejects.toThrow('caller changed its mind');
      settings.invalidate();
      expect((await settings.get()).advancePercent).toBe(20);
      expect(await t.prisma.setting.count()).toBe(0);
    });
  });

  describe('location lookup', () => {
    it('returns one active location with the same fields as the list', async () => {
      const list = await t.http.get(`${API}/locations`).query({ search: 'tribhuvan' }).expect(200);
      const one = await t.http.get(`${API}/locations/${c.airport.id}`).expect(200);
      expect(one.body).toEqual(list.body.items[0]);
      expect(one.body).toEqual({ id: c.airport.id, name: 'Tribhuvan International Airport', district: 'Kathmandu', type: 'AIRPORT', cityId: c.ktm.id });
    });

    it('answers 404 for inactive and unknown locations', async () => {
      await t.prisma.location.update({ where: { id: c.hotel.id }, data: { isActive: false } });
      await t.http.get(`${API}/locations/${c.hotel.id}`).expect(404);
      await t.http.get(`${API}/locations/does-not-exist`).expect(404);
    });
  });

  describe('booking view', () => {
    it('carries the package, plan, deal and promo code it was booked with, for customer and staff alike', async () => {
      const admin = await signInStaff(t, 'ADMIN');
      const promo = await t.prisma.promoCode.create({
        data: { code: 'WELCOME10', description: '10% off', type: 'PERCENT', value: 10, startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 86_400_000), usageLimit: 50, perUserLimit: 3 },
      });
      const deal = await t.prisma.hotDeal.create({
        data: { vehicleId: c.car2.id, fromLocationId: c.ktm.id, toLocationId: c.pkr.id, availableFrom: ktmAt(2, 6), availableUntil: ktmAt(2, 17), pricePaisa: 700_000 },
      });

      const pkg = await hold(u, { service: 'TOUR_PACKAGE', vehicleId: c.car1.id, pickupLocationId: c.ktm.id, tourPackageId: c.pkg.id, pickupAt: ktmAt(10).toISOString() }).expect(201);
      expect(pkg.body).toMatchObject({ tourPackageId: c.pkg.id, hourlyPlanId: null, hotDealId: null, promoCode: null, packageTitle: 'Kathmandu to Kalinchowk' });

      const withPromo = await t.http.post(`${API}/bookings/${pkg.body.id}/promo`).set(u.auth).send({ code: 'welcome10' }).expect(200);
      expect(withPromo.body.promoCode).toBe('WELCOME10');
      // The code is the only thing shown about the promotion.
      expect(JSON.stringify(withPromo.body)).not.toMatch(new RegExp(`${promo.id}|promoCodeId|usageLimit|perUserLimit|usedCount`));
      expect((await t.http.delete(`${API}/bookings/${pkg.body.id}/promo`).set(u.auth).expect(200)).body.promoCode).toBeNull();
      await t.http.post(`${API}/bookings/${pkg.body.id}/promo`).set(u.auth).send({ code: 'WELCOME10' }).expect(200);
      expect((await confirm(u, pkg.body.id).expect(200)).body).toMatchObject({ promoCode: 'WELCOME10', tourPackageId: c.pkg.id });

      const hourly = await hold(u, { service: 'HOURLY', vehicleId: c.car2.id, pickupLocationId: c.ktm.id, hourlyPlanId: c.plan.id, pickupAt: ktmAt(20).toISOString() }).expect(201);
      expect(hourly.body).toMatchObject({ hourlyPlanId: c.plan.id, tourPackageId: null, hotDealId: null, promoCode: null });
      await t.http.post(`${API}/bookings/${hourly.body.id}/cancel`).set(u.auth).send({ reason: 'Only checking' }).expect(200);

      const hot = await hold(u, { service: 'HOT_DEAL', vehicleId: c.car2.id, pickupLocationId: c.ktm.id, hotDealId: deal.id, pickupAt: ktmAt(2, 9).toISOString() }).expect(201);
      expect(hot.body).toMatchObject({ hotDealId: deal.id, tourPackageId: null, hourlyPlanId: null });

      const own = await t.http.get(`${API}/bookings/${pkg.body.id}`).set(u.auth).expect(200);
      expect(own.body).toMatchObject({ tourPackageId: c.pkg.id, hourlyPlanId: null, hotDealId: null, promoCode: 'WELCOME10' });
      const listed = await t.http.get(`${API}/bookings`).set(u.auth).expect(200);
      expect(listed.body.items.find((b: any) => b.id === pkg.body.id)).toMatchObject({ tourPackageId: c.pkg.id, promoCode: 'WELCOME10' });

      const staff = await t.http.get(`${ADMIN}/bookings/${pkg.body.id}`).set(admin.auth).expect(200);
      expect(staff.body).toMatchObject({ tourPackageId: c.pkg.id, hourlyPlanId: null, hotDealId: null, promoCode: 'WELCOME10' });
      const staffList = await t.http.get(`${ADMIN}/bookings`).set(admin.auth).expect(200);
      expect(staffList.body.items.find((b: any) => b.id === pkg.body.id)).toMatchObject({ tourPackageId: c.pkg.id, promoCode: 'WELCOME10' });
      expect(JSON.stringify(staff.body)).not.toMatch(/promoCodeId|usageLimit/);
    });
  });

  describe('audit log is append-only', () => {
    it('the database refuses UPDATE and DELETE, accepts INSERT, and TRUNCATE still clears it for tests', async () => {
      const row = await t.prisma.auditLog.create({ data: { action: 'test.entry', targetType: 'Test', targetId: 't1' } });

      await expect(t.prisma.auditLog.update({ where: { id: row.id }, data: { action: 'test.rewritten' } })).rejects.toThrow(/append-only/);
      await expect(t.prisma.auditLog.deleteMany({ where: { id: row.id } })).rejects.toThrow(/append-only/);
      await expect(t.prisma.$executeRaw`UPDATE "AuditLog" SET "meta" = '{}'::jsonb`).rejects.toThrow(/append-only/);
      await expect(t.prisma.$executeRaw`DELETE FROM "AuditLog"`).rejects.toThrow(/append-only/);
      // A refused statement inside a transaction takes the whole transaction with it.
      await expect(
        t.prisma.$transaction([t.prisma.auditLog.create({ data: { action: 'test.second' } }), t.prisma.auditLog.deleteMany({ where: { id: row.id } })]),
      ).rejects.toThrow(/append-only/);

      expect(await t.prisma.auditLog.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ action: 'test.entry', meta: null });
      expect(await t.prisma.auditLog.count({ where: { action: 'test.second' } })).toBe(0);
      await t.prisma.auditLog.create({ data: { action: 'test.third' } });
      const before = await t.prisma.auditLog.count();
      expect(before).toBeGreaterThanOrEqual(2);

      await resetDb(t);
      expect(await t.prisma.auditLog.count()).toBe(0);
    });

    it('closing an account leaves its audit history in place', async () => {
      const mine = () => t.prisma.auditLog.count({ where: { OR: [{ actorId: u.id }, { targetId: u.id }] } });
      await t.prisma.auditLog.create({ data: { actorId: u.id, actorRole: 'CUSTOMER', action: 'test.before_deletion', targetType: 'User', targetId: u.id } });
      const before = await mine();
      await t.http.post(`${API}/users/me/delete`).set(u.auth).send({ password: PASSWORD }).expect(204);
      expect((await t.prisma.user.findUniqueOrThrow({ where: { id: u.id } })).status).toBe('DELETED');
      expect(await mine()).toBeGreaterThanOrEqual(before);
    });
  });

  describe('cash hot deals', () => {
    const makeDeal = () =>
      t.prisma.hotDeal.create({
        data: { vehicleId: c.car2.id, fromLocationId: c.ktm.id, toLocationId: c.pkr.id, availableFrom: ktmAt(2, 6), availableUntil: ktmAt(2, 17), pricePaisa: 700_000 },
      });
    const dealBody = (dealId: string, hour = 9) => ({ service: 'HOT_DEAL', vehicleId: c.car2.id, pickupLocationId: c.ktm.id, hotDealId: dealId, pickupAt: ktmAt(2, hour).toISOString() });
    const onSale = async () => (await t.http.get(`${API}/hot-deals`).expect(200)).body.items.map((d: any) => d.id);
    const status = async (id: string) => (await t.prisma.hotDeal.findUniqueOrThrow({ where: { id } })).status;
    /** The deal's window is over, as it would be had the booking sat unconfirmed until then. */
    const closeWindow = (id: string) =>
      t.prisma.hotDeal.update({ where: { id }, data: { availableFrom: new Date(Date.now() - 7_200_000), availableUntil: new Date(Date.now() - 60_000) } });

    /** A cash booking of the deal, waiting for staff: the deal is off sale meanwhile. */
    async function pendingCashBooking(dealId: string): Promise<string> {
      const h = await hold(u, dealBody(dealId)).expect(201);
      expect((await confirm(u, h.body.id).expect(200)).body.status).toBe('PENDING_CONFIRMATION');
      expect(await status(dealId)).toBe('BOOKED');
      expect(await onSale()).toEqual([]);
      return h.body.id;
    }

    const releases: [string, (bookingId: string) => Promise<string>][] = [
      [
        'staff rejection',
        async (id) => {
          const admin = await signInStaff(t, 'ADMIN');
          await t.http.post(`${ADMIN}/bookings/${id}/reject`).set(admin.auth).send({ reason: 'Vehicle is under repair' }).expect(200);
          return 'REJECTED';
        },
      ],
      [
        'automatic release at the confirmation deadline',
        async (id) => {
          await t.prisma.$executeRaw`UPDATE "Booking" SET "createdAt" = timezone('UTC', now()) - interval '13 hours' WHERE "id" = ${id}`;
          await t.jobs.runRecurring();
          return 'REJECTED';
        },
      ],
      [
        'customer cancellation',
        async (id) => {
          await t.http.post(`${API}/bookings/${id}/cancel`).set(u.auth).send({ reason: 'Plans changed' }).expect(200);
          return 'CANCELLED';
        },
      ],
    ];

    it.each(releases)('%s puts the deal back on sale while its window is open', async (_name, release) => {
      const deal = await makeDeal();
      const id = await pendingCashBooking(deal.id);
      const expected = await release(id);
      expect((await t.prisma.booking.findUniqueOrThrow({ where: { id } })).status).toBe(expected);
      expect(await status(deal.id)).toBe('ACTIVE');
      expect(await onSale()).toEqual([deal.id]);
      // On sale for real: somebody else can take it, vehicle included.
      const other = await signUpCustomer(t);
      const again = await hold(other, dealBody(deal.id, 11)).expect(201);
      expect(again.body.hotDealId).toBe(deal.id);
      expect((await confirm(other, again.body.id).expect(200)).body.status).toBe('PENDING_CONFIRMATION');
      expect(await status(deal.id)).toBe('BOOKED');
    });

    it.each(releases)('%s does not put the deal back on sale once its window has passed', async (_name, release) => {
      const deal = await makeDeal();
      const id = await pendingCashBooking(deal.id);
      await closeWindow(deal.id);
      const expected = await release(id);
      expect((await t.prisma.booking.findUniqueOrThrow({ where: { id } })).status).toBe(expected);
      // The vehicle is free again, but the deal is over: not listed, and nobody can hold it.
      expect((await t.prisma.vehicleAllocation.findUniqueOrThrow({ where: { bookingId: id } })).active).toBe(false);
      expect(await onSale()).toEqual([]);
      const other = await signUpCustomer(t);
      const refused = await hold(other, dealBody(deal.id, 11)).expect(400);
      expect(refused.body.code).toBe('OUTSIDE_DEAL_WINDOW');
      expect(await t.prisma.booking.count({ where: { hotDealId: deal.id, status: { in: ['HELD', 'PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED'] } } })).toBe(0);
    });

    it('an unpaid online booking of a deal that times out also returns it to sale', async () => {
      const deal = await makeDeal();
      const h = await hold(u, dealBody(deal.id)).expect(201);
      expect((await confirm(u, h.body.id, 'CONNECT_IPS').expect(200)).body.status).toBe('PENDING_PAYMENT');
      expect(await status(deal.id)).toBe('BOOKED');
      await t.prisma.$executeRaw`UPDATE "Booking" SET "holdExpiresAt" = timezone('UTC', now()) - interval '1 minute' WHERE "id" = ${h.body.id}`;
      await t.jobs.runRecurring();
      expect((await t.prisma.booking.findUniqueOrThrow({ where: { id: h.body.id } })).status).toBe('EXPIRED');
      expect(await status(deal.id)).toBe('ACTIVE');
      expect(await onSale()).toEqual([deal.id]);
    });
  });
});
