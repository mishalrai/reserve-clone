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
