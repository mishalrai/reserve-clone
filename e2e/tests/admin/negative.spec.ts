import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { bookWithCash, fleetScene, fleetTrip, ktmDay, ops, rowWith, searchTable, toast } from '../../support/admin';
import { Api } from '../../support/api';
import { auditActions, bookingById, query, revokeSessionsOfUser } from '../../support/db';
import { expect, test } from '../../support/fixtures';
import { createStaff, openAdminAs, staffApi, staffToken } from '../../support/staff';
import { ktmTime } from '../../support/time';
import { chooseOption, rupees, selectOptionOf } from '../../support/ui';

/** Requests the page sends to an admin endpoint whose path ends with `suffix`. */
function watch(page: Page, method: string, suffix: string): string[] {
  const seen: string[] = [];
  page.on('request', (r) => {
    if (r.method() === method && new URL(r.url()).pathname.endsWith(suffix)) seen.push(r.url());
  });
  return seen;
}

test('session expiry mid-use: the next action sends staff to sign-in and no data stays on screen', async ({ page, newCustomer }) => {
  const scene = await fleetScene();
  const booking = await bookWithCash(await newCustomer('expiry'), scene.vehicle.id, await fleetTrip(ktmTime(20, 9, 0)));
  await scene.api.dispose();
  const staff = await createStaff('OPERATIONS_MANAGER');
  const token = await staffToken(staff);

  await openAdminAs(page, staff, '/admin/bookings');
  await searchTable(page, 'bookings-search', booking.reference);
  await expect(rowWith(page, 'bookings-table', booking.reference)).toHaveCount(1);

  // The session is ended on the server (an administrator suspends the account, or it times out).
  await revokeSessionsOfUser(staff.id);

  // The next thing they do: change a filter.
  // Clicked directly: the page leaves for sign-in, so the select is not there to be checked afterwards.
  await (await selectOptionOf(page.getByTestId('bookings-status'), 'PENDING_CONFIRMATION')).click();
  await expect(page).toHaveURL(/\/admin\/sign-in\?next=%2Fadmin%2Fbookings$/);
  await expect(page.getByTestId('admin-sign-in')).toBeVisible();
  // Nothing of the admin area is left behind.
  await expect(page.getByTestId('admin-topbar')).toHaveCount(0);
  await expect(page.getByTestId('bookings-table')).toHaveCount(0);
  await expect(page.getByText(booking.reference)).toHaveCount(0);

  // Reloading, or going straight to another admin page, shows no data either.
  await page.reload();
  await expect(page.getByTestId('admin-sign-in')).toBeVisible();
  await expect(page.getByText(booking.reference)).toHaveCount(0);
  await page.goto(`/admin/bookings/${booking.id}`);
  await expect(page.getByTestId('admin-sign-in')).toBeVisible();
  await expect(page.getByTestId('booking-detail')).toHaveCount(0);

  // And an access token issued before the session ended is no longer honoured by the API.
  const api = await Api.as({ token });
  expect((await api.raw('GET', '/admin/bookings')).status()).toBe(401);
  await api.dispose();
});

test('double-clicking approve acts once', async ({ page, newCustomer }) => {
  const scene = await fleetScene();
  const booking = await bookWithCash(await newCustomer('dblapprove'), scene.vehicle.id, await fleetTrip(ktmTime(20, 9, 0)));
  await scene.api.dispose();
  const staff = await createStaff('OPERATIONS_MANAGER');
  await openAdminAs(page, staff, `/admin/bookings/${booking.id}`);
  const approvals = watch(page, 'POST', `/admin/bookings/${booking.id}/approve`);
  const detail = page.getByTestId('booking-detail');
  await expect(detail).toHaveAttribute('data-status', 'PENDING_CONFIRMATION');

  // An impatient double-click on the button itself approves nothing: the action waits behind a
  // confirmation. (As built, the second click lands on the backdrop of the dialog the first one
  // opened and closes it again, so the dialog is opened afresh below.)
  await detail.getByTestId('booking-approve').dblclick();
  await expect(detail.getByTestId('booking-approve')).toBeVisible();
  expect(approvals).toHaveLength(0);
  expect((await bookingById(booking.id))!.status).toBe('PENDING_CONFIRMATION');
  if ((await page.getByTestId('booking-approve-dialog').count()) === 0) await detail.getByTestId('booking-approve').click();
  await expect(page.getByTestId('booking-approve-dialog')).toHaveCount(1);

  // And a double-click on the confirmation sends one approval.
  await page.getByTestId('booking-approve-yes').dblclick();

  await expect(detail).toHaveAttribute('data-status', 'CONFIRMED');
  await expect(page.getByTestId('booking-approve-dialog')).toHaveCount(0);
  await expect(page.getByTestId('action-error')).toHaveCount(0);
  await expect(page.getByTestId('toast').filter({ hasText: 'Booking approved.' })).toHaveCount(1);
  expect(approvals).toHaveLength(1);
  expect(await auditActions({ targetId: booking.id })).toEqual(['booking.approved']);
  const events = await query<{ n: string }>(`SELECT count(*)::text AS n FROM "BookingEvent" WHERE "bookingId" = $1 AND "toStatus" = 'CONFIRMED'`, [booking.id]);
  expect(events[0]!.n).toBe('1');

  // A second approval that does reach the server (another tab, a replayed request) is refused, not repeated.
  const api = await staffApi(staff);
  const again = await api.raw('POST', `/admin/bookings/${booking.id}/approve`);
  expect(again.status()).toBe(409);
  expect((await again.json()) as { code: string }).toMatchObject({ code: 'INVALID_TRANSITION' });
  await api.dispose();
});

test('cash: an amount over the balance is refused, and a repeated submission is recorded once', async ({ page, newCustomer }) => {
  const scene = await fleetScene({ farePaisa: 300_000 });
  const booking = await bookWithCash(await newCustomer('overcash'), scene.vehicle.id, await fleetTrip(ktmTime(20, 9, 0)));
  await ops.approve(scene.api, booking.id);
  await scene.api.dispose();
  const staff = await createStaff('OPERATIONS_MANAGER');
  await openAdminAs(page, staff, `/admin/bookings/${booking.id}`);
  const detail = page.getByTestId('booking-detail');
  const sent = watch(page, 'POST', `/admin/bookings/${booking.id}/cash`);

  await test.step('the form refuses nothing, nonsense and more than is owed', async () => {
    await detail.getByTestId('booking-cash').click();
    const dialog = page.getByTestId('booking-cash-dialog');
    for (const [typed, message] of [
      ['0', 'The amount must be more than zero'],
      ['12abc', 'The amount must be an amount in rupees, e.g. 1500 or 1500.50'],
      ['3000.01', `Only ${rupees(300_000)} is outstanding on this booking`],
      ['99999', `Only ${rupees(300_000)} is outstanding on this booking`],
    ] as const) {
      await dialog.getByTestId('booking-cash-amount').fill(typed);
      await dialog.getByTestId('booking-cash-submit').click();
      await expect(dialog.getByText(message), typed).toBeVisible();
    }
    expect(sent).toHaveLength(0);
    await dialog.getByTestId('booking-cash-cancel').click();
    await expect(detail.getByTestId('booking-paid')).toHaveText(rupees(0));
  });

  const api = await staffApi(staff);
  await test.step('the API refuses an over-balance amount for a client that skips the form', async () => {
    const over = await api.raw('POST', `/admin/bookings/${booking.id}/cash`, { amountPaisa: 300_001 }, { 'Idempotency-Key': randomUUID() });
    expect(over.status()).toBe(400);
    expect(((await over.json()) as { message: string }).message).toBe('Only Rs. 3000.00 is outstanding on this booking');
    for (const amountPaisa of [0, -500, 1000.5]) {
      const bad = await api.raw('POST', `/admin/bookings/${booking.id}/cash`, { amountPaisa }, { 'Idempotency-Key': randomUUID() });
      expect(bad.status(), String(amountPaisa)).toBe(400);
    }
    const keyless = await api.raw('POST', `/admin/bookings/${booking.id}/cash`, { amountPaisa: 1000 });
    expect(keyless.status()).toBe(400);
    expect((await bookingById(booking.id))!.paidPaisa).toBe(0);
  });

  await test.step('a part payment is taken; the limit is then what remains', async () => {
    await detail.getByTestId('booking-cash').click();
    const dialog = page.getByTestId('booking-cash-dialog');
    await dialog.getByTestId('booking-cash-amount').fill('1200');
    // A double-click on "Record cash" records it once.
    await dialog.getByTestId('booking-cash-submit').dblclick();
    await expect(toast(page)).toHaveText(/Cash recorded\./);
    await expect(detail.getByTestId('booking-paid')).toHaveText(rupees(120_000));
    await expect(detail.getByTestId('booking-balance')).toHaveText(rupees(180_000));
    expect(sent).toHaveLength(1);
    await expect(detail.getByTestId('booking-payments-row')).toHaveCount(1);

    const over = await api.raw('POST', `/admin/bookings/${booking.id}/cash`, { amountPaisa: 180_001 }, { 'Idempotency-Key': randomUUID() });
    expect(over.status()).toBe(400);
    expect(((await over.json()) as { message: string }).message).toBe('Only Rs. 1800.00 is outstanding on this booking');
  });

  await test.step('the same request sent twice (a retry after a dropped connection) is one payment', async () => {
    const key = randomUUID();
    const first = await api.raw('POST', `/admin/bookings/${booking.id}/cash`, { amountPaisa: 50_000 }, { 'Idempotency-Key': key });
    const replay = await api.raw('POST', `/admin/bookings/${booking.id}/cash`, { amountPaisa: 50_000 }, { 'Idempotency-Key': key });
    expect([first.status(), replay.status()]).toEqual([200, 200]);
    expect((await bookingById(booking.id))!.paidPaisa).toBe(170_000);
    const payments = await query<{ n: string }>(`SELECT count(*)::text AS n FROM "Payment" WHERE "bookingId" = $1`, [booking.id]);
    expect(payments[0]!.n).toBe('2');
  });
  await api.dispose();
});

test('the CSV download carries the session in a header: no token appears in any address', async ({ page }) => {
  const staff = await createStaff('FINANCE_MANAGER');
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  await openAdminAs(page, staff, '/admin/reports');
  const day = ktmDay(new Date());
  await page.getByTestId('report-from').fill(day);
  await page.getByTestId('report-to').fill(day);
  await page.getByTestId('report-pick-vehicle-utilisation').click();

  const [download, request, response] = await Promise.all([
    page.waitForEvent('download'),
    page.waitForRequest((r) => r.url().includes('format=csv')),
    page.waitForResponse((r) => r.url().includes('format=csv')),
    page.getByTestId('report-csv').click(),
  ]);
  const url = new URL(request.url());
  expect(url.pathname).toBe('/api/v1/admin/reports/vehicle-utilisation');
  expect(Object.fromEntries(url.searchParams)).toEqual({ from: day, to: day, format: 'csv' });
  const bearer = (await request.headerValue('authorization'))!;
  expect(bearer).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
  const jwt = bearer.slice(7);

  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('text/csv');
  expect(response.headers()['content-disposition']).toBe(`attachment; filename="vehicle-utilisation_${day}_${day}.csv"`);
  expect(response.headers()['cache-control']).toContain('no-store');
  // The file is handed to the browser from memory, not by navigating to an address that would need a token in it.
  expect(download.url()).toMatch(/^blob:/);
  expect(download.suggestedFilename()).toBe(`vehicle-utilisation_${day}_${day}.csv`);

  // No address this page ever requested contains the token, or anything shaped like one.
  for (const u of urls) {
    expect(u, u).not.toContain(jwt);
    expect(u, u).not.toMatch(/[?&#](access_?token|token|jwt|auth|authorization)=/i);
  }
  expect(page.url()).not.toContain(jwt);

  // Without the header the same address gives nothing away.
  const bare = await fetch(request.url());
  expect(bare.status).toBe(401);
  // An impossible range is refused on the form before any download is attempted.
  await page.getByTestId('report-to').fill(ktmDay(ktmTime(-3)));
  await page.getByTestId('report-csv').click();
  await expect(page.getByTestId('report-range-error')).toHaveText('The range must end on or after the day it starts');
});

test('staff cannot record cash on, or reconcile a payment for, their own booking', async ({ page }) => {
  const scene = await fleetScene({ farePaisa: 280_000 });
  // A member of staff books a trip for themselves, as any customer would.
  const self = await createStaff('ADMIN');
  const token = await staffToken(self);
  const booking = await bookWithCash({ token }, scene.vehicle.id, await fleetTrip(ktmTime(20, 9, 0)));
  expect((await query<{ userId: string }>(`SELECT "userId" FROM "Booking" WHERE "id" = $1`, [booking.id]))[0]!.userId).toBe(self.id);

  await openAdminAs(page, self, `/admin/bookings/${booking.id}`);
  const detail = page.getByTestId('booking-detail');

  await test.step('recording cash on their own booking is refused', async () => {
    await detail.getByTestId('booking-cash').click();
    const dialog = page.getByTestId('booking-cash-dialog');
    await dialog.getByTestId('booking-cash-submit').click();
    await expect(dialog.getByTestId('action-error')).toHaveText('You cannot record a payment on your own booking');
    await dialog.getByTestId('booking-cash-cancel').click();
    await expect(detail.getByTestId('booking-paid')).toHaveText(rupees(0));
    expect((await bookingById(booking.id))!.paidPaisa).toBe(0);
  });

  // A colleague takes the cash instead.
  await ops.cash(scene.api, booking.id, 280_000);
  await scene.api.dispose();

  await test.step('reconciling the payment for their own booking is refused, though they did not record it', async () => {
    await page.goto('/admin/finance/payments');
    await chooseOption(page.getByTestId('payments-method'), 'CASH');
    await chooseOption(page.getByTestId('payments-reconciled'), 'false');
    const row = rowWith(page, 'payments-table', booking.reference);
    await expect(row).toHaveCount(1);
    await row.getByTestId('payment-reconcile').click();
    const dialog = page.getByTestId('payment-reconcile-dialog');
    await dialog.getByTestId('payment-reconcile-yes').click();
    await expect(dialog.getByTestId('action-error')).toHaveText('You cannot reconcile a payment on your own booking');
    await dialog.getByTestId('payment-reconcile-cancel').click();
    const [payment] = await query<{ reconciledAt: Date | null }>(`SELECT "reconciledAt" FROM "Payment" WHERE "bookingId" = $1`, [booking.id]);
    expect(payment!.reconciledAt).toBeNull();
  });

  await test.step('the API gives the same answers, with the separation-of-duties code', async () => {
    const api = await Api.as({ token: await staffToken(self) });
    const [payment] = await query<{ id: string }>(`SELECT "id" FROM "Payment" WHERE "bookingId" = $1`, [booking.id]);
    const reconcile = await api.raw('POST', `/admin/payments/${payment!.id}/reconcile`);
    expect(reconcile.status()).toBe(403);
    expect((await reconcile.json()) as { code: string }).toMatchObject({ code: 'SEPARATION_OF_DUTIES' });
    await api.dispose();
  });
});
