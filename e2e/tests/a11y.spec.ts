import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import { Api, oneWay, searchUrl, searchVehicles, type Customer } from '../support/api';
import { expect, test } from '../support/fixtures';
import { pickupFor } from '../support/time';
import { openAs } from '../support/ui';

/**
 * axe-core over the key customer pages, in every state a customer normally sees them.
 * Only serious and critical findings count.
 *
 * Each page is checked twice:
 *   "… no serious or critical violations"      the real requirement, never weakened. Where the
 *                                               application currently breaks it, the test is
 *                                               marked test.fail() with the axe rule ids, so it
 *                                               starts passing (and must be un-marked) when fixed.
 *   "… nothing beyond the known violations"    guards against new problems on a page that is
 *                                               already marked as failing.
 *
 * KNOWN APPLICATION BUGS (rule ids):
 *   definition-list, dlitem       The price breakdown (CostBreakdown) puts its "Total price" row
 *                                 inside an extra <div> within the <dl>, so that <dt>/<dd> pair
 *                                 is not in a valid definition-list group. Seen in the vehicle
 *                                 information "Cost breakdown" tab, the checkout booking summary
 *                                 and the booking detail payment card.
 *   label-content-name-mismatch   The header account button shows the customer's initials but
 *                                 its accessible name is "Account menu for <full name>", which
 *                                 does not contain the visible text (WCAG 2.5.3). On every
 *                                 signed-in page at desktop width.
 */
const SLOT = { search: 40, checkout: 41, bookings: 42, info: 43 };
const DL = ['definition-list', 'dlitem'];
const NAME = ['label-content-name-mismatch'];

interface Finding {
  state: string;
  rule: string;
  impact: string;
  help: string;
  nodes: string[];
}

async function seriousViolations(page: Page, state: string): Promise<Finding[]> {
  const results = await new AxeBuilder({ page })
    // The Next.js development toolbar is not part of the site.
    .exclude('nextjs-portal')
    .analyze();
  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({ state, rule: v.id, impact: v.impact!, help: v.help, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 8) }));
}

interface Ctx {
  page: Page;
  newCustomer: (tag?: string, fullName?: string) => Promise<Customer>;
  testInfo: TestInfo;
  /** Pickup hour for this run of the scenario, so its two runs never want the same vehicle. */
  hour: number;
  /** Scans the page as it is now. */
  scan: (state: string) => Promise<void>;
}

interface Scenario {
  name: string;
  /** axe rule ids the application is known to violate here. Empty: the page must be clean. */
  known: string[];
  run: (ctx: Ctx) => Promise<void>;
}

const scenarios: Scenario[] = [];
const scenario = (name: string, known: string[], run: Scenario['run']) => scenarios.push({ name, known, run });

scenario('home page', [], async ({ page, scan }) => {
  await page.goto('/');
  await expect(page.getByTestId('search-from')).toHaveValue('Kathmandu');
  await expect(page.getByTestId('home-hot-deals').getByTestId('deal-card').first()).toBeVisible();
  await expect(page.getByTestId('home-hourly').getByTestId('hourly-class-card').first()).toBeVisible();
  await scan('home');
});

scenario('home page with the place suggestions and the date picker open', [], async ({ page, scan }) => {
  await page.goto('/');
  await expect(page.getByTestId('search-from')).toHaveValue('Kathmandu');
  await page.getByTestId('search-to').click();
  await expect(page.getByTestId('search-to-options').getByTestId('location-option').first()).toBeVisible();
  await scan('place suggestions');
  await page.getByTestId('search-pickup-at').click();
  await expect(page.getByTestId('search-pickup-at-popover')).toBeVisible();
  await scan('date picker');
});

scenario('search results', [], async ({ page, scan, testInfo, hour }) => {
  await page.goto(searchUrl(await oneWay('Kathmandu', 'Pokhara', pickupFor(testInfo, SLOT.search, hour))));
  await expect(page.getByTestId('vehicle-card').first()).toBeVisible();
  await scan('search results');
});

scenario('vehicle information dialog', DL, async ({ page, scan, testInfo, hour }) => {
  await page.goto(searchUrl(await oneWay('Kathmandu', 'Pokhara', pickupFor(testInfo, SLOT.info, hour))));
  await page.getByTestId('vehicle-card').first().getByTestId('vehicle-info').click();
  const dialog = page.getByTestId('vehicle-info-dialog');
  for (const tab of ['vehicle', 'cost', 'terms']) {
    await dialog.getByTestId(`info-tab-${tab}`).click();
    await expect(dialog.getByTestId(`info-tab-${tab}`)).toHaveAttribute('aria-selected', 'true');
    await scan(`vehicle information, ${tab} tab`);
  }
});

scenario('checkout', [...DL, ...NAME], async ({ page, newCustomer, scan, testInfo, hour }) => {
  const customer = await newCustomer('a11y-checkout');
  const trip = await oneWay('Kathmandu', 'Pokhara', pickupFor(testInfo, SLOT.checkout, hour));
  const api = await Api.as(customer);
  const booking = await api.hold(trip, (await searchVehicles(trip)).items[0]!.vehicle.id);
  await api.dispose();
  await openAs(page, customer, `/checkout/${booking.id}`);
  await expect(page.getByTestId('checkout-form')).toBeVisible();
  await expect(page.getByTestId('pay-method-cash')).toBeVisible();
  await expect(page.getByTestId('hold-countdown')).toHaveText(/^\d:\d\d$/);
  await scan('checkout');

  // And with online payment chosen and validation errors on screen.
  await page.getByTestId('pay-method-connect_ips').check();
  await page.getByTestId('checkout-book').click();
  await expect(page.getByTestId('checkout-error-message')).toBeVisible();
  await scan('checkout with errors');
});

scenario('sign-in dialog', [], async ({ page, scan }) => {
  await page.goto('/');
  await page.getByTestId('header-signin').click();
  const dialog = page.getByTestId('auth-dialog');
  await expect(dialog.getByTestId('auth-screen-signin')).toBeVisible();
  await scan('sign-in dialog');
  await dialog.getByTestId('auth-submit').click();
  await expect(dialog.getByText('Password is required')).toBeVisible();
  await scan('sign-in dialog with errors');
  await dialog.getByTestId('auth-to-register').click();
  await expect(dialog.getByTestId('auth-screen-register')).toBeVisible();
  await scan('register dialog');
  await dialog.getByTestId('auth-to-signin').click();
  await dialog.getByTestId('auth-use-code').click();
  await expect(dialog.getByTestId('auth-screen-otp')).toBeVisible();
  await scan('one-time code dialog');
});

scenario('my bookings and booking detail', [...DL, ...NAME], async ({ page, newCustomer, scan, testInfo, hour }) => {
  const customer = await newCustomer('a11y-bookings');
  const trip = await oneWay('Kathmandu', 'Pokhara', pickupFor(testInfo, SLOT.bookings, hour));
  const api = await Api.as(customer);
  const booking = await api.hold(trip, (await searchVehicles(trip)).items[0]!.vehicle.id);
  await api.confirm(booking.id);
  await api.dispose();
  await openAs(page, customer, '/account/bookings');
  await expect(page.getByTestId('booking-row')).toHaveCount(1);
  await scan('my bookings');

  await page.getByTestId('booking-row').click();
  await expect(page.getByTestId('booking-detail').getByTestId('booking-timeline')).toBeVisible();
  await scan('booking detail');
  await page.getByTestId('booking-cancel').click();
  await expect(page.getByTestId('cancel-dialog').getByTestId('cancel-quote')).toBeVisible();
  await scan('cancel dialog');
});

scenario('my bookings, empty', NAME, async ({ page, newCustomer, scan }) => {
  await openAs(page, await newCustomer('a11y-empty'), '/account/bookings');
  await expect(page.getByTestId('empty-state')).toBeVisible();
  await scan('my bookings (empty)');
});

scenario('profile', NAME, async ({ page, newCustomer, scan }) => {
  const customer = await newCustomer('a11y-profile');
  await openAs(page, customer, '/account/profile');
  await expect(page.getByTestId('profile-email')).toHaveValue(customer.email);
  await expect(page.getByTestId('documents-empty')).toBeVisible();
  await scan('profile');
});

for (const s of scenarios) {
  const collect = async (page: Page, newCustomer: Ctx['newCustomer'], testInfo: TestInfo, hour: number): Promise<Finding[]> => {
    const found: Finding[] = [];
    await s.run({ page, newCustomer, testInfo, hour, scan: async (state) => void found.push(...(await seriousViolations(page, state))) });
    return found;
  };

  test(`${s.name}: no serious or critical violations`, async ({ page, newCustomer }, testInfo) => {
    test.fail(s.known.length > 0, `Application bug, axe rules: ${s.known.join(', ')} (see the note at the top of this file)`);
    const found = await collect(page, newCustomer, testInfo, 9);
    expect(found, `serious or critical accessibility violations\n${JSON.stringify(found, null, 2)}`).toEqual([]);
  });

  if (s.known.length > 0) {
    test(`${s.name}: nothing beyond the known violations (${s.known.join(', ')})`, async ({ page, newCustomer }, testInfo) => {
      const found = await collect(page, newCustomer, testInfo, 14);
      const unexpected = found.filter((f) => !s.known.includes(f.rule));
      expect(unexpected, `new accessibility violations\n${JSON.stringify(unexpected, null, 2)}`).toEqual([]);
      // Keeps the list honest: a rule that no longer fires must be taken off it.
      expect([...new Set(found.map((f) => f.rule))].sort()).toEqual([...s.known].sort());
    });
  }
}
