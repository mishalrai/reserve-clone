import type { Page } from '@playwright/test';
import { oneWay, searchUrl } from '../support/api';
import { bookingsOf } from '../support/db';
import { expect, test } from '../support/fixtures';
import { DAY, dateLabel, pickupFor, timeLabel } from '../support/time';
import { chooseLocation, chooseOption, chosenLabel, expectCountdownRunning, fillCheckoutContact, openAs, openSelect, pickDateTime, rupees, selectOptionOf, submitSignIn } from '../support/ui';

const SLOT = { cash: 1, roundTrip: 2, selfDrive: 3, tour: 4, hourly: 5 };

const card = (page: Page, vehicle: string) => page.getByTestId('vehicle-card').filter({ has: page.getByRole('heading', { name: vehicle, exact: true }) });

/** Places a cash booking from the checkout form and returns the booking reference shown. */
async function bookWithCash(page: Page): Promise<string> {
  await fillCheckoutContact(page);
  await expect(page.getByTestId('pay-method-cash')).toBeChecked();
  await expect(page.getByTestId('checkout-book')).toHaveText('Book now');
  await page.getByTestId('checkout-book').click();
  const done = page.getByTestId('checkout-confirmation');
  // Cash bookings are checked by staff before they are final.
  await expect(done.getByRole('heading', { level: 1 })).toHaveText('We have received your booking');
  const reference = await done.getByTestId('booking-reference').innerText();
  expect(reference).toMatch(/^SW-[A-Z0-9]+$/);
  return reference;
}

test('cash booking: one way, booked without paying online, waits for staff confirmation', async ({ page, newCustomer }, testInfo) => {
  const customer = await newCustomer('cash');
  const when = pickupFor(testInfo, SLOT.cash, 7, 30);
  const trip = await oneWay('Kathmandu', 'Sauraha', when);
  await openAs(page, customer, searchUrl(trip));

  await expect(page.getByTestId('search-summary')).toContainText('One way: Kathmandu → Sauraha');
  // 165 km at Rs 60/km = Rs 9,900 for a Car/SUV without a standing discount.
  await expect(card(page, 'Kora Compact').getByTestId('vehicle-price')).toHaveText(rupees(990_000));
  await card(page, 'Kora Compact').getByTestId('vehicle-select').click();
  await page.waitForURL(/\/checkout\//);
  await expectCountdownRunning(page);

  const reference = await bookWithCash(page);
  await expect(page.getByTestId('checkout-confirmation')).toContainText('Cash');
  await expect(page.getByTestId('checkout-confirmation')).toContainText(`To pay on the day${rupees(990_000)}`);

  await page.getByTestId('confirmation-view-booking').click();
  const detail = page.getByTestId('booking-detail');
  await expect(detail).toHaveAttribute('data-status', 'PENDING_CONFIRMATION');
  await expect(detail.getByTestId('booking-status')).toHaveText('Awaiting confirmation');
  await expect(detail.getByTestId('booking-reference')).toHaveText(reference);
  await expect(detail).toContainText(`${dateLabel(when)}, ${timeLabel(when)}`);

  await page.getByTestId('back-to-bookings').click();
  await expect(page.getByTestId('booking-row')).toHaveCount(1);
  await expect(page.getByTestId('booking-row')).toContainText(reference);
  await expect(page.getByTestId('booking-row')).toContainText('Awaiting confirmation');

  const rows = await bookingsOf(customer.email);
  expect(rows.map((r) => [r.status, r.paidPaisa])).toEqual([['PENDING_CONFIRMATION', 0]]);
});

test('round trip: both times are searched, priced as one return fare and carried to checkout', async ({ page, newCustomer }, testInfo) => {
  const customer = await newCustomer('round');
  const out = pickupFor(testInfo, SLOT.roundTrip, 8, 0);
  const back = new Date(out.getTime() + DAY + 9 * 60 * 60_000); // next day, 5:00 PM

  await page.goto('/');
  const form = page.getByTestId('search-card');
  await form.getByTestId('search-service-round-trip').click();
  await expect(form.getByTestId('search-from')).toHaveValue('Kathmandu');
  await chooseLocation(page, 'search-to', 'Pokhara');
  await pickDateTime(form, 'search-pickup-at', out, { alreadyOpen: true });
  // With a return leg, choosing the pickup leads on to the return time.
  await pickDateTime(form, 'search-return-at', back, { alreadyOpen: true });
  await form.getByTestId('search-submit').click();

  await page.waitForURL(/\/search\?service=round-trip/);
  const summary = page.getByTestId('search-summary');
  await expect(summary).toContainText('Round trip: Kathmandu → Pokhara');
  await expect(summary).toContainText(`${dateLabel(out)}, ${timeLabel(out)} – ${dateLabel(back)}, ${timeLabel(back)}`);
  // One-way is Rs 12,000; the return fare is 1.7 times that, not double.
  await expect(card(page, 'Kora Compact').getByTestId('vehicle-price')).toHaveText(rupees(2_040_000));

  // Selecting while signed out asks for sign-in and then carries on to checkout.
  await card(page, 'Kora Compact').getByTestId('vehicle-select').click();
  await expect(page.getByTestId('auth-dialog')).toBeVisible();
  await submitSignIn(page, customer.email, customer.password);
  await page.waitForURL(/\/checkout\//);

  const booking = page.getByTestId('booking-summary');
  await expect(booking).toContainText('Round trip');
  await expect(booking).toContainText(`Return${dateLabel(back)}, ${timeLabel(back)}`);
  await expect(booking.getByTestId('price-total')).toHaveText(rupees(2_040_000));
  await bookWithCash(page);
  expect((await bookingsOf(customer.email)).map((r) => r.status)).toEqual(['PENDING_CONFIRMATION']);
});

test('self drive: booking is refused without an approved licence, with a link to upload one', async ({ page, newCustomer }, testInfo) => {
  const customer = await newCustomer('selfdrive');
  const out = pickupFor(testInfo, SLOT.selfDrive, 10, 0);
  const back = new Date(out.getTime() + DAY);
  await openAs(page, customer, '/');

  const form = page.getByTestId('search-card');
  await form.getByTestId('search-service-self-drive').click();
  await expect(form.getByTestId('search-from')).toHaveValue('Kathmandu');
  // Self-drive has no destination: the vehicle comes back to where it was collected.
  await expect(form.getByTestId('search-to')).toBeDisabled();
  await pickDateTime(form, 'search-pickup-at', out);
  await pickDateTime(form, 'search-return-at', back, { alreadyOpen: true });
  await form.getByTestId('search-submit').click();

  await page.waitForURL(/\/search\?service=self-drive/);
  await expect(page.getByTestId('search-summary')).toContainText('Self drive: Kathmandu');
  // Only the two Kathmandu vehicles offered for self-drive are listed.
  await expect(page.getByTestId('vehicle-card')).toHaveCount(2);
  await expect(card(page, 'Pika City Hatch').getByTestId('vehicle-price')).toHaveText(rupees(650_000));
  await card(page, 'Pika City Hatch').getByTestId('vehicle-select').click();
  await page.waitForURL(/\/checkout\//);

  await fillCheckoutContact(page);
  await page.getByTestId('checkout-book').click();
  const error = page.getByTestId('checkout-error-message');
  await expect(error).toContainText('Self-drive bookings need an approved driving licence on your account.');
  await expect(error.getByTestId('checkout-licence-link')).toHaveAttribute('href', '/account/profile#documents');
  // Nothing was booked: the reservation is still only a hold and the form is still there.
  await expect(page.getByTestId('checkout-confirmation')).toHaveCount(0);
  await expect(page.getByTestId('checkout-book')).toBeEnabled();
  expect((await bookingsOf(customer.email)).map((r) => r.status)).toEqual(['HELD']);

  await error.getByTestId('checkout-licence-link').click();
  await expect(page).toHaveURL(/\/account\/profile#documents$/);
  await expect(page.getByTestId('profile-documents')).toBeVisible();
});

test('tour package: city and package are chosen under Tours and booked at the package price', async ({ page, newCustomer }, testInfo) => {
  const customer = await newCustomer('tour');
  const when = pickupFor(testInfo, SLOT.tour, 6, 30);
  await openAs(page, customer, '/');

  const form = page.getByTestId('search-card');
  await form.getByTestId('search-tab-tours').click();
  await expect(form.getByTestId('search-service-package')).toHaveAttribute('aria-checked', 'true');
  await chooseOption(form.getByTestId('search-city'), { label: 'Kathmandu' });
  const pkg = await selectOptionOf(form.getByTestId('search-package'), { text: 'Kathmandu Valley Heritage Day' });
  await expect(pkg).toHaveText('Kathmandu Valley Heritage Day (day trip)');
  await chooseOption(form.getByTestId('search-package'), { text: 'Kathmandu Valley Heritage Day' });
  await pickDateTime(form, 'search-pickup-at', when, { alreadyOpen: true });
  await form.getByTestId('search-submit').click();

  await page.waitForURL(/\/search\?service=package/);
  await expect(page.getByTestId('search-summary')).toContainText('Tour package: Kathmandu Valley Heritage Day');
  await expect(card(page, 'Kora Compact').getByTestId('vehicle-price')).toHaveText(rupees(650_000));
  await expect(card(page, 'Trailmaster Scorpio').getByTestId('vehicle-price')).toHaveText(rupees(850_000));
  await card(page, 'Trailmaster Scorpio').getByTestId('vehicle-select').click();
  await page.waitForURL(/\/checkout\//);

  const booking = page.getByTestId('booking-summary');
  await expect(booking).toContainText('Tour package');
  await expect(booking).toContainText('PackageKathmandu Valley Heritage Day');
  await expect(booking.getByTestId('price-total')).toHaveText(rupees(850_000));
  await bookWithCash(page);
  await page.getByTestId('confirmation-view-booking').click();
  await expect(page.getByTestId('booking-detail').getByRole('heading', { level: 1 })).toHaveText('Kathmandu Valley Heritage Day');
});

test('by the hour: a class card on the home page fills the search, and the plan price is charged', async ({ page, newCustomer }, testInfo) => {
  const customer = await newCustomer('hourly');
  const when = pickupFor(testInfo, SLOT.hourly, 13, 0);
  await openAs(page, customer, '/');

  const classes = page.getByTestId('home-hourly').getByTestId('hourly-class-card');
  const carClass = classes.filter({ has: page.getByRole('heading', { name: 'Car/SUV', exact: true }) });
  await expect(carClass).toContainText(`from ${rupees(350_000)}`);
  await carClass.getByTestId('hourly-search-now').click();

  // The search card switches to hourly hire in that city and for that class.
  const form = page.getByTestId('search-card');
  await expect(form.getByTestId('search-service-hourly')).toHaveAttribute('aria-checked', 'true');
  await expect(chosenLabel(form.getByTestId('search-city'))).toHaveText('Kathmandu');
  await expect(chosenLabel(form.getByTestId('search-vehicle-type'))).toContainText('Car/SUV');
  await chooseOption(form.getByTestId('search-plan'), { label: '4 Hours / 40 Km' });
  await pickDateTime(form, 'search-pickup-at', when, { alreadyOpen: true });
  await form.getByTestId('search-submit').click();

  await page.waitForURL(/\/search\?service=hourly/);
  await expect(page.getByTestId('search-summary')).toContainText('By the hour: Kathmandu, 4 Hours / 40 Km');
  await expect(page.getByTestId('vehicle-card').first()).toBeVisible();
  for (const c of await page.getByTestId('vehicle-card').all()) await expect(c).toContainText('Car/SUV');
  await expect(card(page, 'Sagar Sedan').getByTestId('vehicle-price')).toHaveText(rupees(350_000));
  await card(page, 'Sagar Sedan').getByTestId('vehicle-select').click();
  await page.waitForURL(/\/checkout\//);

  const booking = page.getByTestId('booking-summary');
  await expect(booking).toContainText('By the hour');
  await expect(booking).toContainText('Kathmandu, 4 Hours / 40 Km');
  await expect(booking.getByTestId('price-total')).toHaveText(rupees(350_000));
  await bookWithCash(page);
});

test('hot deal: a deal is reserved for a time inside its window, booked at the deal price and then withdrawn', async ({ page, newCustomer }) => {
  const customer = await newCustomer('deal');
  await openAs(page, customer, '/hot-deals');

  // Seeded deal: the Lakeshore Sedan returning empty from Kathmandu to Pokhara, two days from now.
  const deal = page.getByTestId('deal-card').filter({ has: page.getByRole('heading', { name: 'Lakeshore Sedan' }) });
  await expect(deal.getByTestId('deal-route')).toHaveText(/Kathmandu\s*Pokhara/);
  await expect(deal.getByTestId('deal-price')).toHaveText(rupees(600_000));
  await deal.getByTestId('deal-select').click();

  const dialog = page.getByTestId('deal-time-dialog');
  const times = dialog.getByTestId('deal-pickup-at');
  // Every half hour from 6:00 AM to 6:00 PM Kathmandu time.
  const slots = await openSelect(times);
  await expect(slots).toHaveCount(25);
  await expect(slots.first()).toContainText('6:00 AM');
  await chooseOption(times, { index: 6 });
  await expect(chosenLabel(times)).toContainText('9:00 AM');
  await dialog.getByTestId('deal-confirm').click();
  await page.waitForURL(/\/checkout\//);

  const booking = page.getByTestId('booking-summary');
  await expect(booking).toContainText('Hot deal');
  await expect(booking).toContainText('Lakeshore Sedan');
  await expect(booking).toContainText('Pickup 9:00 AM');
  await expect(booking.getByTestId('price-total')).toHaveText(rupees(600_000));
  await bookWithCash(page);

  // A deal can be booked once: it is no longer offered.
  await page.goto('/hot-deals');
  await expect(page.getByTestId('deal-card').first()).toBeVisible();
  await expect(page.getByTestId('deal-card').filter({ has: page.getByRole('heading', { name: 'Lakeshore Sedan' }) })).toHaveCount(0);
});
