import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { signInContext, type Customer } from './api';
import { dayKey, timeLabel } from './time';

/** The header shows the notification bell only once the session has been restored. */
export async function expectSignedIn(page: Page): Promise<void> {
  await expect(page.getByTestId('header-bell')).toBeVisible();
}

/** Signed out and settled: the header has finished its session check and offers sign-in. */
export async function expectSignedOut(page: Page): Promise<void> {
  await expect(page.getByTestId('header-bell')).toHaveCount(0);
  const desktop = page.getByTestId('header-signin');
  if (await page.getByTestId('menu-toggle').isVisible()) {
    // Narrow layouts keep the sign-in buttons in the drawer.
    await page.getByTestId('menu-toggle').click();
    await expect(page.getByTestId('drawer-signin')).toBeVisible();
    await page.getByTestId('mobile-menu').getByTestId('dialog-close').click();
    await expect(page.getByTestId('mobile-menu')).toBeHidden();
  } else {
    await expect(desktop).toBeVisible();
  }
}

/** Signs the context in through the API (cookie only) and opens a page as that customer. */
export async function openAs(page: Page, customer: Pick<Customer, 'email' | 'password'>, path = '/'): Promise<void> {
  await signInContext(page.context(), customer);
  await page.goto(path);
  await expectSignedIn(page);
}

/** Fills whichever sign-in form is on screen (dialog or /sign-in page) and submits it. */
export async function submitSignIn(page: Page, email: string, password: string): Promise<void> {
  const form = page.getByTestId('auth-screen-signin');
  await expect(form).toBeVisible();
  await form.getByTestId('auth-email').fill(email);
  await form.getByTestId('auth-password').fill(password);
  await form.getByTestId('auth-submit').click();
}

export async function signOutFromHeader(page: Page): Promise<void> {
  await page.getByTestId('account-menu').click();
  await page.getByTestId('logout').click();
}

/** Types into a location box and picks the suggestion whose name is exactly `name`. */
export async function chooseLocation(page: Page, testId: 'search-from' | 'search-to', name: string): Promise<void> {
  const input = page.getByTestId(testId);
  await input.click();
  await input.fill(name);
  const option = page
    .getByTestId(`${testId}-options`)
    .getByTestId('location-option')
    .filter({ has: page.getByText(name, { exact: true }) });
  await option.first().click();
  await expect(input).toHaveValue(name);
}

/**
 * Picks a Kathmandu date and time in a date-time picker.
 * `alreadyOpen`: the form opens the next picker by itself after the previous field is filled
 * (destination → pickup, pickup → return), so the trigger must not be clicked again.
 */
export async function pickDateTime(scope: Page | Locator, testId: string, when: Date, opts: { alreadyOpen?: boolean } = {}): Promise<void> {
  const trigger = scope.getByTestId(testId);
  const popover = scope.getByTestId(`${testId}-popover`);
  if (!opts.alreadyOpen) await trigger.click();
  await expect(popover).toBeVisible();
  const day = popover.locator(`[data-day="${dayKey(when)}"]`);
  // The calendar opens on the current month; step forward until the target day is shown.
  for (let i = 0; i < 14 && (await day.count()) === 0; i++) {
    const shown = await popover.locator('p[aria-live="polite"]').innerText();
    await popover.getByRole('button', { name: 'Next month' }).click();
    await expect(popover.locator('p[aria-live="polite"]')).not.toHaveText(shown);
  }
  await day.click();
  await popover.getByRole('option', { name: timeLabel(when), exact: true }).click();
  await expect(popover).toBeHidden();
  await expect(trigger).toHaveAttribute('data-value', when.toISOString());
}

/**
 * Fills the departure–return range used by round trip and self-drive. The one field holds both
 * days and both times: the days are typed (the calendar also takes clicks), the times are
 * chosen in the strip under the calendar, and Done closes it.
 */
export async function pickTripRange(scope: Page | Locator, out: Date, back: Date): Promise<void> {
  const from = scope.getByTestId('search-pickup-date');
  const to = scope.getByTestId('search-return-date');
  // The field takes YYYY-MM-DD in Kathmandu time (UTC+05:45).
  const iso = (d: Date) => new Date(d.getTime() + 345 * 60_000).toISOString().slice(0, 10);
  await from.click();
  await from.fill(iso(out));
  await to.fill(iso(back));
  await expect(from).toHaveValue(iso(out));
  await expect(to).toHaveValue(iso(back));
  await scope.getByTestId('search-time-from').selectOption({ label: timeLabel(out) });
  await scope.getByTestId('search-time-to').selectOption({ label: timeLabel(back) });
  await scope.getByTestId('search-time-done').click();
  await expect(scope.getByTestId('search-time-done')).toBeHidden();
}

/** How to name an option of a custom select: its value, its exact label, a label pattern, or its position. */
export type OptionChoice = string | { label: string } | { text: string | RegExp } | { index: number };

/** Opens a custom select (a `role="combobox"` trigger) and returns its `role="option"` elements. */
export async function openSelect(trigger: Locator): Promise<Locator> {
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const listId = await trigger.getAttribute('aria-controls');
  return trigger.page().locator(`[id="${listId}"]`).getByRole('option');
}

/** One option of an open or closed custom select (opens it when needed). */
export async function selectOptionOf(trigger: Locator, choice: OptionChoice): Promise<Locator> {
  const options = await openSelect(trigger);
  if (typeof choice === 'string') return options.and(trigger.page().locator(`[data-value="${choice}"]`));
  if ('index' in choice) return options.nth(choice.index);
  if ('label' in choice) return options.filter({ has: trigger.page().getByText(choice.label, { exact: true }) });
  return options.filter({ hasText: choice.text }).first();
}

/** Picks an option of a custom select, as `selectOption` did for a native one, and waits for it to be the value. */
export async function chooseOption(trigger: Locator, choice: OptionChoice): Promise<void> {
  const option = await selectOptionOf(trigger, choice);
  await expect(option).toHaveCount(1);
  const value = await option.getAttribute('data-value');
  await option.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toHaveAttribute('data-value', value ?? '');
}

/** The visible text of the chosen option (what `option:checked` held on a native select). */
export const chosenLabel = (trigger: Locator): Locator => trigger.locator('[id$="-value"]');

export const CONTACT = { name: 'Asha Tester', phone: '+9779800000000', pickupPoint: 'Juniper Court Hotel lobby, Thamel', dropoffPoint: 'Blue Heron Lodge, Lakeside' };

/** Fills the required checkout fields. Name and email arrive pre-filled from the account. */
export async function fillCheckoutContact(page: Page): Promise<void> {
  const form = page.getByTestId('checkout-form');
  await expect(form).toBeVisible();
  await form.getByTestId('checkout-phone').fill(CONTACT.phone);
  await form.getByTestId('checkout-pickup-point').fill(CONTACT.pickupPoint);
  await form.getByTestId('checkout-dropoff-point').fill(CONTACT.dropoffPoint);
}

/** The countdown (six minutes for a hold, fifteen for a payment) is on screen and running. */
export async function expectCountdownRunning(page: Page): Promise<void> {
  const countdown = page.getByTestId('hold-countdown');
  await expect(countdown).toBeVisible();
  await expect(countdown).toHaveText(/^[0-9]{1,2}:[0-5][0-9]$/);
  const first = await countdown.innerText();
  await expect(countdown).not.toHaveText(first); // it ticks
}

/** The simulated bank page (served by the API through the web origin). */
export async function decideAtSimulator(page: Page, outcome: 'approve' | 'decline'): Promise<void> {
  await page.waitForURL(/\/api\/v1\/simulator\/connectipswebgw\/loginpage/);
  await expect(page.getByRole('heading', { name: 'Payment simulator' })).toBeVisible();
  await page.getByRole('button', { name: outcome === 'approve' ? 'Approve payment' : 'Decline payment' }).click();
}

export const rupees = (paisa: number): string => {
  const rs = Math.floor(paisa / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const rest = paisa % 100;
  return `Rs. ${rs}${rest ? `.${String(rest).padStart(2, '0')}` : ''}`;
};

export const paisaOf = (text: string): number => Math.round(Number(text.replace(/[^0-9.]/g, '').replace(/^\./, '')) * 100);

/** The page is not wider than the viewport (no sideways scrolling). */
export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth, `page is ${scrollWidth}px wide in a ${clientWidth}px viewport`).toBeLessThanOrEqual(clientWidth);
}

export async function refreshCookie(context: BrowserContext) {
  return (await context.cookies()).find((c) => c.name === 'sw_rt');
}
