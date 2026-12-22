import { Catalog, seedCatalog } from './fixtures';
import { resetDb, Signed, signInStaff, signUpCustomer, TestApp } from './helpers';
import { ADMIN, createManageApp, makeBooking } from './manage-helpers';

const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

describe('promotion management', () => {
  let t: TestApp;
  let fin: Signed;

  beforeAll(async () => {
    t = await createManageApp();
  });
  beforeEach(async () => {
    await resetDb(t);
    fin = await signInStaff(t, 'FINANCE_MANAGER');
  });
  afterAll(() => t.close());

  const promo = (patch: object = {}) => ({ code: 'dashain25', description: 'Festival offer', type: 'PERCENT', value: 25, startsAt: inDays(-1), endsAt: inDays(30), ...patch });
  const post = (patch: object = {}) => t.http.post(`${ADMIN}/promotions`).set(fin.auth).send(promo(patch));

  it('creates a code in upper case with limits and services, and lists it with its usage', async () => {
    const res = await post({ code: '  dashain25 ', maxDiscountPaisa: 200_000, minAmountPaisa: 500_000, usageLimit: 100, perUserLimit: 2, serviceTypes: ['ONE_WAY', 'ROUND_TRIP'] }).expect(201);
    expect(res.body).toMatchObject({ code: 'DASHAIN25', type: 'PERCENT', value: 25, maxDiscountPaisa: 200_000, usageLimit: 100, perUserLimit: 2, usedCount: 0, isActive: true, redemptionCount: 0, serviceTypes: ['ONE_WAY', 'ROUND_TRIP'] });
    await post({ code: 'FLAT500', type: 'FIXED', value: 50_000 }).expect(201);
    const list = await t.http.get(`${ADMIN}/promotions`).set(fin.auth).expect(200);
    expect(list.body).toMatchObject({ total: 2, page: 1, pageSize: 20 });
    expect(list.body.items.every((p: { redemptionCount: number }) => p.redemptionCount === 0)).toBe(true);
    expect((await t.http.get(`${ADMIN}/promotions`).query({ search: 'flat' }).set(fin.auth).expect(200)).body.total).toBe(1);
    const log = await t.prisma.auditLog.findFirstOrThrow({ where: { action: 'promo.created', targetId: res.body.id } });
    expect(log).toMatchObject({ actorId: fin.id, actorRole: 'FINANCE_MANAGER' });
  });

  it('a code is unique whatever its letter case', async () => {
    await post().expect(201);
    await post({ code: 'DASHAIN25' }).expect(409);
    await post({ code: 'Dashain25' }).expect(409);
    expect(await t.prisma.promoCode.count()).toBe(1);
  });

  it('validates value, window, limits and services', async () => {
    await post({ value: 0 }).expect(400);
    await post({ value: 101 }).expect(400);
    await post({ value: 12.5 }).expect(400);
    await post({ type: 'FIXED', value: 50_000, maxDiscountPaisa: 10_000 }).expect(400);
    await post({ type: 'BOGOF' }).expect(400);
    await post({ code: 'a b' }).expect(400);
    await post({ code: 'x' }).expect(400);
    await post({ code: '=1+1' }).expect(400);
    await post({ startsAt: inDays(5), endsAt: inDays(4) }).expect(400);
    await post({ startsAt: inDays(-10), endsAt: inDays(-1) }).expect(400);
    await post({ endsAt: 'next week' }).expect(400);
    await post({ usageLimit: 0 }).expect(400);
    await post({ perUserLimit: 0 }).expect(400);
    await post({ serviceTypes: ['TELEPORT'] }).expect(400);
    await post({ serviceTypes: ['ONE_WAY', 'ONE_WAY'] }).expect(400);
    await post({ minAmountPaisa: -1 }).expect(400);
    expect(await t.prisma.promoCode.count()).toBe(0);
    // 100 percent and 1 percent are the edges that are allowed.
    await post({ code: 'FREE', value: 100 }).expect(201);
    await post({ code: 'ONE', value: 1 }).expect(201);
  });

  it('refuses fields the caller may not set', async () => {
    for (const extra of [{ usedCount: 5 }, { id: 'chosen' }, { isActive: false }, { createdAt: inDays(-100) }, { redemptions: [] }]) await post(extra).expect(400);
    const made = await post().expect(201);
    for (const extra of [{ usedCount: 0 }, { id: 'other' }, { createdAt: inDays(-100) }]) await t.http.patch(`${ADMIN}/promotions/${made.body.id}`).set(fin.auth).send(extra).expect(400);
    expect((await t.prisma.promoCode.findUniqueOrThrow({ where: { id: made.body.id } })).usedCount).toBe(0);
  });

  it('updates an unused code freely, including its code and type', async () => {
    const made = await post().expect(201);
    const res = await t.http.patch(`${ADMIN}/promotions/${made.body.id}`).set(fin.auth).send({ code: 'tihar500', type: 'FIXED', value: 50_000, description: 'Tihar', usageLimit: null }).expect(200);
    expect(res.body).toMatchObject({ code: 'TIHAR500', type: 'FIXED', value: 50_000, description: 'Tihar', usageLimit: null });
    // The value is checked against the type the code ends up with.
    await t.http.patch(`${ADMIN}/promotions/${made.body.id}`).set(fin.auth).send({ type: 'PERCENT' }).expect(400);
    await t.http.patch(`${ADMIN}/promotions/${made.body.id}`).set(fin.auth).send({ endsAt: inDays(-5) }).expect(400);
    await t.http.patch(`${ADMIN}/promotions/nope`).set(fin.auth).send({ description: 'x' }).expect(404);
    const other = await post({ code: 'OTHER' }).expect(201);
    await t.http.patch(`${ADMIN}/promotions/${other.body.id}`).set(fin.auth).send({ code: 'TIHAR500' }).expect(409);
    expect(await t.prisma.auditLog.count({ where: { action: 'promo.updated', targetId: made.body.id } })).toBe(1);
  });

  describe('once redeemed', () => {
    let c: Catalog;
    let customer: Signed;
    let id: string;

    beforeEach(async () => {
      c = await seedCatalog(t);
      customer = await signUpCustomer(t);
      id = (await post({ usageLimit: 5 }).expect(201)).body.id;
      const booking = await makeBooking(t, { userId: customer.id, vehicleId: c.car1.id, pickupLocationId: c.ktm.id, destinationLocationId: c.pkr.id, promoCodeId: id, promoDiscountPaisa: 250_000 });
      await t.prisma.promoRedemption.create({ data: { promoCodeId: id, userId: customer.id, bookingId: booking.id } });
      await t.prisma.promoCode.update({ where: { id }, data: { usedCount: 1 } });
    });

    it('the code and type are fixed, everything else can still change', async () => {
      const patch = (body: object) => t.http.patch(`${ADMIN}/promotions/${id}`).set(fin.auth).send(body);
      expect((await patch({ code: 'RENAMED' }).expect(409)).body.code).toBe('PROMO_REDEEMED');
      await patch({ type: 'FIXED', value: 10_000 }).expect(409);
      await patch({ usageLimit: 0 }).expect(400);
      expect(await t.prisma.promoCode.findUniqueOrThrow({ where: { id } })).toMatchObject({ code: 'DASHAIN25', type: 'PERCENT', value: 25 });
      // Sending the same code and type back is not a change.
      const res = await patch({ code: 'dashain25', type: 'PERCENT', value: 20, description: 'Trimmed', endsAt: inDays(10), usageLimit: 1 }).expect(200);
      expect(res.body).toMatchObject({ code: 'DASHAIN25', value: 20, description: 'Trimmed', usageLimit: 1, redemptionCount: 1 });
    });

    it('shows the usage count and who redeemed it, without personal details', async () => {
      const list = await t.http.get(`${ADMIN}/promotions`).set(fin.auth).expect(200);
      expect(list.body.items[0]).toMatchObject({ usedCount: 1, redemptionCount: 1 });
      const res = await t.http.get(`${ADMIN}/promotions/${id}/redemptions`).set(fin.auth).expect(200);
      expect(res.body).toMatchObject({ total: 1, page: 1, pageSize: 20 });
      expect(res.body.items[0]).toMatchObject({ userId: customer.id, booking: { status: 'CONFIRMED', promoDiscountPaisa: 250_000 } });
      expect(JSON.stringify(res.body)).not.toContain(customer.email);
      await t.http.get(`${ADMIN}/promotions/nope/redemptions`).set(fin.auth).expect(404);
      await t.http.get(`${ADMIN}/promotions/${id}/redemptions`).query({ pageSize: 1000 }).set(fin.auth).expect(400);
    });
  });

  it('deactivates and reactivates a code', async () => {
    const made = await post().expect(201);
    const off = await t.http.post(`${ADMIN}/promotions/${made.body.id}/deactivate`).set(fin.auth).expect(200);
    expect(off.body.isActive).toBe(false);
    expect((await t.http.get(`${ADMIN}/promotions`).query({ isActive: 'true' }).set(fin.auth).expect(200)).body.total).toBe(0);
    expect(await t.prisma.auditLog.count({ where: { action: 'promo.deactivated', targetId: made.body.id, actorId: fin.id } })).toBe(1);
    expect((await t.http.patch(`${ADMIN}/promotions/${made.body.id}`).set(fin.auth).send({ isActive: true }).expect(200)).body.isActive).toBe(true);
    await t.http.post(`${ADMIN}/promotions/nope/deactivate`).set(fin.auth).expect(404);
  });
});
