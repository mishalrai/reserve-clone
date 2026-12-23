import fs from 'node:fs';
import path from 'node:path';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { Api, oneWay, searchUrl, searchVehicles, type Customer } from '../../support/api';
import { expect, test } from '../../support/fixtures';
import { pickupFor } from '../../support/time';
import { expectNoHorizontalOverflow, expectSignedIn, openAs } from '../../support/ui';

/**
 * Runs once per viewport project (390×844, 768×1024, 1280×800). Each page must fit the width,
 * keep its main action reachable, and gets a full-page screenshot under e2e/screenshots/.
 */
const SLOT = { search: 30, info: 31, checkout: 32, bookings: 33, detail: 34, drawer: 35 };
const SHOTS = path.resolve(__dirname, '..', '..', 'screenshots');

const isNarrow = (testInfo: TestInfo) => (testInfo.project.use.viewport?.width ?? 1280) < 1024;

async function shoot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const dir = path.join(SHOTS, testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true, animations: 'disabled' });
}

/** Scrolls to the control, as a customer would, and checks it is on screen, inside the width, and not covered. */
async function expectReachable(page: Page, control: Locator): Promise<void> {
  await control.scrollIntoViewIfNeeded();
  await expect(control).toBeVisible();
  await expect(control).toBeInViewport({ ratio: 0.9 }); // a tab may tuck 1px under its own underline
  const box = (await control.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(box.x, 'left edge inside the viewport').toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, 'right edge inside the viewport').toBeLessThanOrEqual(width);
  await control.click({ trial: true }); // nothing sits on top of it
}

async function holdFor(customer: Customer, when: Date, to = 'Pokhara') {
  const trip = await oneWay('Kathmandu', to, when);
  const api = await Api.as(customer);
  const vehicles = await searchVehicles(trip);
  const booking = await api.hold(trip, vehicles.items[0]!.vehicle.id);
  return { api, trip, booking };
}

test('home', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByTestId('search-from')).toHaveValue('Kathmandu');
  await expect(page.getByTestId('home-hot-deals').getByTestId('deal-card').first()).toBeVisible();
  await expect(page.getByTestId('home-hourly').getByTestId('hourly-class-card').first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectReachable(page, page.getByTestId('search-submit'));
  await expectReachable(page, page.getByTestId('search-pickup-at'));
  await expectReachable(page, page.getByTestId('home-explore-deals'));
  // The last thing on the page: the footer's links.
  await expectReachable(page, page.getByTestId('footer-terms'));

  // Once the search form has scrolled out of sight, a compact bar stands in for it: in the middle of the header on wide
  // screens (where it takes the place of the header links), in a strip under it on narrow ones.
  await expect(page.getByTestId('search-band')).toHaveAttribute('data-state', 'compact');
  const compact = isNarrow(testInfo) ? page.getByTestId('compact-strip').getByTestId('compact-search') : page.locator('#header-slot').getByTestId('compact-search');
  await expectReachable(page, compact.getByTestId('compact-where'));
  await expectReachable(page, compact.getByTestId('compact-submit'));
  await expectNoHorizontalOverflow(page);

  // Back at the top the whole form and the header links are there again.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByTestId('search-band')).toHaveAttribute('data-state', 'full');
  if (isNarrow(testInfo)) await expect(page.getByTestId('menu-toggle')).toBeVisible();
  else await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await shoot(page, testInfo, 'home');

  // The date picker opens inside the width too.
  await page.getByTestId('search-pickup-at').click();
  const popover = page.getByTestId('search-pickup-at-popover');
  await expect(popover).toBeVisible();
  const box = (await popover.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await expectNoHorizontalOverflow(page);
});

test('search results', async ({ page }, testInfo) => {
  const trip = await oneWay('Kathmandu', 'Pokhara', pickupFor(testInfo, SLOT.search));
  await page.goto(searchUrl(trip));
  await expect(page.getByTestId('vehicle-card').first()).toBeVisible();
  await expect(page.getByTestId('result-count')).toHaveText(/vehicles available/);
  await expectNoHorizontalOverflow(page);
  await expectReachable(page, page.getByTestId('vehicle-card').first().getByTestId('vehicle-select'));
  await expectReachable(page, page.getByTestId('vehicle-card').last().getByTestId('vehicle-select'));
  await expectReachable(page, page.getByTestId('search-change'));
  if (isNarrow(testInfo)) {
    await expectReachable(page, page.getByTestId('filter-open'));
    await expect(page.getByTestId('desktop-filters')).toBeHidden();
  } else {
    await expect(page.getByTestId('filter-open')).toBeHidden();
    await expectReachable(page, page.getByTestId('desktop-filters').getByTestId('filter-engine-electric'));
  }
  await shoot(page, testInfo, 'search-results');
});

test('vehicle information dialog', async ({ page }, testInfo) => {
  const trip = await oneWay('Kathmandu', 'Pokhara', pickupFor(testInfo, SLOT.info));
  await page.goto(searchUrl(trip));
  await page.getByTestId('vehicle-card').first().getByTestId('vehicle-info').click();
  const dialog = page.getByTestId('vehicle-info-dialog');
  await expect(dialog).toBeVisible();
  const viewport = page.viewportSize()!;
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.height).toBeLessThanOrEqual(viewport.height);
  await expectNoHorizontalOverflow(page);
  await expectReachable(page, dialog.getByTestId('vehicle-info-select'));
  for (const tab of ['vehicle', 'cost', 'terms'] as const) {
    await expectReachable(page, dialog.getByTestId(`info-tab-${tab}`));
    await dialog.getByTestId(`info-tab-${tab}`).click();
    await expect(dialog.getByTestId(`info-tab-${tab}`)).toHaveAttribute('aria-selected', 'true');
    // Nothing inside the dialog is wider than the dialog.
    const overflow = await dialog.getByRole('tabpanel').evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow, `"${tab}" tab content overflows sideways`).toBeLessThanOrEqual(0);
    await shoot(page, testInfo, `vehicle-info-${tab}`);
  }
  await expectReachable(page, dialog.getByTestId('dialog-close'));
  await dialog.getByTestId('dialog-close').click();
  await expect(dialog).toBeHidden();
});

test('checkout', async ({ page, newCustomer }, testInfo) => {
  const customer = await newCustomer('r-checkout');
  const { api, booking } = await holdFor(customer, pickupFor(testInfo, SLOT.checkout));
  await api.dispose();
  await openAs(page, customer, `/checkout/${booking.id}`);
  await expect(page.getByTestId('checkout-form')).toBeVisible();
  await expect(page.getByTestId('pay-method-cash')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectReachable(page, page.getByTestId('hold-countdown'));
  await expectReachable(page, page.getByTestId('promo-apply').locator('xpath=..').getByTestId('promo-code'));
  await expectReachable(page, page.getByTestId('checkout-phone'));
  await expectReachable(page, page.getByTestId('pay-method-connect_ips'));
  await expectReachable(page, page.getByTestId('checkout-book'));
  await shoot(page, testInfo, 'checkout');

  // Validation messages must not push the page wider either.
  await page.getByTestId('checkout-book').click();
  await expect(page.getByTestId('checkout-error-message')).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('bookings list', async ({ page, newCustomer }, testInfo) => {
  const customer = await newCustomer('r-bookings');
  const { api, booking } = await holdFor(customer, pickupFor(testInfo, SLOT.bookings));
  await api.confirm(booking.id);
  await api.dispose();
  await openAs(page, customer, '/account/bookings');
  await expect(page.getByTestId('booking-row')).toHaveCount(1);
  await expectNoHorizontalOverflow(page);
  await expectReachable(page, page.getByTestId('booking-row'));
  await expectReachable(page, page.getByTestId('bookings-show-cancelled'));
  await expectReachable(page, page.getByTestId('account-nav-profile'));
  await shoot(page, testInfo, 'bookings');
  await page.getByTestId('booking-row').click();
  await expect(page.getByTestId('booking-detail')).toBeVisible();
});

test('booking detail', async ({ page, newCustomer }, testInfo) => {
  const customer = await newCustomer('r-detail');
  const { api, booking } = await holdFor(customer, pickupFor(testInfo, SLOT.detail));
  await api.confirm(booking.id);
  await api.dispose();
  await openAs(page, customer, `/account/bookings/${booking.id}`);
  const detail = page.getByTestId('booking-detail');
  await expect(detail.getByTestId('booking-timeline')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectReachable(page, detail.getByTestId('back-to-bookings'));
  await expectReachable(page, detail.getByTestId('booking-cancel'));
  await shoot(page, testInfo, 'booking-detail');

  await detail.getByTestId('booking-cancel').click();
  const dialog = page.getByTestId('cancel-dialog');
  await expect(dialog.getByTestId('cancel-quote')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectReachable(page, dialog.getByTestId('cancel-confirm'));
  await shoot(page, testInfo, 'booking-cancel-dialog');
});

test('profile', async ({ page, newCustomer }, testInfo) => {
  const customer = await newCustomer('r-profile');
  await openAs(page, customer, '/account/profile');
  await expect(page.getByTestId('profile-email')).toHaveValue(customer.email);
  await expect(page.getByTestId('documents-empty')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.getByTestId('profile-name').fill('Responsive Rita');
  await expectReachable(page, page.getByTestId('profile-save'));
  await expectReachable(page, page.getByTestId('profile-phone-edit'));
  await expectReachable(page, page.getByTestId('document-file'));
  await expectReachable(page, page.getByTestId('document-upload'));
  await expectReachable(page, page.getByTestId('account-delete'));
  await expectReachable(page, page.getByTestId('account-logout'));
  await shoot(page, testInfo, 'profile');
});

test('navigation menu and filter drawer', async ({ page, newCustomer }, testInfo) => {
  const trip = await oneWay('Kathmandu', 'Pokhara', pickupFor(testInfo, SLOT.drawer));
  await page.goto(searchUrl(trip));
  await expect(page.getByTestId('vehicle-card').first()).toBeVisible();

  if (!isNarrow(testInfo)) {
    // Wide layout: no drawers; the links and filters are on the page.
    await expect(page.getByTestId('menu-toggle')).toBeHidden();
    await expect(page.getByTestId('filter-open')).toBeHidden();
    await expectReachable(page, page.getByTestId('header-signin'));
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Hot deals' }).click();
    await page.waitForURL(/\/hot-deals$/);
    return;
  }

  await test.step('filter drawer: choose an engine and a sort order, then show results', async () => {
    await page.getByTestId('filter-open').click();
    const drawer = page.getByTestId('filter-drawer');
    await expect(drawer).toBeVisible();
    const box = (await drawer.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await shoot(page, testInfo, 'filter-drawer');
    await drawer.getByTestId('mobile-filters').getByTestId('filter-engine-electric').check();
    // Wait for the first change to reach the address bar before making the second: two changes
    // made faster than that lose the first one (application bug, see tests/search-filters.spec.ts).
    await expect(page).toHaveURL(/engine=ELECTRIC/);
    await drawer.getByTestId('mobile-filters').getByTestId('sort-year_desc').check();
    await expectReachable(page, drawer.getByTestId('filter-apply'));
    await drawer.getByTestId('filter-apply').click();
    await expect(drawer).toBeHidden();
    await expect(page).toHaveURL(/engine=ELECTRIC/);
    await expect(page).toHaveURL(/sort=year_desc/);
    await expect(page.getByTestId('filter-open')).toContainText('(1)');
    await expect(page.getByTestId('vehicle-card')).toHaveCount(3);
    for (const card of await page.getByTestId('vehicle-card').all()) await expect(card).toContainText('Electric');
    await expectNoHorizontalOverflow(page);
  });

  await test.step('menu drawer, signed out: links and sign-in', async () => {
    await page.getByTestId('menu-toggle').click();
    const menu = page.getByTestId('mobile-menu');
    await expect(menu).toBeVisible();
    await shoot(page, testInfo, 'menu-drawer');
    for (const name of ['Hot deals', 'How it works', 'FAQ', 'Contact']) await expect(menu.getByRole('link', { name })).toBeVisible();
    await expectReachable(page, menu.getByTestId('drawer-register'));
    await menu.getByTestId('drawer-signin').click();
    await expect(menu).toBeHidden();
    await expect(page.getByTestId('auth-dialog')).toBeVisible();
    await expectReachable(page, page.getByTestId('auth-dialog').getByTestId('auth-submit'));
    await expectNoHorizontalOverflow(page);
    await shoot(page, testInfo, 'sign-in-dialog');
    await page.getByTestId('auth-dialog').getByTestId('dialog-close').click();
    await expect(page.getByTestId('auth-dialog')).toBeHidden();
  });

  await test.step('menu drawer, signed in: account links, navigation closes the drawer, log out', async () => {
    const customer = await newCustomer('r-menu', 'Menu Mina');
    await openAs(page, customer, '/');
    await page.getByTestId('menu-toggle').click();
    const menu = page.getByTestId('mobile-menu');
    await expect(menu).toContainText('Menu Mina');
    await menu.getByRole('link', { name: 'My bookings' }).click();
    await page.waitForURL(/\/account\/bookings$/);
    await expect(menu).toBeHidden();
    await expectSignedIn(page);
    await page.getByTestId('menu-toggle').click();
    await menu.getByRole('button', { name: 'Log out' }).click();
    await expect(page.getByTestId('toast')).toContainText('You are signed out.');
    await page.waitForURL(/\/$/);
    await expect(page.getByTestId('header-bell')).toHaveCount(0);
  });
});
