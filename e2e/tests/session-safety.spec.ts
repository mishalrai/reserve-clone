import type { BrowserContext, Page } from '@playwright/test';
import type { Customer } from '../support/api';
import { WEB_ORIGIN } from '../support/env';
import { liveSessions, revokeSessions, userByEmail } from '../support/db';
import { expect, test } from '../support/fixtures';
import { expectSignedIn, expectSignedOut, openAs, refreshCookie, signOutFromHeader, submitSignIn } from '../support/ui';

/**
 * Session safety: the fixes around signing out without a connection and around two people
 * using one browser. Each test starts from a customer with no sessions at all, so the session
 * counts below are exactly the ones this browser created.
 */
const NOT_CONFIRMED = 'This page is signed out, but the server has not confirmed it yet.';
const FLAG = 'sawari.logoutPending';

type Make = (tag?: string, fullName?: string) => Promise<Customer>;
async function customerWithoutSessions(newCustomer: Make, tag: string, fullName: string): Promise<Customer> {
  const customer = await newCustomer(tag, fullName);
  await revokeSessions(customer.email);
  return customer;
}

const pendingFlag = (page: Page) => page.evaluate((key) => window.localStorage.getItem(key), FLAG);
const toast = (page: Page, text: string | RegExp) => page.getByTestId('toast').filter({ hasText: text });

/** What the server says about this browser's cookie, asked without going through the app. */
async function refreshStatus(context: BrowserContext): Promise<number> {
  const res = await context.request.post(`${WEB_ORIGIN}/api/v1/auth/refresh`, { failOnStatusCode: false });
  return res.status();
}

test.describe('(a) signing out while the server cannot be reached', () => {
  test('offline: the customer is told it is not confirmed, and coming back online and reloading does not sign them back in', async ({ page, context, newCustomer }) => {
    const customer = await customerWithoutSessions(newCustomer, 'offline', 'Offline Olivia');
    await openAs(page, customer, '/');
    expect(await liveSessions(customer.email)).toBe(1);

    await context.setOffline(true);
    await signOutFromHeader(page);

    // Told plainly, not "You are signed out."
    await expect(toast(page, NOT_CONFIRMED)).toBeVisible();
    await expect(toast(page, 'You are signed out.')).toHaveCount(0);
    // The page itself no longer shows or holds the account.
    await expect(page.getByTestId('header-bell')).toHaveCount(0);
    await expect(page.getByTestId('header-signin')).toBeVisible();
    // The premise of the test: the server really has not heard, and the cookie is still good.
    expect(await liveSessions(customer.email)).toBe(1);
    expect(await refreshCookie(context)).toBeDefined();
    expect(await pendingFlag(page)).toBe('1');

    await context.setOffline(false);
    await page.reload();

    await expectSignedOut(page);
    await expect(page.getByTestId('account-menu')).toHaveCount(0);
    // The server session has ended and the sign-out is no longer pending.
    await expect.poll(() => liveSessions(customer.email)).toBe(0);
    await expect.poll(() => pendingFlag(page)).toBeNull();
    expect(await refreshStatus(context)).toBe(401);

    // Still signed out on the next reload and on an account page.
    await page.reload();
    await expectSignedOut(page);
    await page.goto('/account/profile');
    await page.waitForURL(/\/sign-in\?next=/);
  });

  test('sign-out request fails: reloading while it still cannot be delivered never restores the session, and it ends once it can', async ({ page, context, newCustomer }) => {
    const customer = await customerWithoutSessions(newCustomer, 'aborted', 'Aborted Arjun');
    await openAs(page, customer, '/account/profile');
    await expect(page.getByTestId('profile-email')).toHaveValue(customer.email);

    let logoutAttempts = 0;
    await context.route('**/api/v1/auth/logout', (route) => {
      logoutAttempts += 1;
      return route.abort('internetdisconnected');
    });
    const refreshes: string[] = [];
    page.on('request', (r) => {
      if (r.url().endsWith('/api/v1/auth/refresh')) refreshes.push(r.url());
    });

    await page.getByTestId('account-logout').click();
    await expect(toast(page, NOT_CONFIRMED)).toBeVisible();
    await expect(toast(page, 'You are signed out.')).toHaveCount(0);
    // Signing out of an account page goes home, signed out.
    await page.waitForURL(`${WEB_ORIGIN}/`);
    await expect(page.getByTestId('header-signin')).toBeVisible();
    expect(logoutAttempts).toBeGreaterThanOrEqual(2); // it tried, and tried once more
    expect(await liveSessions(customer.email)).toBe(1);
    expect(await pendingFlag(page)).toBe('1');

    // The dangerous moment: the refresh cookie is still valid and the page is reloaded.
    refreshes.length = 0;
    await page.reload();
    await expectSignedOut(page);
    await page.goto('/account/profile');
    await page.waitForURL(/\/sign-in\?next=%2Faccount%2Fprofile/);
    await expect(page.getByTestId('auth-screen-signin')).toBeVisible();
    await expect(page.getByTestId('profile-email')).toHaveCount(0);
    // It did not even try to use the cookie while the sign-out was outstanding.
    expect(refreshes).toEqual([]);
    expect(await pendingFlag(page)).toBe('1');
    expect(await liveSessions(customer.email)).toBe(1);

    // A second tab in the same browser is held to the same rule.
    const tab = await context.newPage();
    await tab.goto('/');
    await expectSignedOut(tab);
    await tab.close();

    // Connection back: the next page load delivers the sign-out.
    await context.unroute('**/api/v1/auth/logout');
    await page.goto('/');
    await expect.poll(() => liveSessions(customer.email)).toBe(0);
    await expect.poll(() => pendingFlag(page)).toBeNull();
    await expectSignedOut(page);
    await expect.poll(async () => (await refreshCookie(context)) === undefined).toBe(true);
    expect(await refreshStatus(context)).toBe(401);
  });

  test('when the pending sign-out cannot even be remembered, the customer is told they are still signed in', async ({ page, context, newCustomer }) => {
    const customer = await customerWithoutSessions(newCustomer, 'nostorage', 'Storage Sita');
    // A browser that refuses localStorage writes (some private modes, blocked site data).
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('denied', 'SecurityError');
      };
    });
    await openAs(page, customer, '/');
    await context.route('**/api/v1/auth/logout', (route) => route.abort('internetdisconnected'));
    await signOutFromHeader(page);

    // No false comfort: this wording says the browser is still signed in.
    await expect(toast(page, 'you are still signed in on this browser')).toBeVisible();
    await expect(toast(page, 'You are signed out.')).toHaveCount(0);
    expect(await liveSessions(customer.email)).toBe(1);

    // Signing out again with the connection back finishes the job.
    await context.unroute('**/api/v1/auth/logout');
    await page.reload();
    await expectSignedIn(page); // exactly what the message warned about
    await signOutFromHeader(page);
    await expect(toast(page, 'You are signed out.')).toBeVisible();
    await expect.poll(() => liveSessions(customer.email)).toBe(0);
    await page.reload();
    await expectSignedOut(page);
  });
});

test.describe('(b) two tabs, two customers', () => {
  test('tab A follows the browser: after tab B signs out and signs in as someone else, A shows only the new account', async ({ page: tabA, context, newCustomer }) => {
    const one = await customerWithoutSessions(newCustomer, 'tab-one', 'Anil One');
    const two = await customerWithoutSessions(newCustomer, 'tab-two', 'Bina Two');

    await openAs(tabA, one, '/account/profile');
    await expect(tabA.getByTestId('profile-email')).toHaveValue(one.email);
    await expect(tabA.getByTestId('profile-name')).toHaveValue('Anil One');

    const tabB = await context.newPage();
    await tabB.goto('/');
    await expectSignedIn(tabB);
    await signOutFromHeader(tabB);
    await expect(toast(tabB, 'You are signed out.')).toBeVisible();

    // Tab A learns of the sign-out by itself and stops showing customer one.
    await tabA.waitForURL(/\/sign-in\?next=%2Faccount%2Fprofile/);
    await expect(tabA.getByTestId('profile-email')).toHaveCount(0);
    await expect(tabA.locator('body')).not.toContainText(one.email);
    expect(await liveSessions(one.email)).toBe(0);

    await tabB.getByTestId('header-signin').click();
    await submitSignIn(tabB, two.email, two.password);
    await expectSignedIn(tabB);

    // ...and then becomes customer two, never customer one again.
    await tabA.waitForURL(`${WEB_ORIGIN}/account/profile`);
    await expect(tabA.getByTestId('profile-email')).toHaveValue(two.email);
    await expect(tabA.getByTestId('profile-name')).toHaveValue('Bina Two');
    await expect(tabA.getByTestId('account-menu')).toHaveAccessibleName('BT, account menu for Bina Two');
    await expect(tabA.locator('body')).not.toContainText(one.email);
    await expect(tabA.locator('body')).not.toContainText('Anil One');
    expect(await liveSessions(one.email)).toBe(0);
    expect(await liveSessions(two.email)).toBe(1);
  });

  test('a tab that missed the change cannot act as either customer: its request is refused, not replayed as the new account, and it reloads', async ({ page: tabA, context, newCustomer }) => {
    const one = await customerWithoutSessions(newCustomer, 'deaf-one', 'Anil One');
    const two = await customerWithoutSessions(newCustomer, 'deaf-two', 'Bina Two');

    // Tab A never hears the other tab (no BroadcastChannel, as in an older browser or a
    // message lost while the tab was frozen). It must still be safe.
    await tabA.addInitScript(() => {
      delete (window as unknown as Record<string, unknown>).BroadcastChannel;
    });
    await openAs(tabA, one, '/account/profile');
    await expect(tabA.getByTestId('profile-email')).toHaveValue(one.email);
    expect(await tabA.evaluate(() => 'BroadcastChannel' in window)).toBe(false);

    const tabB = await context.newPage();
    await tabB.goto('/');
    await expectSignedIn(tabB);
    await signOutFromHeader(tabB);
    await expect(toast(tabB, 'You are signed out.')).toBeVisible();
    await tabB.getByTestId('header-signin').click();
    await submitSignIn(tabB, two.email, two.password);
    await expectSignedIn(tabB);
    await tabB.goto('/account/profile');
    await expect(tabB.getByTestId('profile-email')).toHaveValue(two.email);

    // Tab A still has customer one's form on screen. Saving it must not change anyone's name.
    const patches: number[] = [];
    tabA.on('response', (r) => {
      if (r.request().method() === 'PATCH' && r.url().endsWith('/api/v1/users/me')) patches.push(r.status());
    });
    const reloaded = tabA.waitForEvent('load');
    await tabA.getByTestId('profile-name').fill('Changed From Stale Tab');
    await tabA.getByTestId('profile-save').click();
    await reloaded;

    // After the reload the tab is honestly customer two's.
    await expect(tabA.getByTestId('profile-email')).toHaveValue(two.email);
    await expect(tabA.getByTestId('profile-name')).toHaveValue('Bina Two');
    await expect(tabA.locator('body')).not.toContainText(one.email);
    // The request went out once, as the ended session, and was refused; it was not sent again.
    expect(patches).toEqual([401]);
    expect((await userByEmail(one.email))!.fullName).toBe('Anil One');
    expect((await userByEmail(two.email))!.fullName).toBe('Bina Two');
    expect(await liveSessions(one.email)).toBe(0);
    expect(await liveSessions(two.email)).toBe(1);
  });
});

test.describe('(c) a new sign-in replaces whatever session the browser still holds', () => {
  test('signing in as customer two while customer one’s refresh cookie is still there ends customer one’s server session', async ({ page, context, newCustomer }) => {
    const one = await customerWithoutSessions(newCustomer, 'left-one', 'Anil One');
    const two = await customerWithoutSessions(newCustomer, 'left-two', 'Bina Two');
    await openAs(page, one, '/');

    // Customer one walks away from a shared computer; their sign-out never reaches the server.
    await context.route('**/api/v1/auth/logout', (route) => route.abort('internetdisconnected'));
    await signOutFromHeader(page);
    await expect(toast(page, NOT_CONFIRMED)).toBeVisible();
    const left = await refreshCookie(context);
    expect(left).toBeDefined();
    expect(await liveSessions(one.email)).toBe(1);

    // Customer two signs in on the same browser (the sign-out is still undeliverable).
    await page.getByTestId('header-signin').click();
    await submitSignIn(page, two.email, two.password);
    await expectSignedIn(page);
    await expect(page.getByTestId('account-menu')).toHaveAccessibleName('BT, account menu for Bina Two');

    // The server ended customer one's session when it issued customer two's.
    expect(await liveSessions(one.email)).toBe(0);
    expect(await liveSessions(two.email)).toBe(1);
    const now = await refreshCookie(context);
    expect(now!.value).not.toBe(left!.value);
    expect(await pendingFlag(page)).toBeNull();

    // The old sign-out must not come back to life and end customer two's session.
    await context.unroute('**/api/v1/auth/logout');
    const logouts: string[] = [];
    page.on('request', (r) => {
      if (r.url().endsWith('/api/v1/auth/logout')) logouts.push(r.url());
    });
    await page.evaluate(() => {
      window.dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.reload();
    await expectSignedIn(page);
    await page.goto('/account/profile');
    await expect(page.getByTestId('profile-email')).toHaveValue(two.email);
    expect(logouts).toEqual([]);
    expect(await liveSessions(two.email)).toBe(1);
    expect(await liveSessions(one.email)).toBe(0);
  });

  test('the same holds at the API: a login request carrying another account’s refresh cookie ends that account’s session', async ({ context, newCustomer }) => {
    const one = await customerWithoutSessions(newCustomer, 'api-one', 'Anil One');
    const two = await customerWithoutSessions(newCustomer, 'api-two', 'Bina Two');
    const login = (c: Customer) => context.request.post(`${WEB_ORIGIN}/api/v1/auth/login`, { data: { email: c.email, password: c.password } });

    const first = await login(one);
    expect(first.ok()).toBe(true);
    const tokenOne = ((await first.json()) as { accessToken: string }).accessToken;
    expect(await liveSessions(one.email)).toBe(1);

    expect((await login(two)).ok()).toBe(true);
    expect(await liveSessions(one.email)).toBe(0);
    expect(await liveSessions(two.email)).toBe(1);
    // Customer one's access token stops working at once, not when it expires.
    const me = await context.request.get(`${WEB_ORIGIN}/api/v1/auth/me`, { headers: { Authorization: `Bearer ${tokenOne}` }, failOnStatusCode: false });
    expect(me.status()).toBe(401);
  });
});
