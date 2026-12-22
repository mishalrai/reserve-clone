import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { fleetScene, fleetTrip, ktmLocal, rowWith, searchTable, toast } from '../../support/admin';
import { Api } from '../../support/api';
import { bookingsOf, clearSetting, deleteContentPage, settingValue } from '../../support/db';
import { API_BASE } from '../../support/env';
import { expect, test } from '../../support/fixtures';
import { createStaff, openAdminAs, staffApi } from '../../support/staff';
import { DAY, ktmTime } from '../../support/time';
import { fillCheckoutContact, openAs, rupees } from '../../support/ui';

const MINUTE = 60_000;

// ───────────── settings ─────────────

async function saveHoldMinutes(page: Page, minutes: number): Promise<void> {
  const form = page.getByTestId('settings-form');
  await form.getByTestId('setting-holdMinutes').fill(String(minutes));
  await form.getByTestId('settings-save').click();
  const confirm = page.getByTestId('settings-confirm-dialog');
  // Only what changed is listed, and so only that is sent.
  await expect(confirm.getByTestId('settings-changes').locator('li')).toHaveText(['Checkout hold']);
  await confirm.getByTestId('settings-confirm-yes').click();
  await expect(toast(page)).toHaveText(/Settings saved\./);
  await expect(confirm).toBeHidden();
  await expect(form.getByTestId('setting-holdMinutes')).toHaveValue(String(minutes));
}

test('settings: the checkout hold is changed, a new customer hold uses it, and it is changed back', async ({ page, newCustomer }) => {
  // Five minutes instead of six: short enough to prove the change, and still inside what the
  // customer suite, running beside this test, expects of a fresh hold.
  const scene = await fleetScene();
  await scene.api.dispose();
  const owner = await createStaff('SUPER_ADMIN');
  /** How long a hold made right now lasts (a new customer each time: open holds per customer are limited). */
  const holdLength = async (pickup: Date): Promise<number> => {
    const api = await Api.as(await newCustomer('holdsetting'));
    try {
      const before = Date.now();
      const held = await api.hold(await fleetTrip(pickup), scene.vehicle.id);
      return new Date(held.holdExpiresAt!).getTime() - before;
    } finally {
      await api.dispose();
    }
  };

  try {
    await openAdminAs(page, owner, '/admin/settings');
    await expect(page.getByTestId('setting-holdMinutes')).toHaveValue('6');
    const six = await holdLength(ktmTime(30, 9, 0));
    expect(six).toBeGreaterThan(6 * MINUTE - 5_000);
    expect(six).toBeLessThanOrEqual(6 * MINUTE + 5_000);

    await saveHoldMinutes(page, 5);
    const five = await holdLength(ktmTime(32, 9, 0));
    expect(five).toBeGreaterThan(5 * MINUTE - 5_000);
    expect(five).toBeLessThanOrEqual(5 * MINUTE + 5_000);
    // The value survives a reload: it was stored, not just shown.
    await page.reload();
    await expect(page.getByTestId('setting-holdMinutes')).toHaveValue('5');

    await saveHoldMinutes(page, 6);
    const back = await holdLength(ktmTime(34, 9, 0));
    expect(back).toBeGreaterThan(6 * MINUTE - 5_000);
    expect(await settingValue('holdMinutes')).toBe(6);
  } finally {
    // Whatever happened above, the rest of the suite gets the six-minute hold back.
    if ((await settingValue('holdMinutes')) !== 6) await clearSetting('holdMinutes');
  }
});

test('settings: invalid values are refused, on the form and by the API with its own message, and nothing is stored', async ({ page }) => {
  const owner = await createStaff('SUPER_ADMIN');
  const before = await settingValue('advancePercent');
  await openAdminAs(page, owner, '/admin/settings');
  const form = page.getByTestId('settings-form');
  const original = await form.getByTestId('setting-advancePercent').inputValue();

  await test.step('the form stops values outside the allowed range', async () => {
    await form.getByTestId('setting-advancePercent').fill('95');
    await form.getByTestId('setting-maxUnpaidBookings').fill('2.5');
    await form.getByTestId('setting-supportEmail').fill('not-an-email');
    await form.getByTestId('settings-save').click();
    await expect(form.getByText('Advance payment must be between 5 and 90')).toBeVisible();
    await expect(form.getByText('Open unpaid bookings per customer must be a whole number')).toBeVisible();
    await expect(form.getByText('Enter a valid email address')).toBeVisible();
    await expect(page.getByTestId('settings-confirm-dialog')).toHaveCount(0);
  });

  await test.step('the API refuses the same values with a message naming the setting', async () => {
    const api = await staffApi(owner);
    try {
      const range = await api.raw('PATCH', '/admin/settings', { advancePercent: 95, holdMinutes: 1 });
      expect(range.status()).toBe(400);
      const body = (await range.json()) as { code: string; message: string[] };
      expect(body.code).toBe('INVALID_SETTINGS');
      expect(body.message).toHaveLength(2);
      expect(body.message.find((m) => m.startsWith('holdMinutes: '))).toMatch(/2/);
      expect(body.message.find((m) => m.startsWith('advancePercent: '))).toMatch(/90/);

      const shape = await api.raw('PATCH', '/admin/settings', { maxUnpaidBookings: 2.5 });
      expect(shape.status()).toBe(400);
      expect(JSON.stringify(await shape.json())).toContain('maxUnpaidBookings must be an integer number');

      const unknown = await api.raw('PATCH', '/admin/settings', { holdMinutes: 6, launchMissiles: true });
      expect(unknown.status()).toBe(400);
      const nothing = await api.raw('PATCH', '/admin/settings', {});
      expect(nothing.status()).toBe(400);
      expect(((await nothing.json()) as { message: string }).message).toBe('Nothing to change');
    } finally {
      await api.dispose();
    }
  });

  // Neither route changed anything.
  expect(await settingValue('advancePercent')).toEqual(before);
  await page.reload();
  await expect(page.getByTestId('setting-advancePercent')).toHaveValue(original);
  await expect(page.getByTestId('setting-holdMinutes')).toHaveValue(/^[56]$/);
});

// ───────────── promotions ─────────────

test('promotions: a code is created, a customer uses it at checkout, and the use shows in the admin list', async ({ page, browser, newCustomer }) => {
  test.slow();
  const scene = await fleetScene({ farePaisa: 500_000 });
  await scene.api.dispose();
  const code = `E2E${randomBytes(4).toString('hex').toUpperCase()}`;
  const finance = await createStaff('FINANCE_MANAGER');

  await test.step('finance creates a 10% code that can be used once in total', async () => {
    await openAdminAs(page, finance, '/admin/promotions');
    await page.getByTestId('promo-create').click();
    const dialog = page.getByTestId('promo-dialog');
    await dialog.getByTestId('promo-code').fill(code.toLowerCase());
    await dialog.getByTestId('promo-description').fill('End-to-end test code');
    await dialog.getByTestId('promo-value').fill('150');
    await dialog.getByTestId('promo-starts').fill(ktmLocal(new Date(Date.now() - DAY)));
    await dialog.getByTestId('promo-ends').fill(ktmLocal(new Date(Date.now() - 2 * DAY)));
    await dialog.getByTestId('promo-submit').click();
    await expect(dialog.getByText('The percentage must be between 1 and 100')).toBeVisible();
    await expect(dialog.getByText('The code must end after it starts')).toBeVisible();

    await dialog.getByTestId('promo-value').fill('10');
    await dialog.getByTestId('promo-max-discount').fill('400');
    await dialog.getByTestId('promo-min-amount').fill('1000');
    await dialog.getByTestId('promo-ends').fill(ktmLocal(new Date(Date.now() + 30 * DAY)));
    await dialog.getByTestId('promo-usage-limit').fill('1');
    await dialog.getByTestId('promo-submit').click();
    await expect(toast(page)).toHaveText(/Promo code saved\./);

    await searchTable(page, 'promos-search', code);
    const row = rowWith(page, 'promos-table', code);
    await expect(row).toHaveCount(1);
    // Stored in upper case whatever was typed.
    await expect(row.locator('td').first()).toContainText(code);
    await expect(row.locator('td').nth(1)).toHaveText(`10% (up to ${rupees(40_000)})`);
    await expect(row.locator('td').nth(3)).toHaveText('0 / 1');
    await expect(row.locator('td').nth(4)).toHaveText('0');
    await expect(row).toContainText('Active');
  });

  const customer = await newCustomer('promouser');
  const api = await Api.as(customer);
  const held = await api.hold(await fleetTrip(ktmTime(40, 9, 0)), scene.vehicle.id);
  await api.dispose();

  await test.step('a customer applies it at checkout and books', async () => {
    const context = await browser.newContext();
    const shop = await context.newPage();
    await openAs(shop, customer, `/checkout/${held.id}`);
    const summary = shop.getByTestId('booking-summary');
    await expect(summary.getByTestId('price-total')).toHaveText(rupees(500_000));
    await summary.getByTestId('promo-code').fill(code);
    await summary.getByTestId('promo-apply').click();
    await expect(summary.getByTestId('promo-applied')).toBeVisible();
    // 10% of Rs. 5,000 is Rs. 500, capped at the code's Rs. 400.
    await expect(summary.getByTestId('price-total')).toHaveText(rupees(460_000));
    await fillCheckoutContact(shop);
    await shop.getByTestId('checkout-book').click();
    await expect(shop.getByTestId('checkout-confirmation')).toBeVisible();
    await context.close();
    const [booked] = await bookingsOf(customer.email);
    expect(booked).toMatchObject({ status: 'PENDING_CONFIRMATION', promoDiscountPaisa: 40_000, totalPaisa: 460_000 });
  });

  await test.step('the use shows in the admin list and its redemptions', async () => {
    await page.reload();
    await searchTable(page, 'promos-search', code);
    const row = rowWith(page, 'promos-table', code);
    await expect(row.locator('td').nth(3)).toHaveText('1 / 1');
    await expect(row.locator('td').nth(4)).toHaveText('1');
    await row.getByTestId('promo-redemptions-open').click();
    const dialog = page.getByTestId('promo-redemptions-dialog');
    const use = dialog.getByTestId('promo-redemptions-row');
    await expect(use).toHaveCount(1);
    await expect(use).toContainText(held.reference);
    await expect(use).toContainText('Awaiting confirmation');
    await expect(use).toContainText(customer.id);
    await expect(use.locator('td').last()).toHaveText(rupees(40_000));
    await dialog.getByTestId('dialog-close').click();

    // Once used, the code itself can no longer be renamed.
    await row.getByTestId('promo-edit').click();
    await expect(page.getByTestId('promo-dialog').getByTestId('promo-code')).toBeDisabled();
    await page.getByTestId('promo-dialog').getByTestId('promo-cancel').click();
  });

  await test.step('its single use is spent: the next customer is told so', async () => {
    const other = await newCustomer('promolate');
    const otherApi = await Api.as(other);
    try {
      const next = await otherApi.hold(await fleetTrip(ktmTime(42, 9, 0)), scene.vehicle.id);
      const res = await otherApi.raw('POST', `/bookings/${next.id}/promo`, { code });
      expect(res.status()).toBe(400);
      expect((await res.json()) as { code: string; message: string }).toMatchObject({ code: 'PROMO_INVALID', message: 'This promo code has been fully used' });
    } finally {
      await otherApi.dispose();
    }
  });

  await test.step('deactivating it takes it out of use', async () => {
    const row = rowWith(page, 'promos-table', code);
    await row.getByTestId('promo-deactivate').click();
    await page.getByTestId('promo-deactivate-dialog').getByTestId('promo-deactivate-yes').click();
    await expect(toast(page)).toHaveText(/Promo code deactivated\./);
    await expect(row).toContainText('Inactive');
    await expect(row.getByTestId('promo-deactivate')).toHaveCount(0);
  });
});

// ───────────── content ─────────────

const HOSTILE = '<script>window.__e2eXss = 1</script>';
const BODY = `## Reach the desk\n\nCall **any time** or [see the terms](/terms).\n\n${HOSTILE}\n\n<img src="x" onerror="window.__e2eXss = 2">\n\n- First point\n- Second point`;

/** The Markdown was rendered, and the HTML inside it was not. */
async function expectRenderedAsText(page: Page, scope: ReturnType<Page['getByTestId']>): Promise<void> {
  await expect(scope.getByRole('heading', { name: 'Reach the desk' })).toBeVisible();
  await expect(scope.locator('strong')).toHaveText('any time');
  await expect(scope.getByRole('link', { name: 'see the terms' })).toHaveAttribute('href', '/terms');
  await expect(scope.locator('li')).toHaveText(['First point', 'Second point']);
  // The tags are on the page as characters a person can read…
  await expect(scope.getByText(HOSTILE, { exact: true })).toBeVisible();
  await expect(scope.getByText('<img src="x" onerror="window.__e2eXss = 2">', { exact: true })).toBeVisible();
  // …not as elements, and nothing in them ran.
  await expect(scope.locator('script')).toHaveCount(0);
  await expect(scope.locator('img')).toHaveCount(0);
  await expect(scope.locator('[onerror]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __e2eXss?: number }).__e2eXss)).toBeUndefined();
}

const publicPage = async (slug: string): Promise<number> => (await fetch(`${API_BASE}/content/pages/${slug}`)).status;

test('content: a page is created and published, renders on the public site with HTML shown as text, and leaves it when unpublished', async ({ page, browser }) => {
  test.slow();
  // "contact" is the one public page address the seed leaves without stored content.
  const slug = 'contact';
  await deleteContentPage(slug);
  const title = `Contact the desk ${randomBytes(3).toString('hex')}`;
  const editor = await createStaff('ADMIN');
  const context = await browser.newContext();
  const visitor = await context.newPage();

  try {
    await test.step('before it exists the public page shows the built-in copy', async () => {
      await visitor.goto(`/${slug}`);
      await expect(visitor.getByTestId(`content-${slug}`)).toHaveAttribute('data-source', 'fallback');
      expect(await publicPage(slug)).toBe(404);
    });

    await test.step('write the page; the preview shows Markdown rendered and HTML as text', async () => {
      await openAdminAs(page, editor, '/admin/content/pages');
      await page.getByTestId('content-page-create').click();
      const dialog = page.getByTestId('content-page-dialog');
      await dialog.getByTestId('content-page-slug').fill('Not A Slug!');
      await dialog.getByTestId('content-page-title').fill(title);
      await dialog.getByTestId('content-page-body').fill(BODY);
      await dialog.getByTestId('content-page-submit').click();
      await expect(dialog.getByText('The address must be 2 to 60 lower-case letters, digits or dashes')).toBeVisible();
      await dialog.getByTestId('content-page-slug').fill(slug);

      await dialog.getByTestId('content-page-preview').click();
      await expectRenderedAsText(page, dialog.getByTestId('content-page-preview-pane'));
      await dialog.getByTestId('content-page-write').click();
      await expect(dialog.getByTestId('content-page-body')).toHaveValue(BODY);

      // New pages are drafts unless published on purpose.
      await expect(dialog.getByTestId('content-page-published')).not.toBeChecked();
      await dialog.getByTestId('content-page-published').check();
      await dialog.getByTestId('content-page-submit').click();
      await expect(toast(page)).toHaveText(/Page saved\./);
      const row = rowWith(page, 'content-pages-table', title);
      await expect(row).toHaveCount(1);
      await expect(row).toContainText(`/${slug}`);
      await expect(row).toContainText('Published');
    });

    await test.step('it renders on the public site', async () => {
      await visitor.goto(`/${slug}`);
      const article = visitor.getByTestId(`content-${slug}`);
      await expect(article).toHaveAttribute('data-source', 'api');
      await expect(article.getByRole('heading', { level: 1 })).toHaveText(title);
      await expectRenderedAsText(visitor, article);
      expect(await publicPage(slug)).toBe(200);
    });

    await test.step('a second page cannot take the same address', async () => {
      await page.getByTestId('content-page-create').click();
      const dialog = page.getByTestId('content-page-dialog');
      await dialog.getByTestId('content-page-slug').fill(slug);
      await dialog.getByTestId('content-page-title').fill('Impostor');
      await dialog.getByTestId('content-page-submit').click();
      await expect(dialog.getByTestId('action-error')).toHaveText('A page with this slug already exists');
      await dialog.getByTestId('content-page-cancel').click();
    });

    await test.step('unpublished, it is gone from the public API and the site falls back to the built-in copy', async () => {
      await rowWith(page, 'content-pages-table', title).getByTestId('content-page-edit').click();
      const dialog = page.getByTestId('content-page-dialog');
      await expect(dialog.getByTestId('content-page-slug')).toBeDisabled();
      await expect(dialog.getByTestId('content-page-body')).toHaveValue(BODY);
      await dialog.getByTestId('content-page-published').uncheck();
      await dialog.getByTestId('content-page-submit').click();
      await expect(toast(page)).toHaveText(/Page saved\./);
      await expect(rowWith(page, 'content-pages-table', title)).toContainText('Draft');

      expect(await publicPage(slug)).toBe(404);
      await visitor.goto(`/${slug}`);
      const article = visitor.getByTestId(`content-${slug}`);
      await expect(article).toHaveAttribute('data-source', 'fallback');
      await expect(article).not.toContainText(title);
      await expect(article).not.toContainText('window.__e2eXss');
    });

    await test.step('delete it', async () => {
      await rowWith(page, 'content-pages-table', title).getByTestId('content-page-delete').click();
      await page.getByTestId('content-page-delete-dialog').getByTestId('content-page-delete-yes').click();
      await expect(toast(page)).toHaveText(/Page deleted\./);
      await expect(rowWith(page, 'content-pages-table', title)).toHaveCount(0);
    });
  } finally {
    await context.close();
    await deleteContentPage(slug);
  }
});

test('content: an unpublished page at a new address is 404 publicly, on the site and from the API', async ({ page, browser }) => {
  const slug = `e2e-draft-${randomBytes(4).toString('hex')}`;
  const editor = await createStaff('ADMIN');
  await openAdminAs(page, editor, '/admin/content/pages');
  await page.getByTestId('content-page-create').click();
  const dialog = page.getByTestId('content-page-dialog');
  await dialog.getByTestId('content-page-slug').fill(slug);
  await dialog.getByTestId('content-page-title').fill('Draft, not for the public');
  await dialog.getByTestId('content-page-body').fill('Internal wording, **not yet agreed**.');
  await dialog.getByTestId('content-page-submit').click();
  await expect(toast(page)).toHaveText(/Page saved\./);
  await searchTable(page, 'content-pages-search', slug);
  await expect(rowWith(page, 'content-pages-table', `/${slug}`)).toContainText('Draft');

  expect(await publicPage(slug)).toBe(404);
  const context = await browser.newContext();
  const visitor = await context.newPage();
  const res = await visitor.goto(`/${slug}`);
  expect(res!.status()).toBe(404);
  await expect(visitor.getByText('not yet agreed')).toHaveCount(0);
  await context.close();
  // Staff can still read it back.
  const api = await staffApi(editor);
  expect((await api.raw('GET', `/admin/content/pages/${slug}`)).status()).toBe(200);
  await api.dispose();
});

test('content: a page published at a new address is served on the public site', async ({ browser }) => {
  // APPLICATION BUG: the admin lets staff create a page at any address and lists it as "/<address>"
  // ("The page at /<address> is removed for good"), and the public API serves it once published,
  // but the website only has routes for five fixed addresses (about, contact, how-it-works,
  // privacy, terms). A page published anywhere else answers 404 on the site.
  const slug = `e2e-page-${randomBytes(4).toString('hex')}`;
  const editor = await createStaff('ADMIN');
  const api = await staffApi(editor);
  const created = await api.raw('POST', '/admin/content/pages', { slug, title: 'Refund policy', bodyMd: 'Refunds are **paid back** within seven days.', published: true });
  await api.dispose();
  expect(created.status()).toBe(201);
  // The API side works: the page is public there.
  expect(await publicPage(slug)).toBe(200);

  const context = await browser.newContext();
  const visitor = await context.newPage();
  try {
    const res = await visitor.goto(`/${slug}`);
    expect(res!.status(), `GET /${slug} on the public site`).toBe(200);
    await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Refund policy');
  } finally {
    await context.close();
  }
});
