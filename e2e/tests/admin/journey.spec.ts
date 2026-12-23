import type { Download, Locator, Page } from '@playwright/test';
import { FLEET_CITY, FLEET_DESTINATION, SUPPLIER, bookWithCash, fleetTrip, ktmDay, ktmLocal, pngFile, rowWith, searchTable, toast, uniqueName, uniquePlate } from '../../support/admin';
import { searchUrl, searchVehicles } from '../../support/api';
import { bookingById, fileUnderDay, setPickupAt } from '../../support/db';
import { WEB_MODE } from '../../support/env';
import { expect, test } from '../../support/fixtures';
import { createStaff, openAdminAs, signInStaffUi } from '../../support/staff';
import { HOUR, fromKtm, ktmTime } from '../../support/time';
import { chooseOption, chosenLabel, rupees } from '../../support/ui';

// While a page streams in, the framework holds a hidden copy of it beside the one on screen for a moment.
const searchSummary = (page: Page) => page.getByTestId('search-summary').filter({ visible: true });
const card = (page: Page, vehicle: string) => page.getByTestId('vehicle-card').filter({ has: page.getByRole('heading', { name: vehicle, exact: true }) });

/** Chooses the option whose text matches, once the list has loaded. */
const selectByText = (select: Locator, text: string | RegExp): Promise<void> => chooseOption(select, { text });

async function text(download: Download): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of await download.createReadStream()) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

/** A day of its own per browser for the report figures (see fileUnderDay). */
const REPORT_DAY: Record<string, [number, number, number]> = { chromium: [2019, 3, 10], firefox: [2019, 3, 11], webkit: [2019, 3, 12] };

/**
 * The main admin regression, run in Chromium and WebKit: a vehicle goes from nothing to a
 * completed, paid and reconciled trip, and every step leaves its trace in reports and the audit log.
 */
test('admin journey: add and list a vehicle, take a cash booking through to completion, reconcile, report and audit', async ({ page, browser, newCustomer, browserName }, testInfo) => {
  // Same limit as the customer journey: WebKit will not load a production build served over plain http.
  test.skip(WEB_MODE === 'prod' && browserName === 'webkit', 'WebKit cannot load a production build over plain http (upgrade-insecure-requests)');
  test.slow();

  const admin = await createStaff('ADMIN');
  const finance = await createStaff('FINANCE_MANAGER');
  const name = uniqueName('E2E Journey Cruiser');
  const plate = uniquePlate();
  const FARE = 450_000;
  const PRICE = 405_000; // the fare less the vehicle's 10% discount
  const blockedDay = ktmTime(14, 9, 0);
  const bookedDay = ktmTime(17, 9, 0);
  let vehicleId = '';

  await test.step('sign in with password and authenticator code', async () => {
    await signInStaffUi(page, admin, '/admin/fleet/vehicles');
    await expect(page.getByTestId('admin-page-title')).toHaveText('Vehicles');
  });

  await test.step('add a vehicle, filling every field', async () => {
    await page.getByTestId('vehicle-create').click();
    await expect(page).toHaveURL(/\/admin\/fleet\/vehicles\/new$/);
    const form = page.getByTestId('vehicle-form');
    await expect(form).toHaveAttribute('aria-busy', 'false');

    // An empty form is refused field by field before anything is sent.
    await form.getByTestId('vehicle-save').click();
    await expect(form.getByText('Name must be at least 2 characters')).toBeVisible();
    await expect(form.getByText('Supplier is required')).toBeVisible();

    await form.getByTestId('vehicle-name').fill(name);
    await form.getByTestId('vehicle-plate').fill(plate);
    await chooseOption(form.getByTestId('vehicle-supplier'), { label: SUPPLIER });
    await selectByText(form.getByTestId('vehicle-type'), /^Car\/SUV/);
    await chooseOption(form.getByTestId('vehicle-engine'), 'DIESEL');
    await chooseOption(form.getByTestId('vehicle-gear'), 'AUTOMATIC');
    await form.getByTestId('vehicle-seats').fill('4');
    await form.getByTestId('vehicle-year').fill('2024');
    await form.getByTestId('vehicle-color').fill('Pearl white');
    await chooseOption(form.getByTestId('vehicle-city'), { label: FLEET_CITY });
    await expect(form.getByTestId('vehicle-with-driver')).toBeChecked();
    await form.getByTestId('vehicle-self-drive').check();
    await form.getByTestId('vehicle-self-drive-rate').fill('7250.50');
    await form.getByTestId('vehicle-discount').fill('10');
    await form.getByTestId('vehicle-features').fill('Air conditioning, Bluetooth, Roof rack');
    await form.getByTestId('vehicle-save').click();

    await page.waitForURL(/\/admin\/fleet\/vehicles\/(?!new$)[A-Za-z0-9]+$/);
    vehicleId = new URL(page.url()).pathname.split('/').pop()!;
    const detail = page.getByTestId('vehicle-detail');
    // New vehicles are not on sale until someone activates them.
    await expect(detail).toHaveAttribute('data-status', 'INACTIVE');
    await expect(detail.getByTestId('vehicle-status-badge')).toHaveText('Inactive');

    // Everything typed came back from the server.
    const saved = detail.getByTestId('vehicle-form');
    await expect(saved.getByTestId('vehicle-name')).toHaveValue(name);
    await expect(saved.getByTestId('vehicle-plate')).toHaveValue(plate);
    await expect(saved.getByTestId('vehicle-engine')).toHaveAttribute('data-value', 'DIESEL');
    await expect(saved.getByTestId('vehicle-gear')).toHaveAttribute('data-value', 'AUTOMATIC');
    await expect(saved.getByTestId('vehicle-seats')).toHaveValue('4');
    await expect(saved.getByTestId('vehicle-year')).toHaveValue('2024');
    await expect(saved.getByTestId('vehicle-color')).toHaveValue('Pearl white');
    await expect(saved.getByTestId('vehicle-self-drive')).toBeChecked();
    await expect(saved.getByTestId('vehicle-self-drive-rate')).toHaveValue('7250.50');
    await expect(saved.getByTestId('vehicle-discount')).toHaveValue('10');
    await expect(saved.getByTestId('vehicle-features')).toHaveValue('Air conditioning, Bluetooth, Roof rack');
    await expect(chosenLabel(saved.getByTestId('vehicle-supplier'))).toHaveText(SUPPLIER);
    await expect(chosenLabel(saved.getByTestId('vehicle-city'))).toHaveText(FLEET_CITY);
  });

  await test.step('upload a photo', async () => {
    const photos = page.getByTestId('vehicle-photos');
    await expect(photos).toContainText('Photos (0 of 8)');
    await photos.getByTestId('vehicle-photo-upload-input').setInputFiles(pngFile('front.png'));
    await expect(photos).toContainText('Photos (1 of 8)');
    await expect(photos.getByTestId('vehicle-photo')).toHaveCount(1);
    const img = photos.getByTestId('vehicle-photo').locator('img');
    await expect(img).toHaveAttribute('alt', `${name}, photo 1`);
    // The stored file is really served back as an image.
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBe(48);
    // A file that is not an image is turned away.
    await photos.getByTestId('vehicle-photo-upload-input').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a photo') });
    await expect(photos.getByTestId('vehicle-photo-upload-error')).toHaveText('Only JPEG, PNG or WebP images are accepted');
    await expect(photos.getByTestId('vehicle-photo')).toHaveCount(1);
  });

  await test.step(`set a fare for this vehicle on ${FLEET_CITY} → ${FLEET_DESTINATION}`, async () => {
    const fares = page.getByTestId('vehicle-fares');
    const row = fares.getByTestId('vehicle-fare-row').filter({ hasText: `${FLEET_CITY} → ${FLEET_DESTINATION}` });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Not set');
    // A fare of nothing is refused.
    await row.getByTestId('vehicle-fare-oneWayPaisa').fill('0');
    await row.getByTestId('vehicle-fare-roundTripPaisa').fill('8000');
    await row.getByTestId('vehicle-fare-extraDayPaisa').fill('0');
    await row.getByTestId('vehicle-fare-save').click();
    await expect(row.getByTestId('vehicle-fare-error')).toHaveText('One way must be more than zero');

    await row.getByTestId('vehicle-fare-oneWayPaisa').fill(String(FARE / 100));
    await row.getByTestId('vehicle-fare-save').click();
    await expect(row).not.toContainText('Not set');
    await expect(row.getByTestId('vehicle-fare-remove')).toBeVisible();
    await expect(row.getByTestId('vehicle-fare-oneWayPaisa')).toHaveValue(String(FARE / 100));
    await expect(row.getByTestId('vehicle-fare-roundTripPaisa')).toHaveValue('8000');
  });

  const trip = (when: Date) => fleetTrip(when);

  await test.step('before activation the vehicle is not offered to customers', async () => {
    const found = await searchVehicles(await trip(bookedDay));
    expect(found.items.map((i) => i.vehicle.id)).not.toContain(vehicleId);
  });

  await test.step('activate it', async () => {
    await page.getByTestId('vehicle-activate').click();
    const dialog = page.getByTestId('vehicle-toggle-dialog');
    await expect(dialog).toContainText('List this vehicle for booking?');
    await dialog.getByTestId('vehicle-toggle-yes').click();
    await expect(toast(page)).toHaveText(/Vehicle activated\./);
    await expect(page.getByTestId('vehicle-detail')).toHaveAttribute('data-status', 'ACTIVE');
    await expect(page.getByTestId('vehicle-status-badge')).toHaveText('Active');
    await expect(page.getByTestId('vehicle-deactivate')).toBeVisible();
  });

  // The customer's side is looked at in a browser of its own, signed out.
  const visitorContext = await browser.newContext();
  const visitor = await visitorContext.newPage();

  await test.step('it appears in the public search with that price', async () => {
    await visitor.goto(searchUrl(await trip(blockedDay)));
    await expect(searchSummary(visitor)).toContainText(`One way: ${FLEET_CITY} → ${FLEET_DESTINATION}`);
    const mine = card(visitor, name);
    await expect(mine).toHaveCount(1);
    // The vehicle's own fare, less its 10% discount, with the undiscounted fare struck through.
    await expect(mine.getByTestId('vehicle-price')).toHaveText(`Now ${rupees(PRICE)}`);
    await expect(mine.getByTestId('vehicle-original-price')).toHaveText(rupees(FARE));
    await expect(mine).toContainText('Diesel');
    // The uploaded photo is what customers see (it loads lazily, once the card is on screen).
    await mine.scrollIntoViewIfNeeded();
    await expect.poll(() => mine.locator('img').first().evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  });

  await test.step('add an availability block and see the vehicle leave search for those dates only', async () => {
    const calendar = page.getByTestId('vehicle-calendar');
    const form = calendar.getByTestId('block-form');
    const start = ktmTime(14, 0, 0);
    const end = ktmTime(15, 0, 0);

    // A block that ends before it starts is refused on the form.
    await form.getByTestId('block-start').fill(ktmLocal(end));
    await form.getByTestId('block-end').fill(ktmLocal(start));
    await form.getByTestId('block-reason').fill('Scheduled service');
    await form.getByTestId('block-add').click();
    await expect(form.getByText('The block must end after it starts')).toBeVisible();

    await form.getByTestId('block-start').fill(ktmLocal(start));
    await form.getByTestId('block-end').fill(ktmLocal(end));
    await form.getByTestId('block-add').click();
    await expect(toast(page)).toHaveText(/Block added\./);
    const blockRow = rowWith(calendar, 'calendar-table', 'Scheduled service');
    await expect(blockRow).toHaveCount(1);
    await expect(blockRow).toContainText('Block');
    await expect(calendar.getByTestId('calendar-day').filter({ hasText: 'blocked' })).toHaveCount(1);

    await visitor.goto(searchUrl(await trip(blockedDay)));
    await expect(searchSummary(visitor)).toBeVisible();
    await expect(visitor.getByTestId('result-count')).toBeVisible();
    await expect(card(visitor, name)).toHaveCount(0);

    await visitor.goto(searchUrl(await trip(bookedDay)));
    await expect(card(visitor, name)).toHaveCount(1);
    await expect(card(visitor, name).getByTestId('vehicle-price')).toHaveText(`Now ${rupees(PRICE)}`);
  });
  await visitorContext.close();

  const customer = await newCustomer('adminjourney');
  const booking = await test.step('a customer books it for another date, paying cash', async () => {
    const held = await bookWithCash(customer, vehicleId, await trip(bookedDay));
    expect(held.price.totalPaisa).toBe(PRICE);
    return held;
  });

  await test.step('the booking shows in the admin list as awaiting confirmation', async () => {
    await page.goto('/admin/bookings');
    await searchTable(page, 'bookings-search', booking.reference);
    const row = rowWith(page, 'bookings-table', booking.reference);
    await expect(row).toHaveCount(1);
    await expect(page.getByTestId('bookings-table-total')).toHaveText('1 in total');
    await expect(row).toContainText('Awaiting confirmation');
    await expect(row).toContainText(`${FLEET_CITY} → ${FLEET_DESTINATION}`);
    await expect(row).toContainText(name);
    await expect(row).toContainText(plate);
    await expect(row).toContainText(rupees(PRICE));
    // The status filter agrees.
    await chooseOption(page.getByTestId('bookings-status'), 'PENDING_CONFIRMATION');
    await expect(rowWith(page, 'bookings-table', booking.reference)).toHaveCount(1);
    await chooseOption(page.getByTestId('bookings-status'), 'CONFIRMED');
    await expect(page.getByTestId('bookings-table-empty')).toBeVisible();
    await chooseOption(page.getByTestId('bookings-status'), 'PENDING_CONFIRMATION');
    await rowWith(page, 'bookings-table', booking.reference).getByTestId('booking-link').click();
    await expect(page).toHaveURL(new RegExp(`/admin/bookings/${booking.id}$`));
  });

  const detail = page.getByTestId('booking-detail');

  await test.step('approve', async () => {
    await expect(detail).toHaveAttribute('data-status', 'PENDING_CONFIRMATION');
    await expect(detail.getByTestId('booking-reference')).toHaveText(booking.reference);
    await detail.getByTestId('booking-approve').click();
    await page.getByTestId('booking-approve-dialog').getByTestId('booking-approve-yes').click();
    await expect(toast(page)).toHaveText(/Booking approved\./);
    await expect(detail).toHaveAttribute('data-status', 'CONFIRMED');
    await expect(detail.getByTestId('booking-status')).toHaveText('Confirmed');
    await expect(detail.getByTestId('booking-approve')).toHaveCount(0);
  });

  const driverName = uniqueName('E2E Driver');
  await test.step('create a driver and assign them', async () => {
    // A trip cannot start without one.
    await detail.getByTestId('booking-start').click();
    await page.getByTestId('booking-start-dialog').getByTestId('booking-start-yes').click();
    await expect(page.getByTestId('booking-start-dialog').getByTestId('action-error')).toHaveText('Assign a driver before starting the trip');
    await page.getByTestId('booking-start-dialog').getByTestId('booking-start-cancel').click();

    await page.goto('/admin/fleet/drivers');
    await page.getByTestId('driver-create').click();
    const dialog = page.getByTestId('driver-dialog');
    await dialog.getByTestId('driver-name').fill(driverName);
    // The field supplies the country code (+977), so a number that is still too short with it.
    await dialog.getByTestId('driver-phone').fill('980');
    await dialog.getByTestId('driver-licence').fill(`E2E-${plate.slice(4)}-DL`);
    await dialog.getByTestId('driver-submit').click();
    await expect(dialog.getByText('Use international format, e.g. +9779800000000')).toBeVisible();
    await dialog.getByTestId('driver-phone').fill('+9779811122233');
    await dialog.getByTestId('driver-licence-expiry').fill(ktmDay(ktmTime(700)));
    await dialog.getByTestId('driver-submit').click();
    await expect(toast(page)).toHaveText(/Driver saved\./);
    await searchTable(page, 'drivers-search', driverName);
    await expect(rowWith(page, 'drivers-table', driverName)).toHaveCount(1);

    await page.goto(`/admin/bookings/${booking.id}`);
    await expect(detail.getByTestId('booking-driver-name')).toHaveText('Not assigned');
    await detail.getByTestId('booking-driver').click();
    const picker = page.getByTestId('booking-driver-dialog');
    await searchTable(picker, 'driver-search', driverName);
    const choice = rowWith(picker, 'driver-picker', driverName);
    await expect(choice).toHaveCount(1);
    await choice.getByTestId('driver-pick').click();
    await expect(toast(page)).toHaveText(/Driver assigned\./);
    await expect(picker).toBeHidden();
    await expect(detail.getByTestId('booking-driver-name')).toHaveText(`${driverName}, +9779811122233`);
    await expect(detail.getByTestId('booking-driver')).toHaveText('Change driver');
  });

  await test.step('record the cash', async () => {
    await expect(detail.getByTestId('booking-paid')).toHaveText(rupees(0));
    await expect(detail.getByTestId('booking-balance')).toHaveText(rupees(PRICE));
    await detail.getByTestId('booking-cash').click();
    const dialog = page.getByTestId('booking-cash-dialog');
    // The outstanding amount is offered.
    await expect(dialog.getByTestId('booking-cash-amount')).toHaveValue(String(PRICE / 100));
    await dialog.getByTestId('booking-cash-submit').click();
    await expect(toast(page)).toHaveText(/Cash recorded\./);
    await expect(detail.getByTestId('booking-paid')).toHaveText(rupees(PRICE));
    await expect(detail.getByTestId('booking-balance')).toHaveText(rupees(0));
    // Nothing left to collect, so the action is gone.
    await expect(detail.getByTestId('booking-cash')).toHaveCount(0);
    const payment = rowWith(detail, 'booking-payments', 'Cash');
    await expect(payment).toHaveCount(1);
    await expect(payment).toContainText('Paid');
    await expect(payment).toContainText(rupees(PRICE));
    expect((await bookingById(booking.id))!.paidPaisa).toBe(PRICE);
  });

  await test.step('start the trip once it is due', async () => {
    // Seventeen days ahead: far too early.
    await detail.getByTestId('booking-start').click();
    const dialog = page.getByTestId('booking-start-dialog');
    await dialog.getByTestId('booking-start-yes').click();
    await expect(dialog.getByTestId('action-error')).toHaveText('This trip is not due to start yet');
    await dialog.getByTestId('booking-start-cancel').click();
    await expect(detail).toHaveAttribute('data-status', 'CONFIRMED');

    // The day of the trip: pickup is an hour away.
    await setPickupAt(booking.id, new Date(Date.now() + HOUR));
    await detail.getByTestId('booking-start').click();
    await dialog.getByTestId('booking-start-yes').click();
    await expect(toast(page)).toHaveText(/Trip started\./);
    await expect(detail).toHaveAttribute('data-status', 'IN_PROGRESS');
    await expect(detail.getByTestId('booking-status')).toHaveText('Trip in progress');
  });

  await test.step('complete it', async () => {
    await detail.getByTestId('booking-complete').click();
    await page.getByTestId('booking-complete-dialog').getByTestId('booking-complete-yes').click();
    await expect(toast(page)).toHaveText(/Trip completed\./);
    await expect(detail).toHaveAttribute('data-status', 'COMPLETED');
    await expect(detail.getByTestId('booking-status')).toHaveText('Completed');
    // A finished trip offers nothing further.
    await expect(detail.getByTestId('booking-actions')).toHaveCount(0);
    const timeline = detail.getByTestId('booking-timeline');
    for (const label of ['Awaiting confirmation', 'Confirmed', 'Trip in progress', 'Completed']) await expect(timeline.getByText(label, { exact: true })).toBeVisible();
    expect((await bookingById(booking.id))!.status).toBe('COMPLETED');
  });

  await test.step('the payment is listed; the person who recorded it cannot reconcile it', async () => {
    await page.goto('/admin/finance/payments');
    await chooseOption(page.getByTestId('payments-method'), 'CASH');
    await chooseOption(page.getByTestId('payments-reconciled'), 'false');
    const row = rowWith(page, 'payments-table', booking.reference);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Cash');
    await expect(row).toContainText('Paid');
    await expect(row).toContainText(rupees(PRICE));
    await row.getByTestId('payment-reconcile').click();
    const dialog = page.getByTestId('payment-reconcile-dialog');
    await expect(dialog).toContainText('You recorded this payment, so someone else must reconcile it.');
    await dialog.getByTestId('payment-reconcile-yes').click();
    await expect(dialog.getByTestId('action-error')).toHaveText('A payment you recorded must be reconciled by someone else');
    await dialog.getByTestId('payment-reconcile-cancel').click();
    await expect(dialog).toBeHidden();
    // Still not reconciled.
    await expect(rowWith(page, 'payments-table', booking.reference).getByTestId('payment-reconcile')).toBeVisible();
  });

  await test.step('a different member of staff reconciles it', async () => {
    const financeContext = await browser.newContext();
    const desk = await financeContext.newPage();
    await openAdminAs(desk, finance, '/admin/finance/payments');
    await chooseOption(desk.getByTestId('payments-method'), 'CASH');
    await chooseOption(desk.getByTestId('payments-reconciled'), 'false');
    const row = rowWith(desk, 'payments-table', booking.reference);
    await expect(row).toHaveCount(1);
    await row.getByTestId('payment-reconcile').click();
    const dialog = desk.getByTestId('payment-reconcile-dialog');
    await expect(dialog).toContainText(`${rupees(PRICE)} by Cash on booking ${booking.reference}`);
    await expect(dialog).not.toContainText('someone else must reconcile it');
    await dialog.getByTestId('payment-reconcile-yes').click();
    await expect(toast(desk)).toHaveText(/Payment reconciled\./);
    // It leaves the "not reconciled" list and shows as reconciled.
    await expect(rowWith(desk, 'payments-table', booking.reference)).toHaveCount(0);
    await chooseOption(desk.getByTestId('payments-reconciled'), 'true');
    const done = rowWith(desk, 'payments-table', booking.reference);
    await expect(done).toHaveCount(1);
    await expect(done.getByTestId('payment-reconcile')).toHaveCount(0);
    await expect(done.locator('td').nth(6)).not.toHaveText('No');
    await financeContext.close();
  });

  await test.step('bookings and revenue reports for the day show it, on screen and in the CSV', async () => {
    // Reports add up everything made on a day; this booking gets a day to itself so the figures are exact.
    const [y, m, d] = REPORT_DAY[testInfo.project.name] ?? REPORT_DAY.chromium!;
    await fileUnderDay(booking.id, fromKtm(y, m, d, 11, 30));
    const day = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

    await page.goto('/admin/reports');
    await expect(page.getByTestId('report-idle')).toBeVisible();
    await page.getByTestId('report-from').fill(day);
    await page.getByTestId('report-to').fill(day);

    const downloadCsv = async (report: string): Promise<string> => {
      const [download, request] = await Promise.all([
        page.waitForEvent('download'),
        page.waitForRequest((r) => r.url().includes(`/api/v1/admin/reports/${report}`) && r.url().includes('format=csv')),
        page.getByTestId('report-csv').click(),
      ]);
      // The session travels in a header; the address holds nothing but the report's own parameters.
      const url = new URL(request.url());
      expect([...url.searchParams.keys()].sort()).toEqual(['format', 'from', 'to']);
      expect(request.url()).not.toMatch(/token|bearer|eyJ/i);
      expect(await request.headerValue('authorization')).toMatch(/^Bearer \S+$/);
      expect(download.url()).toMatch(/^blob:/);
      expect(download.suggestedFilename()).toBe(`${report}_${day}_${day}.csv`);
      return text(download);
    };

    await expect(page.getByTestId('report-pick-bookings')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('report-run').click();
    const result = page.getByTestId('report-result');
    await expect(result).toHaveAttribute('data-report', 'bookings');
    const bookingsRow = rowWith(result, 'report-table', day);
    await expect(bookingsRow).toHaveCount(1);
    await expect(bookingsRow.locator('td')).toHaveText([day, 'Completed', '1', rupees(PRICE)]);
    const bookingsCsv = (await downloadCsv('bookings')).split('\r\n');
    expect(bookingsCsv[0]).toBe('day,status,bookings,total_paisa');
    expect(bookingsCsv).toContain(`${day},COMPLETED,1,${PRICE}`);

    await page.getByTestId('report-pick-revenue').click();
    await page.getByTestId('report-run').click();
    await expect(result).toHaveAttribute('data-report', 'revenue');
    const revenueRow = rowWith(result, 'report-table', day);
    await expect(revenueRow).toHaveCount(1);
    await expect(revenueRow.locator('td')).toHaveText([day, 'Cash', '1', rupees(PRICE), '0', rupees(0), rupees(PRICE)]);
    await expect(page.getByTestId('report-total')).toContainText(rupees(PRICE));
    const revenueCsv = (await downloadCsv('revenue')).split('\r\n');
    expect(revenueCsv[0]).toBe('day,method,payments,credited_paisa,refunds,refunded_paisa,net_paisa');
    expect(revenueCsv).toContain(`${day},CASH,1,${PRICE},0,0,${PRICE}`);
  });

  await test.step('the audit log lists these actions', async () => {
    await page.goto('/admin/audit');
    const actionsShown = async () => (await page.getByTestId('audit-table-row').locator('td:nth-child(2)').allInnerTexts()).map((t) => t.trim());

    await page.getByTestId('audit-target-id').fill(vehicleId);
    await page.getByTestId('audit-apply').click();
    await expect(page.getByTestId('audit-table-total')).toHaveText('5 in total');
    // Newest first.
    expect(await actionsShown()).toEqual(['vehicle.block_added', 'vehicle.updated', 'vehicle.fare_changed', 'vehicle.image_added', 'vehicle.created']);
    for (const row of await page.getByTestId('audit-table-row').all()) {
      await expect(row).toContainText('Admin');
      await expect(row).toContainText(admin.id);
      await expect(row).toContainText('Vehicle');
    }

    await page.getByTestId('audit-target-id').fill(booking.id);
    await page.getByTestId('audit-apply').click();
    await expect(page.getByTestId('audit-table-total')).toHaveText('4 in total');
    expect(await actionsShown()).toEqual(['booking.completed', 'booking.started', 'booking.driver_assigned', 'booking.approved']);

    // Money: who recorded it and who reconciled it are two different people.
    await page.getByTestId('audit-target-id').fill('');
    await page.getByTestId('audit-action').fill('payment.');
    await page.getByTestId('audit-actor').fill(admin.id);
    await page.getByTestId('audit-apply').click();
    await expect(page.getByTestId('audit-table-total')).toHaveText('1 in total');
    expect(await actionsShown()).toEqual(['payment.cash_recorded']);
    await page.getByTestId('audit-actor').fill(finance.id);
    await page.getByTestId('audit-apply').click();
    await expect(page.getByTestId('audit-table-total')).toHaveText('1 in total');
    expect(await actionsShown()).toEqual(['payment.reconciled']);
    await expect(page.getByTestId('audit-table-row')).toContainText('Finance manager');
  });
});
