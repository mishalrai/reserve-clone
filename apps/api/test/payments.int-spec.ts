import { PaymentsService } from '../src/payments/payments.service';
import { PaymentSimulator } from '../src/payments/simulator.service';
import { contact, key, ktmAt, seedCatalog, Catalog } from './fixtures';
import { createTestApp, resetDb, Signed, signUpCustomer, TestApp } from './helpers';

describe('payments', () => {
  let t: TestApp;
  let c: Catalog;
  let u: Signed;
  let sim: PaymentSimulator;
  let payments: PaymentsService;
  beforeAll(async () => {
    t = await createTestApp();
    sim = t.app.get(PaymentSimulator);
    payments = t.app.get(PaymentsService);
  });
  beforeEach(async () => {
    await resetDb(t);
    c = await seedCatalog(t);
    u = await signUpCustomer(t);
  });
  afterAll(() => t.close());

  /** A booking waiting for online payment; 900,000 paisa in full or 180,000 as an advance. */
  async function pendingBooking(who: Signed = u, plan: 'FULL' | 'ADVANCE' = 'FULL', vehicleId = c.car1.id) {
    const h = await t.http.post('/api/v1/bookings/holds').set(who.auth).set('Idempotency-Key', key())
      .send({ service: 'ONE_WAY', vehicleId, pickupLocationId: c.ktm.id, destinationLocationId: c.pkr.id, pickupAt: ktmAt(5).toISOString() }).expect(201);
    await t.http.post(`/api/v1/bookings/${h.body.id}/confirm`).set(who.auth).send({ ...contact, paymentMethod: 'CONNECT_IPS', paymentPlan: plan }).expect(200);
    return h.body.id as string;
  }
  const start = (who: Signed, bookingId: string, k = key()) => t.http.post('/api/v1/payments').set(who.auth).set('Idempotency-Key', k).send({ bookingId });
  const verify = (who: Signed, txnId: string) => t.http.post('/api/v1/payments/verify').set(who.auth).send({ txnId });
  /** What the customer's browser does at the gateway. */
  async function atGateway(fields: Record<string, string>, outcome: 'SUCCESS' | 'FAILED') {
    await t.http.post('/api/v1/simulator/connectipswebgw/loginpage').type('form').send(fields).expect(200);
    const res = await t.http.post('/api/v1/simulator/decide').type('form').send({ txnId: fields.TXNID, outcome }).expect(303);
    return res.headers.location as string;
  }

  it('pays in full: signed redirect, gateway approval, server-side verification, confirmed booking', async () => {
    const bookingId = await pendingBooking();
    const res = await start(u, bookingId).expect(201);
    expect(res.body.amountPaisa).toBe(900_000);
    expect(res.body.redirect).toMatchObject({ method: 'POST', fields: { TXNAMT: '900000', TXNCRNCY: 'NPR', TXNID: res.body.txnId } });
    expect(res.body.redirect.url).toMatch(/connectipswebgw\/loginpage$/);
    expect(res.body.redirect.fields.TOKEN.length).toBeGreaterThan(100);

    // Verifying before the customer has paid changes nothing.
    await t.http.post('/api/v1/simulator/connectipswebgw/loginpage').type('form').send(res.body.redirect.fields).expect(200);
    expect((await verify(u, res.body.txnId).expect(200)).body.status).toBe('INITIATED');
    expect((await t.prisma.booking.findUniqueOrThrow({ where: { id: bookingId } })).status).toBe('PENDING_PAYMENT');

    const back = await t.http.post('/api/v1/simulator/decide').type('form').send({ txnId: res.body.txnId, outcome: 'SUCCESS' }).expect(303);
    expect(back.headers.location).toBe(`http://localhost:3000/payment/connectips/success?TXNID=${res.body.txnId}`);
    const done = await verify(u, res.body.txnId).expect(200);
    expect(done.body).toMatchObject({ status: 'SUCCEEDED', bookingId, amountPaisa: 900_000 });

    const booking = await t.http.get(`/api/v1/bookings/${bookingId}`).set(u.auth).expect(200);
    expect(booking.body).toMatchObject({ status: 'CONFIRMED', payment: { paidPaisa: 900_000, balancePaisa: 0 }, holdExpiresAt: null });
    const alloc = await t.prisma.vehicleAllocation.findUniqueOrThrow({ where: { bookingId } });
    expect(alloc).toMatchObject({ active: true, expiresAt: null });
    expect(await t.prisma.auditLog.count({ where: { action: 'payment.succeeded' } })).toBe(1);
  });

  it('an advance payment confirms the booking and leaves a balance', async () => {
    const bookingId = await pendingBooking(u, 'ADVANCE');
    const res = await start(u, bookingId).expect(201);
    expect(res.body.amountPaisa).toBe(180_000);
    await atGateway(res.body.redirect.fields, 'SUCCESS');
    await verify(u, res.body.txnId).expect(200);
    const booking = await t.http.get(`/api/v1/bookings/${bookingId}`).set(u.auth).expect(200);
    expect(booking.body).toMatchObject({ status: 'CONFIRMED', payment: { paidPaisa: 180_000, balancePaisa: 720_000 } });
  });

  it('verifying the same payment many times, even at once, credits it once', async () => {
    const bookingId = await pendingBooking();
    const res = await start(u, bookingId).expect(201);
    await atGateway(res.body.redirect.fields, 'SUCCESS');
    const results = await Promise.all(Array.from({ length: 8 }, () => verify(u, res.body.txnId)));
    expect(results.every((r) => r.status === 200 && r.body.status === 'SUCCEEDED')).toBe(true);
    await payments.reverifyOpen();
    const booking = await t.prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
    expect(booking.paidPaisa).toBe(900_000);
    expect(await t.prisma.bookingEvent.count({ where: { bookingId, toStatus: 'CONFIRMED' } })).toBe(1);
    expect(await t.prisma.auditLog.count({ where: { action: 'payment.succeeded' } })).toBe(1);
  });

  it('a declined payment leaves the booking unpaid and lets the customer try again', async () => {
    const bookingId = await pendingBooking();
    const first = await start(u, bookingId).expect(201);
    const back = await atGateway(first.body.redirect.fields, 'FAILED');
    expect(back).toMatch(/\/payment\/connectips\/failure\?TXNID=/);
    expect((await verify(u, first.body.txnId).expect(200)).body.status).toBe('FAILED');
    expect((await t.prisma.booking.findUniqueOrThrow({ where: { id: bookingId } })).status).toBe('PENDING_PAYMENT');

    const second = await start(u, bookingId).expect(201);
    expect(second.body.txnId).not.toBe(first.body.txnId);
    await atGateway(second.body.redirect.fields, 'SUCCESS');
    expect((await verify(u, second.body.txnId).expect(200)).body.status).toBe('SUCCEEDED');
    expect((await t.prisma.booking.findUniqueOrThrow({ where: { id: bookingId } })).paidPaisa).toBe(900_000);
  });

  it('a forged "success" return does nothing when the bank says otherwise', async () => {
    const bookingId = await pendingBooking();
    const res = await start(u, bookingId).expect(201);
    // The customer never paid, but calls verify as if they had come back from the success page.
    expect((await verify(u, res.body.txnId).expect(200)).body.status).not.toBe('SUCCEEDED');
    await verify(u, 'TDOESNOTEXIST').expect(404);
    expect((await t.prisma.booking.findUniqueOrThrow({ where: { id: bookingId } })).paidPaisa).toBe(0);
  });

  it('refuses a payment whose bank-confirmed amount differs', async () => {
    const bookingId = await pendingBooking();
    const res = await start(u, bookingId).expect(201);
    await atGateway(res.body.redirect.fields, 'SUCCESS');
    sim.tamperAmount(res.body.txnId, 100);
    expect((await verify(u, res.body.txnId).expect(200)).body.status).toBe('FAILED');
    const booking = await t.prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
    expect(booking).toMatchObject({ status: 'PENDING_PAYMENT', paidPaisa: 0 });
  });

  it('the gateway refuses a form whose amount was altered in the browser', async () => {
    const bookingId = await pendingBooking();
    const res = await start(u, bookingId).expect(201);
    const page = await t.http.post('/api/v1/simulator/connectipswebgw/loginpage').type('form').send({ ...res.body.redirect.fields, TXNAMT: '100' }).expect(400);
    expect(page.text).toMatch(/Invalid token/);
  });

  it('the amount cannot be set by the client', async () => {
    const bookingId = await pendingBooking();
    await t.http.post('/api/v1/payments').set(u.auth).set('Idempotency-Key', key()).send({ bookingId, amountPaisa: 1 }).expect(400);
  });

  it('repeating the start request returns the same payment; a new key supersedes the old attempt', async () => {
    const bookingId = await pendingBooking();
    const k = key();
    const a = await start(u, bookingId, k).expect(201);
    const b = await start(u, bookingId, k).expect(201);
    expect(b.body.txnId).toBe(a.body.txnId);
    const c2 = await start(u, bookingId).expect(201);
    expect(c2.body.txnId).not.toBe(a.body.txnId);
    const rows = await t.prisma.payment.findMany({ where: { bookingId }, orderBy: { createdAt: 'asc' } });
    expect(rows.map((r) => r.status)).toEqual(['CANCELLED', 'INITIATED']);
  });

  it('customers cannot start, verify or see payments for someone else\'s booking', async () => {
    const other = await signUpCustomer(t);
    const bookingId = await pendingBooking();
    await start(other, bookingId).expect(404);
    const mine = await start(u, bookingId).expect(201);
    await verify(other, mine.body.txnId).expect(404);
    expect((await t.http.get(`/api/v1/payments/booking/${bookingId}`).set(other.auth).expect(200)).body).toEqual([]);
    expect((await t.http.get(`/api/v1/payments/booking/${bookingId}`).set(u.auth).expect(200)).body).toHaveLength(1);
    await t.http.post('/api/v1/payments').set('Idempotency-Key', key()).send({ bookingId }).expect(401);
  });

  it('cannot pay for a cash booking, a held booking, or after the window closed', async () => {
    const h = await t.http.post('/api/v1/bookings/holds').set(u.auth).set('Idempotency-Key', key())
      .send({ service: 'ONE_WAY', vehicleId: c.car2.id, pickupLocationId: c.ktm.id, destinationLocationId: c.pkr.id, pickupAt: ktmAt(6).toISOString() }).expect(201);
    expect((await start(u, h.body.id).expect(409)).body.code).toBe('NOT_PAYABLE');
    await t.http.post(`/api/v1/bookings/${h.body.id}/confirm`).set(u.auth).send({ ...contact, paymentMethod: 'CASH' }).expect(200);
    expect((await start(u, h.body.id).expect(409)).body.code).toBe('NOT_PAYABLE');

    const bookingId = await pendingBooking();
    await t.prisma.booking.update({ where: { id: bookingId }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    expect((await start(u, bookingId).expect(409)).body.code).toBe('HOLD_EXPIRED');
  });

  it('a customer who paid is not expired by the timer; the background job settles the payment', async () => {
    const bookingId = await pendingBooking();
    const res = await start(u, bookingId).expect(201);
    await atGateway(res.body.redirect.fields, 'SUCCESS');
    // The customer closes the browser and never returns; meanwhile the payment window runs out.
    await t.prisma.booking.update({ where: { id: bookingId }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    await t.prisma.vehicleAllocation.update({ where: { bookingId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await t.prisma.payment.updateMany({ data: { createdAt: new Date(Date.now() - 5 * 60_000) } });
    await t.jobs.runRecurring();
    const booking = await t.prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
    expect(booking).toMatchObject({ status: 'CONFIRMED', paidPaisa: 900_000 });
  });

  it('an unpaid booking is released once the window passes and the bank confirms nothing arrived', async () => {
    const bookingId = await pendingBooking();
    await start(u, bookingId).expect(201);
    await t.prisma.booking.update({ where: { id: bookingId }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    await t.prisma.payment.updateMany({ data: { createdAt: new Date(Date.now() - 40 * 60_000) } });
    await t.jobs.runRecurring(); // payment gives up
    await t.jobs.runRecurring(); // booking expires
    const booking = await t.prisma.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { allocation: true, payments: true } });
    expect(booking.status).toBe('EXPIRED');
    expect(booking.allocation!.active).toBe(false);
    expect(['FAILED', 'EXPIRED']).toContain(booking.payments[0].status);
  });

  it('a payment first reported as failed is still credited when the bank later confirms it', async () => {
    const bookingId = await pendingBooking();
    const res = await start(u, bookingId).expect(201);
    // Verification runs before the browser has even reached the bank: the bank knows nothing yet.
    expect((await verify(u, res.body.txnId).expect(200)).body.status).toBe('FAILED');
    // Then the customer pays.
    await atGateway(res.body.redirect.fields, 'SUCCESS');
    expect((await verify(u, res.body.txnId).expect(200)).body.status).toBe('SUCCEEDED');
    expect(await t.prisma.booking.findUniqueOrThrow({ where: { id: bookingId } })).toMatchObject({ status: 'CONFIRMED', paidPaisa: 900_000 });
  });

  it('the background job picks up a late success on a failed attempt without the customer returning', async () => {
    const bookingId = await pendingBooking();
    const res = await start(u, bookingId).expect(201);
    await verify(u, res.body.txnId).expect(200);
    await atGateway(res.body.redirect.fields, 'SUCCESS');
    await t.prisma.$executeRaw`UPDATE "Payment" SET "updatedAt" = timezone('UTC', now()) - interval '11 minutes'`;
    await payments.reverifyOpen();
    expect(await t.prisma.booking.findUniqueOrThrow({ where: { id: bookingId } })).toMatchObject({ status: 'CONFIRMED', paidPaisa: 900_000 });
  });

  it('money that arrives after the booking was cancelled is recorded and queued for a full refund', async () => {
    const bookingId = await pendingBooking();
    const res = await start(u, bookingId).expect(201);
    await t.http.post('/api/v1/simulator/connectipswebgw/loginpage').type('form').send(res.body.redirect.fields).expect(200);
    await t.http.post(`/api/v1/bookings/${bookingId}/cancel`).set(u.auth).send({ reason: 'Changed my mind' }).expect(200);
    // The bank page was still open; the customer approves after cancelling.
    await t.http.post('/api/v1/simulator/decide').type('form').send({ txnId: res.body.txnId, outcome: 'SUCCESS' }).expect(303);
    expect((await verify(u, res.body.txnId).expect(200)).body.status).toBe('SUCCEEDED');
    const booking = await t.prisma.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { refunds: true } });
    // Not owed, so not credited to the booking; queued to go back in full.
    expect(booking).toMatchObject({ status: 'CANCELLED', paidPaisa: 0 });
    expect(booking.refunds).toEqual([expect.objectContaining({ amountPaisa: 900_000, status: 'REQUESTED', surplus: true })]);
  });

  it('when two attempts both succeed, one pays the booking and the other is refunded in full', async () => {
    const bookingId = await pendingBooking();
    const first = await start(u, bookingId).expect(201);
    await t.http.post('/api/v1/simulator/connectipswebgw/loginpage').type('form').send(first.body.redirect.fields).expect(200);
    const second = await start(u, bookingId).expect(201); // supersedes the first, whose bank page is still open
    await atGateway(second.body.redirect.fields, 'SUCCESS');
    await t.http.post('/api/v1/simulator/decide').type('form').send({ txnId: first.body.txnId, outcome: 'SUCCESS' }).expect(303);
    await verify(u, second.body.txnId).expect(200);
    await verify(u, first.body.txnId).expect(200);

    const booking = await t.prisma.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { refunds: true, payments: true } });
    expect(booking).toMatchObject({ status: 'CONFIRMED', paidPaisa: 900_000 });
    expect(booking.payments.filter((p) => p.status === 'SUCCEEDED')).toHaveLength(2);
    expect(booking.refunds).toEqual([expect.objectContaining({ amountPaisa: 900_000, surplus: true, status: 'REQUESTED' })]);

    // Cancelling afterwards refunds 90% of what was credited, not of both payments.
    const cancelled = await t.http.post(`/api/v1/bookings/${bookingId}/cancel`).set(u.auth).send({ reason: 'Plans changed' }).expect(200);
    expect(cancelled.body.refunds.map((r: any) => r.amountPaisa).sort()).toEqual([810_000, 900_000]);
  });

  it('a repeated start request gets no new form once the attempt or the booking is closed', async () => {
    const bookingId = await pendingBooking();
    const k = key();
    const first = await start(u, bookingId, k).expect(201);
    await atGateway(first.body.redirect.fields, 'FAILED');
    await verify(u, first.body.txnId).expect(200);
    expect((await start(u, bookingId, k).expect(409)).body.code).toBe('PAYMENT_CLOSED');
    await t.http.post(`/api/v1/bookings/${bookingId}/cancel`).set(u.auth).send({ reason: 'Changed my mind' }).expect(200);
    expect((await start(u, bookingId, k).expect(409)).body.code).toBe('NOT_PAYABLE');
  });

  it('limits payment attempts per booking', async () => {
    const bookingId = await pendingBooking();
    for (let i = 0; i < 5; i++) await start(u, bookingId).expect(201);
    expect((await start(u, bookingId).expect(409)).body.code).toBe('TOO_MANY_ATTEMPTS');
  });

  it('cancelling a paid booking raises the refund the policy allows', async () => {
    const bookingId = await pendingBooking();
    const res = await start(u, bookingId).expect(201);
    await atGateway(res.body.redirect.fields, 'SUCCESS');
    await verify(u, res.body.txnId).expect(200);
    const cancelled = await t.http.post(`/api/v1/bookings/${bookingId}/cancel`).set(u.auth).send({ reason: 'Plans changed' }).expect(200);
    // Five days ahead: 90% back.
    expect(cancelled.body.refunds).toEqual([expect.objectContaining({ amountPaisa: 810_000, status: 'REQUESTED' })]);
    const refund = await t.prisma.refund.findFirstOrThrow({ where: { bookingId } });
    expect(refund.paymentId).not.toBeNull();
  });

  it('the simulator page escapes what it prints and cannot be decided twice', async () => {
    const bookingId = await pendingBooking();
    const res = await start(u, bookingId).expect(201);
    const page = await t.http.post('/api/v1/simulator/connectipswebgw/loginpage').type('form').send(res.body.redirect.fields).expect(200);
    expect(page.headers['content-security-policy']).toMatch(/default-src 'none'/);
    await t.http.post('/api/v1/simulator/decide').type('form').send({ txnId: res.body.txnId, outcome: 'FAILED' }).expect(303);
    await t.http.post('/api/v1/simulator/decide').type('form').send({ txnId: res.body.txnId, outcome: 'SUCCESS' }).expect(409);
    const bad = await t.http.post('/api/v1/simulator/connectipswebgw/loginpage').type('form').send({ MERCHANTID: '<script>alert(1)</script>' }).expect(400);
    expect(bad.text).not.toMatch(/<script>alert/);
  });
});
