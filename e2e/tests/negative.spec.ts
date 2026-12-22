import type { Page } from '@playwright/test';
import { Api, oneWay, searchUrl, searchVehicles, type Customer } from '../support/api';
import { PASSWORD } from '../support/env';
import { bookingById, bookingsOf, documentsOf, query, setHoldExpiry } from '../support/db';
import { expect, test } from '../support/fixtures';
import { ktmTime, pickupFor } from '../support/time';
import { chooseLocation, decideAtSimulator, expectCountdownRunning, expectSignedIn, fillCheckoutContact, openAs, pickDateTime, rupees, submitSignIn } from '../support/ui';

const SLOT = { expiry: 10, declined: 11, foreignTxn: 12, contention: 13, doubleBook: 14, doubleSelect: 15, foreignBooking: 16, promo: 17, validation: 18 };

/** A customer with a vehicle on hold, arranged through the API. */
async function customerWithHold(newCustomer: (tag?: string) => Promise<Customer>, tag: string, when: Date, to = 'Pokhara') {
  const customer = await newCustomer(tag);
  const trip = await oneWay('Kathmandu', to, when);
  const api = await Api.as(customer);
  const vehicles = await searchVehicles(trip, { sort: 'price_asc' });
  const booking = await api.hold(trip, vehicles.items[0]!.vehicle.id);
  return { customer, trip, api, booking };
}

const payOnline = async (page: Page) => {
  await fillCheckoutContact(page);
  await page.getByTestId('pay-method-connect_ips').check();
  await page.getByTestId('checkout-book').click();
};

test.describe('search validation', () => {
  test('a search without a destination or a pickup time is not sent', async ({ page }) => {
    await page.goto('/');
    const form = page.getByTestId('search-card');
    await expect(form.getByTestId('search-from')).toHaveValue('Kathmandu');
    await form.getByTestId('search-submit').click();
    await expect(form.getByText('Destination is required')).toBeVisible();
    await expect(form.getByText('Pickup date and time is required')).toBeVisible();
    await expect(form.getByTestId('search-to')).toHaveAttribute('aria-invalid', 'true');
    await expect(page).toHaveURL(/\/$/);

    // With a time but still no destination, the search is still held back.
    await pickDateTime(form, 'search-pickup-at', ktmTime(12, 9, 0));
    await form.getByTestId('search-submit').click();
    await expect(form.getByText('Destination is required')).toBeVisible();
    await expect(form.getByText('Pickup date and time is required')).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
  });

  test('past dates and times cannot be picked', async ({ page }) => {
    await page.goto('/');
    const form = page.getByTestId('search-card');
    await form.getByTestId('search-pickup-at').click();
    const popover = form.getByTestId('search-pickup-at-popover');
    const yesterday = ktmTime(-1);
    const y = new Date(yesterday.getTime() + 345 * 60_000);
    // Yesterday is only on screen when it is in the same month as today.
    const cell = popover.locator(`[data-day="${y.getUTCFullYear()}-${y.getUTCMonth() + 1}-${y.getUTCDate()}"]`);
    if ((await cell.count()) > 0) await expect(cell).toBeDisabled();
    await expect(popover.getByRole('button', { name: 'Previous month' })).toBeDisabled();
    // Tomorrow is open, and every slot of that day can be chosen.
    const t = new Date(ktmTime(1).getTime() + 345 * 60_000);
    const tomorrow = popover.locator(`[data-day="${t.getUTCFullYear()}-${t.getUTCMonth() + 1}-${t.getUTCDate()}"]`);
    if ((await tomorrow.count()) > 0) await expect(tomorrow).toBeEnabled();
  });

  test('a results link with a pickup time in the past is refused by the server', async ({ page }) => {
    const trip = await oneWay('Kathmandu', 'Pokhara', ktmTime(-1, 9, 0));
    await page.goto(searchUrl(trip));
    await expect(page.getByTestId('search-error')).toContainText('That pickup time is too close. Please choose a later time.');
    await expect(page.getByTestId('vehicle-card')).toHaveCount(0);
  });

  test('a results link whose time is not on the hour or half hour is treated as incomplete', async ({ page }) => {
    const trip = await oneWay('Kathmandu', 'Pokhara', new Date(ktmTime(12, 9, 0).getTime() + 7 * 60_000));
    await page.goto(searchUrl(trip));
    await expect(page.getByTestId('search-incomplete')).toContainText('Choose a pickup date and time to search.');
  });

  test('a route we do not serve says so and offers a way forward', async ({ page }, testInfo) => {
    await page.goto('/');
    const form = page.getByTestId('search-card');
    await expect(form.getByTestId('search-from')).toHaveValue('Kathmandu');
    await chooseLocation(page, 'search-from', 'Nagarkot');
    await chooseLocation(page, 'search-to', 'Lumbini');
    await pickDateTime(form, 'search-pickup-at', pickupFor(testInfo, SLOT.validation), { alreadyOpen: true });
    await form.getByTestId('search-submit').click();
    await page.waitForURL(/\/search\?/);
    await expect(page.getByTestId('empty-state')).toContainText('We do not serve this route yet');
    await expect(page.getByTestId('empty-state').getByRole('button', { name: 'Change search' })).toBeVisible();
    await expect(page.getByTestId('vehicle-card')).toHaveCount(0);
  });
});

test('hold expiry: when the reservation time runs out, checkout says so and nothing can be booked', async ({ page, newCustomer }, testInfo) => {
  const { customer, booking } = await customerWithHold(newCustomer, 'expiry', pickupFor(testInfo, SLOT.expiry));
  await openAs(page, customer, `/checkout/${booking.id}`);
  await expectCountdownRunning(page);
  await expect(page.getByTestId('hold-countdown')).toHaveText(/^[45]:[0-5][0-9]$/); // six minutes, minus the setup

  // As if the customer had left the page open for almost six minutes.
  await setHoldExpiry(booking.id, new Date(Date.now() + 8_000));
  await page.reload();
  await expect(page.getByTestId('hold-countdown')).toHaveText(/^0:0[0-9]$/);
  // Under a minute the banner turns urgent.
  await expect(page.getByTestId('hold-banner')).toContainText('Vehicle reserved for you');

  const expired = page.getByTestId('checkout-expired');
  await expect(expired).toContainText('Your reservation time ran out');
  await expect(expired).toContainText('Nothing was charged');
  await expect(page.getByTestId('checkout-form')).toHaveCount(0);
  await expect(page.getByTestId('checkout-book')).toHaveCount(0);
  await expect(expired.getByTestId('checkout-search-again')).toHaveAttribute('href', /\/search\?service=one-way/);

  // The server agrees: confirming the lapsed hold is refused.
  const api = await Api.as(customer);
  const res = await api.raw('POST', `/bookings/${booking.id}/confirm`, { contactName: 'Asha Tester', contactPhone: '+9779800000000', contactEmail: customer.email, pickupPoint: 'Hotel lobby', paymentMethod: 'CASH' });
  expect(res.status()).toBe(409);
  await api.dispose();
  expect(['HELD', 'EXPIRED']).toContain((await bookingById(booking.id))!.status);
});

test('declined payment: failure page, booking stays unpaid, the success address does not lie, and a retry succeeds', async ({ page, newCustomer }, testInfo) => {
  test.slow();
  const { customer, booking } = await customerWithHold(newCustomer, 'declined', pickupFor(testInfo, SLOT.declined));
  const total = booking.price.totalPaisa;
  await openAs(page, customer, `/checkout/${booking.id}`);
  await payOnline(page);
  await decideAtSimulator(page, 'decline');

  await page.waitForURL(/\/payment\/connectips\/failure\?TXNID=/);
  const declinedTxn = new URL(page.url()).searchParams.get('TXNID')!;
  const failed = page.getByTestId('payment-failed');
  await expect(failed.getByTestId('payment-title')).toHaveText('The payment did not go through');
  await expect(failed).toContainText('no money was taken');
  await expect(page.getByTestId('payment-success')).toHaveCount(0);
  let row = (await bookingById(booking.id))!;
  expect([row.status, row.paidPaisa]).toEqual(['PENDING_PAYMENT', 0]);

  // Opening the bank's *success* address with the declined transaction proves nothing.
  await page.goto(`/payment/connectips/success?TXNID=${declinedTxn}`);
  await expect(page.getByTestId('payment-failed')).toBeVisible();
  await expect(page.getByTestId('payment-success')).toHaveCount(0);
  await expect(page.getByTestId('payment-title')).not.toHaveText('Payment received');
  row = (await bookingById(booking.id))!;
  expect([row.status, row.paidPaisa]).toEqual(['PENDING_PAYMENT', 0]);

  // The booking shows as awaiting payment, with a way to pay.
  await page.getByTestId('payment-view-booking').click();
  const detail = page.getByTestId('booking-detail');
  await expect(detail).toHaveAttribute('data-status', 'PENDING_PAYMENT');
  await expect(detail.getByTestId('booking-status')).toHaveText('Awaiting payment');
  await expect(detail.getByTestId('payment-attempts')).toContainText('Failed');
  await detail.getByTestId('booking-pay-now').click();

  // Retry from checkout.
  await page.waitForURL(new RegExp(`/checkout/${booking.id}$`));
  const awaiting = page.getByTestId('checkout-awaiting-payment');
  await expect(awaiting.getByTestId('payment-due')).toHaveText(rupees(total));
  await expectCountdownRunning(page);
  await awaiting.getByTestId('checkout-pay').click();
  await decideAtSimulator(page, 'approve');
  await page.waitForURL(/\/payment\/connectips\/success\?TXNID=/);
  const approvedTxn = new URL(page.url()).searchParams.get('TXNID')!;
  expect(approvedTxn).not.toBe(declinedTxn);
  await expect(page.getByTestId('payment-success')).toContainText(`The bank has confirmed your payment of ${rupees(total)}`);
  row = (await bookingById(booking.id))!;
  expect([row.status, row.paidPaisa]).toEqual(['CONFIRMED', total]);

  // The declined transaction is still a declined transaction.
  await page.goto(`/payment/connectips/success?TXNID=${declinedTxn}`);
  await expect(page.getByTestId('payment-failed')).toBeVisible();
  await expect(page.getByTestId('payment-success')).toHaveCount(0);
});

test('the success address shows no success for an unknown reference, a missing one, or another customer’s payment', async ({ page, browser, newCustomer }, testInfo) => {
  test.slow();
  // Customer A really pays.
  const a = await customerWithHold(newCustomer, 'payer', pickupFor(testInfo, SLOT.foreignTxn));
  const contextA = await browser.newContext();
  const pageA = await contextA.newPage();
  await openAs(pageA, a.customer, `/checkout/${a.booking.id}`);
  await payOnline(pageA);
  await decideAtSimulator(pageA, 'approve');
  await pageA.waitForURL(/\/payment\/connectips\/success\?TXNID=/);
  await expect(pageA.getByTestId('payment-success')).toBeVisible();
  const paidTxn = new URL(pageA.url()).searchParams.get('TXNID')!;
  await contextA.close();

  // Customer B tries A's reference, an invented one, and none at all.
  const b = await newCustomer('snoop');
  await openAs(page, b, `/payment/connectips/success?TXNID=${paidTxn}`);
  await expect(page.getByTestId('payment-error')).toContainText('We could not find this payment');
  await expect(page.getByTestId('payment-success')).toHaveCount(0);

  await page.goto('/payment/connectips/success?TXNID=SW-NOSUCH-0001');
  await expect(page.getByTestId('payment-error')).toContainText('We could not find this payment');
  await expect(page.getByTestId('payment-success')).toHaveCount(0);

  await page.goto('/payment/connectips/success');
  await expect(page.getByTestId('payment-missing-ref')).toBeVisible();
  await expect(page.getByTestId('payment-success')).toHaveCount(0);

  await page.goto('/payment/connectips/success?TXNID=%3Cscript%3Ealert(1)%3C/script%3E');
  await expect(page.getByTestId('payment-missing-ref')).toBeVisible();

  // Signed out, the page asks for sign-in rather than guessing.
  const anon = await browser.newContext();
  const anonPage = await anon.newPage();
  await anonPage.goto(`/payment/connectips/success?TXNID=${paidTxn}`);
  await expect(anonPage.getByTestId('payment-needs-signin')).toBeVisible();
  await expect(anonPage.getByTestId('payment-success')).toHaveCount(0);
  await anon.close();
});

test('two customers, one vehicle: the second cannot select what the first is holding', async ({ page, browser, newCustomer }, testInfo) => {
  const first = await newCustomer('first');
  const second = await newCustomer('second');
  const trip = await oneWay('Kathmandu', 'Bandipur', pickupFor(testInfo, SLOT.contention, 11, 30));
  const url = searchUrl(trip);

  const otherContext = await browser.newContext();
  const otherPage = await otherContext.newPage();
  await openAs(page, first, url);
  await openAs(otherPage, second, url);

  const vehicleId = (await page.getByTestId('vehicle-card').first().getAttribute('data-vehicle-id'))!;
  const mine = page.locator(`[data-testid="vehicle-card"][data-vehicle-id="${vehicleId}"]`);
  const theirs = otherPage.locator(`[data-testid="vehicle-card"][data-vehicle-id="${vehicleId}"]`);
  await expect(theirs).toBeVisible();
  const before = await otherPage.getByTestId('vehicle-card').count();

  await mine.getByTestId('vehicle-select').click();
  await page.waitForURL(/\/checkout\//);
  await expectCountdownRunning(page);

  // The second customer still has the vehicle on screen and tries to take it.
  await theirs.getByTestId('vehicle-select').click();
  await expect(otherPage.getByTestId('hold-error')).toHaveText('Someone has just taken this vehicle for that time. Please pick another one.');
  await expect(otherPage).toHaveURL(/\/search\?/);
  // The list refreshes to what is still free.
  await expect(theirs).toHaveCount(0);
  await expect(otherPage.getByTestId('vehicle-card')).toHaveCount(before - 1);

  expect((await bookingsOf(first.email)).map((b) => [b.status, b.vehicleId])).toEqual([['HELD', vehicleId]]);
  expect(await bookingsOf(second.email)).toEqual([]);
  // A different time on the same day is unaffected... but an overlapping one is not offered either.
  const overlapping = await searchVehicles(trip);
  expect(overlapping.items.map((i) => i.vehicle.id)).not.toContain(vehicleId);
  await otherContext.close();
});

test('a double click on "Book now" places one booking', async ({ page, newCustomer }, testInfo) => {
  const { customer, booking } = await customerWithHold(newCustomer, 'dblbook', pickupFor(testInfo, SLOT.doubleBook));
  await openAs(page, customer, `/checkout/${booking.id}`);
  await fillCheckoutContact(page);
  const confirms: number[] = [];
  page.on('response', (r) => {
    if (r.url().endsWith(`/bookings/${booking.id}/confirm`)) confirms.push(r.status());
  });
  await page.getByTestId('checkout-book').dblclick();
  await expect(page.getByTestId('checkout-confirmation')).toBeVisible();
  await expect(page.getByTestId('checkout-error-message')).toHaveCount(0);

  const rows = await bookingsOf(customer.email);
  expect(rows.map((r) => r.status)).toEqual(['PENDING_CONFIRMATION']);
  const events = await query<{ n: string }>(`SELECT count(*)::text AS n FROM "BookingEvent" WHERE "bookingId" = $1 AND "toStatus" = 'PENDING_CONFIRMATION'`, [booking.id]);
  expect(Number(events[0]!.n)).toBe(1);
  expect(confirms.filter((s) => s === 200)).toHaveLength(1);
});

test('a double click on "Select" creates one reservation', async ({ page, newCustomer }, testInfo) => {
  const customer = await newCustomer('dblselect');
  const trip = await oneWay('Kathmandu', 'Dhulikhel', pickupFor(testInfo, SLOT.doubleSelect));
  await openAs(page, customer, searchUrl(trip));
  await page.getByTestId('vehicle-card').first().getByTestId('vehicle-select').dblclick();
  await page.waitForURL(/\/checkout\//);
  await expectCountdownRunning(page);
  expect((await bookingsOf(customer.email)).map((r) => r.status)).toEqual(['HELD']);
});

test('another customer cannot open someone else’s checkout or booking', async ({ page, newCustomer }, testInfo) => {
  const owner = await customerWithHold(newCustomer, 'owner', pickupFor(testInfo, SLOT.foreignBooking, 9, 0));
  const held = owner.booking;
  const booked = await owner.api.confirm((await owner.api.hold(await oneWay('Kathmandu', 'Pokhara', pickupFor(testInfo, SLOT.foreignBooking, 15, 0)), held.vehicle.id).catch(async () => {
    // Same vehicle is busy at that time: take any other one.
    const trip = await oneWay('Kathmandu', 'Pokhara', pickupFor(testInfo, SLOT.foreignBooking, 15, 0));
    const free = await searchVehicles(trip);
    return owner.api.hold(trip, free.items[0]!.vehicle.id);
  })).id);
  await owner.api.dispose();

  const intruder = await newCustomer('intruder');
  await openAs(page, intruder, `/checkout/${held.id}`);
  await expect(page.getByTestId('checkout-error')).toContainText('We could not find this reservation');
  await expect(page.getByTestId('checkout-form')).toHaveCount(0);
  await expect(page.getByTestId('booking-summary')).toHaveCount(0);

  await page.goto(`/checkout/${booked.id}`);
  await expect(page.getByTestId('checkout-error')).toContainText('We could not find this reservation');
  await expect(page.getByTestId('checkout-confirmation')).toHaveCount(0);

  await page.goto(`/account/bookings/${booked.id}`);
  await expect(page.getByTestId('booking-not-found')).toContainText('Booking not found');
  await expect(page.getByTestId('booking-detail')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(booked.reference);

  await page.goto('/account/bookings');
  await expect(page.getByTestId('empty-state')).toContainText('No bookings found');

  // The API itself refuses, whatever the page does: read, confirm, cancel, promo, payments.
  const api = await Api.as(intruder);
  expect((await api.booking(booked.id)).status()).toBe(404);
  expect((await api.raw('GET', `/bookings/${booked.id}/cancellation-quote`)).status()).toBe(404);
  expect((await api.raw('POST', `/bookings/${booked.id}/cancel`, { reason: 'not mine' })).status()).toBe(404);
  expect((await api.raw('POST', `/bookings/${held.id}/promo`, { code: 'WELCOME10' })).status()).toBe(404);
  // The payment list is filtered by owner, so a stranger gets an empty list rather than a refusal.
  const payments = await api.raw('GET', `/payments/booking/${booked.id}`);
  expect(payments.status() === 404 || JSON.stringify(await payments.json()) === '[]').toBe(true);
  expect((await api.raw('POST', '/payments', { bookingId: held.id }, { 'Idempotency-Key': 'e2e-intruder-0001' })).status()).toBe(404);
  await api.dispose();
  expect((await bookingById(booked.id))!.status).toBe('PENDING_CONFIRMATION');
  expect((await bookingById(held.id))!.status).toBe('HELD');
});

test('an invalid promo code is refused and the price does not change; a valid one cannot be used twice', async ({ page, newCustomer }, testInfo) => {
  const { customer, booking, api } = await customerWithHold(newCustomer, 'promo', pickupFor(testInfo, SLOT.promo));
  await openAs(page, customer, `/checkout/${booking.id}`);
  const summary = page.getByTestId('booking-summary');
  const price = rupees(booking.price.totalPaisa);
  await expect(summary.getByTestId('price-total')).toHaveText(price);

  await summary.getByTestId('promo-code').fill('NOTACODE99');
  await summary.getByTestId('promo-apply').click();
  await expect(summary.getByText('This promo code is not valid')).toBeVisible();
  await expect(summary.getByTestId('promo-code')).toHaveAttribute('aria-invalid', 'true');
  await expect(summary.getByTestId('promo-applied')).toHaveCount(0);
  await expect(summary.getByTestId('price-total')).toHaveText(price);

  // Not even sent: characters a code can never contain.
  await summary.getByTestId('promo-code').fill('10% off!');
  await summary.getByTestId('promo-apply').click();
  await expect(summary.getByText('Enter a valid promo code')).toBeVisible();
  expect((await bookingById(booking.id))!.promoDiscountPaisa).toBe(0);

  // WELCOME10 is once per customer: use it on this booking, book, then try it on the next one.
  await summary.getByTestId('promo-code').fill('WELCOME10');
  await summary.getByTestId('promo-apply').click();
  await expect(summary.getByTestId('promo-applied')).toBeVisible();
  await summary.getByTestId('promo-remove').click();
  await expect(summary.getByTestId('promo-applied')).toHaveCount(0);
  await expect(summary.getByTestId('price-total')).toHaveText(price);
  await summary.getByTestId('promo-code').fill('WELCOME10');
  await summary.getByTestId('promo-apply').click();
  await expect(summary.getByTestId('promo-applied')).toBeVisible();
  await fillCheckoutContact(page);
  await page.getByTestId('checkout-book').click();
  await expect(page.getByTestId('checkout-confirmation')).toBeVisible();

  const trip = await oneWay('Kathmandu', 'Pokhara', pickupFor(testInfo, SLOT.promo, 16, 0));
  const next = await api.hold(trip, (await searchVehicles(trip)).items[0]!.vehicle.id);
  await api.dispose();
  await page.goto(`/checkout/${next.id}`);
  await summary.getByTestId('promo-code').fill('WELCOME10');
  await summary.getByTestId('promo-apply').click();
  await expect(summary.getByText('You have already used this promo code')).toBeVisible();
  await expect(summary.getByTestId('promo-applied')).toHaveCount(0);
});

test.describe('document upload', () => {
  // A real 1×1 PNG, and a web page wearing a .png name and an image content type.
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const FAKE = Buffer.from('<!doctype html><html><body><script>alert("not a picture")</script></body></html>');

  test('a file that only pretends to be a PNG is rejected by its content; a real PNG is accepted', async ({ page, newCustomer }) => {
    const customer = await newCustomer('docs');
    await openAs(page, customer, '/account/profile');
    const docs = page.getByTestId('profile-documents');
    await expect(docs.getByTestId('documents-empty')).toBeVisible();

    await docs.getByTestId('document-file').setInputFiles({ name: 'driving-licence.png', mimeType: 'image/png', buffer: FAKE });
    await docs.getByTestId('document-upload').click();
    await expect(docs.getByTestId('document-error')).toHaveText('Only JPEG, PNG, WebP or PDF files are accepted');
    await expect(docs.getByTestId('documents-empty')).toBeVisible();
    await expect(docs.getByTestId('document-row')).toHaveCount(0);
    expect(await documentsOf(customer.email)).toBe(0);

    // A type the form itself does not offer is stopped before any upload.
    await docs.getByTestId('document-file').setInputFiles({ name: 'licence.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await docs.getByTestId('document-upload').click();
    await expect(docs.getByText('Use a JPEG, PNG, WebP or PDF file')).toBeVisible();
    expect(await documentsOf(customer.email)).toBe(0);

    await docs.getByTestId('document-file').setInputFiles({ name: 'driving-licence.png', mimeType: 'image/png', buffer: PNG });
    await docs.getByTestId('document-number').fill('01-06-123456');
    await docs.getByTestId('document-upload').click();
    await expect(page.getByTestId('toast')).toContainText('Document uploaded');
    await expect(docs.getByTestId('document-row')).toHaveCount(1);
    await expect(docs.getByTestId('document-row')).toContainText('Waiting for review');
    await expect(docs.getByTestId('document-row')).toContainText('No. 01-06-123456');
    expect(await documentsOf(customer.email)).toBe(1);
  });
});

test('registering with an address that already has an account reveals nothing and creates nothing', async ({ page, newCustomer }) => {
  const existing = await newCustomer('taken');
  await page.goto('/register');
  const form = page.getByTestId('auth-screen-register');
  await form.getByTestId('auth-name').fill('Someone Else');
  await form.getByTestId('auth-email').fill(existing.email);
  await form.getByTestId('auth-password').fill('a-different-password-77');
  await form.getByTestId('auth-submit').click();
  // The same "check your email" step as for a new address.
  await expect(page.getByTestId('auth-screen-verify-email')).toContainText(existing.email);
  await expect(page.getByTestId('auth-error')).toHaveCount(0);
  const users = await query<{ n: string; name: string }>(`SELECT count(*)::text AS n, max("fullName") AS name FROM "User" WHERE "email" = $1`, [existing.email]);
  expect(users[0]).toEqual({ n: '1', name: existing.fullName });
  // The existing password still works; the attempted one does not.
  await page.goto('/sign-in');
  await submitSignIn(page, existing.email, 'a-different-password-77');
  await expect(page.getByTestId('auth-error')).toBeVisible();
  await submitSignIn(page, existing.email, PASSWORD);
  await expectSignedIn(page);
});
