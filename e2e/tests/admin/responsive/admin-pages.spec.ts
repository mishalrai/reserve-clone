import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { bookWithCash, fleetScene, fleetTrip, isNarrow, ops } from '../../../support/admin';
import type { Customer } from '../../../support/api';
import { expect, test } from '../../../support/fixtures';
import { createStaff, mfaCode, openAdminAs, submitStaffPassword, type Staff } from '../../../support/staff';
import { ktmTime } from '../../../support/time';
import { expectNoHorizontalOverflow } from '../../../support/ui';

/**
 * The admin dashboard at 390×844, 768×1024 and 1280×800 (one run per viewport project).
 *
 *   "layout: …"   the page fits the width, its main control can be reached, and a full-page
 *                 screenshot is saved under e2e/screenshots/<project>/admin-….png.
 *   "axe: … has no serious or critical violations"
 *                 the real requirement, never weakened. Where the application breaks it the
 *                 test is marked test.fail() with the axe rule ids (see KNOWN), so it starts
 *                 passing, and must be un-marked, when the application is fixed.
 *   "axe: … nothing beyond the known violations"
 *                 only for a page already marked as failing: guards against new problems.
 */
const SHOTS = path.resolve(__dirname, '..', '..', '..', 'screenshots');

type PageKey = 'sign-in' | 'dashboard' | 'bookings' | 'booking-detail' | 'vehicle-form' | 'reports' | 'drawer';

/**
 * KNOWN APPLICATION BUGS (axe rule ids per page, optionally only at some widths):
 *
 *   color-contrast   The group headings in the admin navigation ("Operations", "Fleet",
 *                    "Catalogue & pricing", "Finance", "Content", "System": 11px bold upper-case
 *                    in the `text-muted` colour on the white panel) are below the 4.5:1 contrast
 *                    WCAG 1.4.3 asks of small text. The navigation is on every admin page: in the
 *                    sidebar at 1280px, and in the drawer once it is opened at 390px and 768px.
 */
const KNOWN: Partial<Record<PageKey, { rule: string; narrowOnly?: boolean; wideOnly?: boolean }[]>> = {};

const knownFor = (key: PageKey, testInfo: TestInfo): string[] => {
  const narrow = (testInfo.project.use.viewport?.width ?? 1280) < 1024;
  return (KNOWN[key] ?? []).filter((k) => (k.narrowOnly ? narrow : k.wideOnly ? !narrow : true)).map((k) => k.rule);
};

async function shoot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const dir = path.join(SHOTS, testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(dir, `admin-${name}.png`), fullPage: true, animations: 'disabled' });
}

/** Scrolls to the control, as a person would, and checks it is on screen, inside the width, and not covered. */
async function expectReachable(page: Page, control: Locator): Promise<void> {
  await control.scrollIntoViewIfNeeded();
  await expect(control).toBeVisible();
  const box = (await control.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(box.x, 'left edge inside the viewport').toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, 'right edge inside the viewport').toBeLessThanOrEqual(width);
  await control.click({ trial: true }); // nothing sits on top of it
}

interface Finding {
  rule: string;
  impact: string;
  help: string;
  nodes: string[];
}

async function seriousViolations(page: Page): Promise<Finding[]> {
  const results = await new AxeBuilder({ page })
    // The Next.js development toolbar is not part of the site.
    .exclude('nextjs-portal')
    .analyze();
  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({ rule: v.id, impact: v.impact!, help: v.help, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 8) }));
}

interface Ctx {
  page: Page;
  newCustomer: (tag?: string, fullName?: string) => Promise<Customer>;
}

interface Screen {
  key: PageKey;
  name: string;
  /** Only exists below 1024px. */
  narrowOnly?: boolean;
  /** Brings the page to the state staff normally see it in and returns its main control. */
  open: (ctx: Ctx) => Promise<Locator>;
}

const asAdmin = async (page: Page, target: string): Promise<Staff> => {
  const staff = await createStaff('ADMIN');
  await openAdminAs(page, staff, target);
  return staff;
};

const SCREENS: Screen[] = [
  {
    key: 'sign-in',
    name: 'sign-in',
    open: async ({ page }) => {
      await page.goto('/admin/sign-in');
      await expect(page.getByTestId('admin-sign-in')).toBeVisible();
      return page.getByTestId('admin-sign-in-submit');
    },
  },
  {
    key: 'dashboard',
    name: 'dashboard',
    open: async ({ page }) => {
      await asAdmin(page, '/admin');
      await expect(page.getByTestId('dashboard')).toBeVisible();
      await expect(page.getByTestId('dash-bookings-today-value')).toHaveText(/^\d+$/);
      return page.getByTestId('dash-pending-confirmations');
    },
  },
  {
    key: 'bookings',
    name: 'bookings list',
    open: async ({ page, newCustomer }) => {
      // At least one row, whatever else is running.
      const scene = await fleetScene();
      await bookWithCash(await newCustomer('adminlist'), scene.vehicle.id, await fleetTrip(ktmTime(20, 9, 0)));
      await scene.api.dispose();
      await asAdmin(page, '/admin/bookings');
      await expect(page.getByTestId('bookings-table-row').first()).toBeVisible();
      return page.getByTestId('bookings-search-go');
    },
  },
  {
    key: 'booking-detail',
    name: 'booking detail',
    open: async ({ page, newCustomer }) => {
      const scene = await fleetScene();
      const booking = await bookWithCash(await newCustomer('admindetail'), scene.vehicle.id, await fleetTrip(ktmTime(20, 9, 0)));
      // Approved and part-paid, so the page carries its payments table, timeline and every action.
      await ops.approve(scene.api, booking.id);
      await ops.cash(scene.api, booking.id, 100_000);
      await scene.api.dispose();
      await asAdmin(page, `/admin/bookings/${booking.id}`);
      await expect(page.getByTestId('booking-detail')).toHaveAttribute('data-status', 'CONFIRMED');
      await expect(page.getByTestId('booking-payments-row')).toHaveCount(1);
      return page.getByTestId('booking-cancel');
    },
  },
  {
    key: 'vehicle-form',
    name: 'vehicle form',
    open: async ({ page }) => {
      await asAdmin(page, '/admin/fleet/vehicles/new');
      await expect(page.getByTestId('vehicle-form')).toHaveAttribute('aria-busy', 'false');
      // With its validation messages showing, the form is at its tallest and widest.
      await page.getByTestId('vehicle-save').click();
      await expect(page.getByTestId('vehicle-form').getByText('Supplier is required')).toBeVisible();
      return page.getByTestId('vehicle-save');
    },
  },
  {
    key: 'reports',
    name: 'reports',
    open: async ({ page, newCustomer }) => {
      const scene = await fleetScene();
      const booking = await bookWithCash(await newCustomer('adminreport'), scene.vehicle.id, await fleetTrip(ktmTime(20, 9, 0)));
      await ops.approve(scene.api, booking.id);
      await ops.cash(scene.api, booking.id, booking.price.totalPaisa);
      await scene.api.dispose();
      await asAdmin(page, '/admin/reports');
      // Revenue is the widest report; today has at least the payment made above.
      await page.getByTestId('report-pick-revenue').click();
      await page.getByTestId('report-run').click();
      await expect(page.getByTestId('report-result')).toHaveAttribute('data-report', 'revenue');
      await expect(page.getByTestId('report-table-row').first()).toBeVisible();
      return page.getByTestId('report-csv');
    },
  },
  {
    key: 'drawer',
    name: 'navigation drawer (open)',
    narrowOnly: true,
    open: async ({ page }) => {
      await asAdmin(page, '/admin');
      await expect(page.getByTestId('dashboard')).toBeVisible();
      await page.getByTestId('admin-menu').click();
      await expect(page.getByTestId('admin-drawer')).toBeVisible();
      return page.getByTestId('admin-drawer').getByTestId('admin-nav-bookings');
    },
  },
];

for (const screen of SCREENS) {
  test(`layout: admin ${screen.name} fits the width and its main control is reachable`, async ({ page, newCustomer }, testInfo) => {
    test.skip(!!screen.narrowOnly && !isNarrow(page), 'There is no drawer at this width');
    const control = await screen.open({ page, newCustomer });
    await expectNoHorizontalOverflow(page);
    await expectReachable(page, control);
    if (screen.key !== 'sign-in' && screen.key !== 'drawer') {
      // The chrome adapts: a sidebar when there is room, a menu button when there is not.
      if (isNarrow(page)) {
        await expect(page.getByTestId('admin-sidebar')).toBeHidden();
        await expectReachable(page, page.getByTestId('admin-menu'));
      } else {
        await expect(page.getByTestId('admin-sidebar')).toBeVisible();
        await expect(page.getByTestId('admin-menu')).toBeHidden();
      }
      await expectReachable(page, page.getByTestId('admin-sign-out'));
    }
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expectNoHorizontalOverflow(page);
    await shoot(page, testInfo, screen.key === 'drawer' ? 'drawer-open' : screen.key);
  });

  test(`axe: admin ${screen.name} has no serious or critical violations`, async ({ page, newCustomer }, testInfo) => {
    test.skip(!!screen.narrowOnly && !isNarrow(page), 'There is no drawer at this width');
    const known = knownFor(screen.key, testInfo);
    await screen.open({ page, newCustomer });
    const found = await seriousViolations(page);
    await testInfo.attach('axe-violations.json', { body: JSON.stringify(found, null, 2), contentType: 'application/json' });
    // Marked only now, so a failure to open the page is never mistaken for the known violation.
    test.fail(known.length > 0, `Known application accessibility bugs (axe rules): ${known.join(', ')}`);
    expect(found.map((f) => `${f.rule}: ${f.help} [${f.nodes.join(' | ')}]`)).toEqual([]);
  });

  test(`axe: admin ${screen.name} has nothing beyond the known violations`, async ({ page, newCustomer }, testInfo) => {
    const known = knownFor(screen.key, testInfo);
    test.skip(known.length === 0 || (!!screen.narrowOnly && !isNarrow(page)), 'Nothing is known to be wrong here; the strict test covers it');
    await screen.open({ page, newCustomer });
    const found = await seriousViolations(page);
    expect([...new Set(found.map((f) => f.rule))].filter((r) => !known.includes(r))).toEqual([]);
    // If a known rule stops being reported the bug has been fixed: take it out of KNOWN.
    for (const rule of known) expect(found.map((f) => f.rule), `"${rule}" is listed as known but was not reported`).toContain(rule);
  });
}

test('layout: the second-factor screens (code, enrolment secret, recovery codes) fit the width', async ({ page }, testInfo) => {
  const enrolled = await createStaff('SUPPORT_AGENT');
  await page.goto('/admin/sign-in');
  await submitStaffPassword(page, enrolled);
  await expect(page.getByTestId('admin-mfa-verify')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectReachable(page, page.getByTestId('admin-mfa-submit'));
  await shoot(page, testInfo, 'sign-in-code');
  await page.getByTestId('admin-mfa-sign-out').click();

  // The long secret and setup address must wrap, not push the page wide.
  const fresh = await createStaff('SUPPORT_AGENT', { mfa: false });
  await submitStaffPassword(page, fresh);
  const enrol = page.getByTestId('admin-mfa-enrol');
  await expect(enrol.getByTestId('admin-mfa-uri')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await shoot(page, testInfo, 'sign-in-enrol');
  const secret = (await enrol.getByTestId('admin-mfa-secret').innerText()).trim();
  await enrol.getByTestId('admin-mfa-code').fill(await mfaCode(secret));
  await enrol.getByTestId('admin-mfa-submit').click();
  await expect(page.getByTestId('admin-recovery-codes').locator('li')).toHaveCount(8);
  await expectNoHorizontalOverflow(page);
  await expectReachable(page, page.getByTestId('admin-recovery-saved'));
  await shoot(page, testInfo, 'sign-in-recovery');
});

test('navigation: a drawer on narrow screens, a sidebar on wide ones', async ({ page }, testInfo) => {
  const staff = await createStaff('ADMIN');
  await openAdminAs(page, staff, '/admin');
  const sidebar = page.getByTestId('admin-sidebar');
  const menu = page.getByTestId('admin-menu');
  const drawer = page.getByTestId('admin-drawer');

  if (!isNarrow(page)) {
    await expect(sidebar).toBeVisible();
    await expect(menu).toBeHidden();
    await expect(sidebar.getByTestId('admin-nav-dashboard')).toHaveAttribute('aria-current', 'page');
    await sidebar.getByTestId('admin-nav-bookings').click();
    await expect(page).toHaveURL(/\/admin\/bookings$/);
    await expect(sidebar.getByTestId('admin-nav-bookings')).toHaveAttribute('aria-current', 'page');
    // The sidebar stays put while the content scrolls.
    const before = await sidebar.boundingBox();
    await page.mouse.wheel(0, 600);
    expect((await sidebar.boundingBox())!.y).toBe(before!.y);
    return;
  }

  await expect(sidebar).toBeHidden();
  await expect(drawer).toHaveCount(0);
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await menu.click();
  await expect(drawer).toBeVisible();
  await expect(drawer).toHaveRole('dialog');
  await expectNoHorizontalOverflow(page);
  // Every section the role has is in the drawer and inside the screen.
  const links = drawer.locator('[data-testid^="admin-nav-"]');
  expect(await links.count()).toBeGreaterThan(15);
  await expect(drawer.getByTestId('admin-nav-dashboard')).toHaveAttribute('aria-current', 'page');
  const box = (await drawer.getByTestId('admin-nav-bookings').boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  // The last item can be scrolled to.
  await drawer.getByTestId('admin-nav-audit').scrollIntoViewIfNeeded();
  await expect(drawer.getByTestId('admin-nav-audit')).toBeInViewport();
  await shoot(page, testInfo, 'drawer');

  // Escape closes it and hands focus back to the button that opened it.
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(menu).toBeFocused();

  // Choosing a section navigates and closes the drawer.
  await menu.click();
  await drawer.getByTestId('admin-nav-bookings').click();
  await expect(page).toHaveURL(/\/admin\/bookings$/);
  await expect(drawer).toHaveCount(0);
  await expect(page.getByTestId('admin-page-title')).toHaveText('Bookings');

  // The close button works too, and the page behind is reachable again.
  await menu.click();
  await drawer.getByTestId('dialog-close').click();
  await expect(drawer).toHaveCount(0);
  await expectReachable(page, page.getByTestId('bookings-search-go'));
});

test('dialogs fit a narrow screen: the cash form on a booking', async ({ page, newCustomer }, testInfo) => {
  const scene = await fleetScene();
  const booking = await bookWithCash(await newCustomer('admindialog'), scene.vehicle.id, await fleetTrip(ktmTime(20, 9, 0)));
  await scene.api.dispose();
  await openAdminAs(page, await createStaff('ADMIN'), `/admin/bookings/${booking.id}`);
  await page.getByTestId('booking-cash').click();
  const dialog = page.getByTestId('booking-cash-dialog');
  await expect(dialog).toBeVisible();
  await expectNoHorizontalOverflow(page);
  for (const id of ['booking-cash-amount', 'booking-cash-cancel', 'booking-cash-submit']) {
    const box = (await dialog.getByTestId(id).boundingBox())!;
    expect(box.x, id).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, id).toBeLessThanOrEqual(page.viewportSize()!.width);
    await dialog.getByTestId(id).click({ trial: true });
  }
  await shoot(page, testInfo, 'cash-dialog');
});
