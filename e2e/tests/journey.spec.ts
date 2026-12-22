import { PASSWORD, PROMO_CODE, WEB_MODE } from '../support/env';
import { uniqueEmail } from '../support/api';
import { bookingById, lastCode } from '../support/db';
import { expect, test } from '../support/fixtures';
import { dateLabel, pickupFor, timeLabel } from '../support/time';
import { chooseLocation, decideAtSimulator, expectCountdownRunning, expectSignedIn, fillCheckoutContact, paisaOf, pickDateTime, rupees } from '../support/ui';

const SLOT = 0;

/**
 * The main regression, run in Chromium, Firefox and WebKit: a new visitor searches, compares,
 * registers, pays online through the bank simulator, sees the booking and cancels it.
 */
test('customer journey: search, register, pay with connectIPS, view and cancel the booking', async ({ page, track, browserName }, testInfo) => {
  // The production policy sends `upgrade-insecure-requests`. Chromium exempts http://localhost;
  // WebKit does not, so it asks for every script over https and nothing loads. That is a limit of
  // serving a production build over plain http, not a site bug: WebKit is covered by the dev-mode run.
  test.skip(WEB_MODE === 'prod' && browserName === 'webkit', 'WebKit cannot load a production build over plain http (upgrade-insecure-requests)');
  test.slow();
  const when = pickupFor(testInfo, SLOT, 9, 0);
  const email = uniqueEmail('journey');
  track(email);

  await test.step('open the site and search one way, Kathmandu to Pokhara', async () => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('The right vehicle for every road in Nepal');
    const card = page.getByTestId('search-card');
    await expect(card.getByTestId('search-service-one-way')).toHaveAttribute('aria-checked', 'true');
    // Kathmandu is offered as the pickup by default.
    await expect(card.getByTestId('search-from')).toHaveValue('Kathmandu');
    await chooseLocation(page, 'search-to', 'Pokhara');
    // Choosing the destination leads straight to the pickup time.
    await pickDateTime(card, 'search-pickup-at', when, { alreadyOpen: true });
    await card.getByTestId('search-submit').click();
    await page.waitForURL(/\/search\?service=one-way/);
    const summary = page.getByTestId('search-summary');
    await expect(summary).toContainText('One way: Kathmandu → Pokhara');
    // Times are Kathmandu times even though this browser is in another zone.
    await expect(summary).toContainText(`${dateLabel(when)}, ${timeLabel(when)}`);
    await expect(page.getByTestId('result-count')).toHaveText(/^\d+ vehicles? available$/);
  });

  const cards = page.getByTestId('vehicle-card');
  const filters = page.getByTestId('desktop-filters');

  await test.step('filter by engine', async () => {
    const before = await cards.count();
    expect(before).toBeGreaterThan(3);
    await filters.getByTestId('filter-engine-electric').check();
    await expect(page).toHaveURL(/engine=ELECTRIC/);
    await expect(page.getByTestId('result-count')).toHaveText('3 vehicles available');
    await expect(cards).toHaveCount(3);
    for (const card of await cards.all()) await expect(card).toContainText('Electric');
  });

  await test.step('sort by price, high to low', async () => {
    await filters.getByTestId('sort-price_desc').check();
    await expect(page).toHaveURL(/sort=price_desc/);
    await expect(cards.first().getByRole('heading')).toHaveText('Current Hiace EV');
    const prices = (await cards.getByTestId('vehicle-price').allInnerTexts()).map(paisaOf);
    expect(prices).toHaveLength(3);
    expect(prices).toEqual([...prices].sort((a, b) => b - a));
  });

  await test.step('open vehicle information and read all three tabs', async () => {
    await cards.first().getByTestId('vehicle-info').click();
    const dialog = page.getByTestId('vehicle-info-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Current Hiace EV' })).toBeVisible();
    await expect(dialog.getByTestId('info-tab-vehicle')).toHaveAttribute('aria-selected', 'true');
    await expect(dialog.getByRole('tabpanel')).toContainText('Year of manufacture');
    await expect(dialog.getByRole('tabpanel')).toContainText('Onboard Wi-Fi');

    await dialog.getByTestId('info-tab-cost').click();
    await expect(dialog.getByTestId('info-tab-cost')).toHaveAttribute('aria-selected', 'true');
    await expect(dialog.getByRole('tabpanel')).toContainText('Transport cost');
    await expect(dialog.getByTestId('price-total')).toHaveText(rupees(2_200_000));

    await dialog.getByTestId('info-tab-terms').click();
    await expect(dialog.getByRole('tabpanel').getByRole('heading', { name: 'Included', exact: true })).toBeVisible();
    await expect(dialog.getByRole('tabpanel').getByRole('heading', { name: 'Not included' })).toBeVisible();
    await expect(dialog.getByRole('tabpanel')).toContainText('professional, trained driver');
  });

  await test.step('select the vehicle and register, confirming the emailed code', async () => {
    await page.getByTestId('vehicle-info-dialog').getByTestId('vehicle-info-select').click();
    const auth = page.getByTestId('auth-dialog');
    await expect(auth).toBeVisible();
    await auth.getByTestId('auth-to-register').click();
    const since = new Date(Date.now() - 2_000);
    await auth.getByTestId('auth-name').fill('Journey Tester');
    await auth.getByTestId('auth-email').fill(email);
    await auth.getByTestId('auth-password').fill(PASSWORD);
    await auth.getByTestId('auth-submit').click();
    await expect(auth.getByTestId('auth-screen-verify-email')).toBeVisible();
    await auth.getByTestId('auth-code').fill(await lastCode(email, since));
    await auth.getByTestId('auth-submit').click();
    // Signing in continues the reservation that was started.
    await page.waitForURL(/\/checkout\/[A-Za-z0-9_-]+$/);
    await expectSignedIn(page);
  });

  const bookingId = page.url().split('/').pop()!;
  const summary = page.getByTestId('booking-summary');
  let total = 0;

  await test.step('checkout shows the reservation countdown and the trip', async () => {
    await expectCountdownRunning(page);
    await expect(summary).toContainText('Current Hiace EV');
    await expect(summary).toContainText('Kathmandu');
    await expect(summary).toContainText('Pokhara');
    await expect(summary).toContainText(dateLabel(when));
    await expect(summary).toContainText(`Pickup ${timeLabel(when)}`);
    await expect(summary.getByTestId('price-total')).toHaveText(rupees(2_200_000));
    await fillCheckoutContact(page);
    await expect(page.getByTestId('checkout-name')).toHaveValue('Journey Tester');
    await expect(page.getByTestId('checkout-email')).toHaveValue(email);
  });

  await test.step(`apply the promo code ${PROMO_CODE}`, async () => {
    await summary.getByTestId('promo-code').fill(PROMO_CODE.toLowerCase());
    await summary.getByTestId('promo-apply').click();
    await expect(summary.getByTestId('promo-applied')).toContainText(`${PROMO_CODE} applied`);
    // 10% off, capped at Rs 1,500.
    await expect(summary).toContainText(`− ${rupees(150_000)}`);
    await expect(summary.getByTestId('price-total')).toHaveText(rupees(2_050_000));
    total = 2_050_000;
  });

  let txnId = '';
  await test.step('pay in full with connectIPS and approve at the bank simulator', async () => {
    await page.getByTestId('pay-method-connect_ips').check();
    await expect(page.getByTestId('pay-plan-full')).toBeChecked();
    await expect(page.getByTestId('checkout-book')).toHaveText('Book now and pay');
    await page.getByTestId('checkout-book').click();
    await expect(page.getByText(`Amount NPR ${(total / 100).toFixed(2)}`)).toBeVisible();
    await decideAtSimulator(page, 'approve');
    await page.waitForURL(/\/payment\/connectips\/success\?TXNID=/);
    txnId = new URL(page.url()).searchParams.get('TXNID')!;
  });

  await test.step('the success page shows the result the server verified with the bank', async () => {
    const result = page.getByTestId('payment-success');
    await expect(result).toBeVisible();
    await expect(result.getByTestId('payment-title')).toHaveText('Payment received');
    await expect(result).toContainText(`The bank has confirmed your payment of ${rupees(total)}`);
    await expect(result).toContainText(txnId);
    // Not just what the page says: the booking itself is paid and confirmed.
    await expect.poll(async () => (await bookingById(bookingId))?.status).toBe('CONFIRMED');
    const row = (await bookingById(bookingId))!;
    expect(row.paidPaisa).toBe(total);
    expect(row.promoDiscountPaisa).toBe(150_000);
  });

  await test.step('the booking is listed in My bookings as confirmed', async () => {
    await page.getByTestId('account-menu').click();
    await page.getByRole('menuitem', { name: 'My bookings' }).click();
    await page.waitForURL(/\/account\/bookings$/);
    const row = page.locator(`[data-testid="booking-row"][data-booking-id="${bookingId}"]`);
    await expect(row).toBeVisible();
    await expect(row).toContainText('Confirmed');
    await expect(row).toContainText('Kathmandu → Pokhara');
    await expect(row).toContainText(rupees(total));
    await row.click();
  });

  await test.step('booking detail, then cancel with the refund quote shown first', async () => {
    await page.waitForURL(new RegExp(`/account/bookings/${bookingId}$`));
    const detail = page.getByTestId('booking-detail');
    await expect(detail).toHaveAttribute('data-status', 'CONFIRMED');
    await expect(detail.getByTestId('booking-status')).toHaveText('Confirmed');
    await expect(detail.getByTestId('booking-paid')).toHaveText(rupees(total));
    await expect(detail).toContainText('Juniper Court Hotel lobby, Thamel');

    await detail.getByTestId('booking-cancel').click();
    const dialog = page.getByTestId('cancel-dialog');
    await expect(dialog.getByTestId('cancel-quote')).toBeVisible();
    await expect(dialog.getByTestId('cancel-quote')).toContainText(`Paid so far`);
    // Paid in full and more than 48 hours ahead: 90% comes back.
    await expect(dialog.getByTestId('cancel-refund')).toHaveText(rupees(total * 0.9));
    await dialog.getByTestId('cancel-reason').fill('Plans changed (end-to-end test)');
    await dialog.getByTestId('cancel-confirm').click();
    await expect(dialog).toBeHidden();
    await expect(detail).toHaveAttribute('data-status', 'CANCELLED');
    await expect(detail.getByTestId('booking-status')).toHaveText('Cancelled');
    await expect(detail.getByTestId('booking-cancel')).toHaveCount(0);
    expect((await bookingById(bookingId))?.status).toBe('CANCELLED');
  });

  await test.step('the cancelled booking appears only with "Show cancelled trips"', async () => {
    await page.getByTestId('back-to-bookings').click();
    await page.waitForURL(/\/account\/bookings$/);
    const toggle = page.getByTestId('bookings-show-cancelled');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('empty-state')).toContainText('No bookings found');
    await expect(page.getByTestId('booking-row')).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    const row = page.locator(`[data-testid="booking-row"][data-booking-id="${bookingId}"]`);
    await expect(row).toBeVisible();
    await expect(row).toContainText('Cancelled');
  });
});
