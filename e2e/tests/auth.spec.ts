import type { Page } from '@playwright/test';
import { WEB_ORIGIN } from '../support/env';
import { lastCode, lastResetLink, liveSessions } from '../support/db';
import { expect, test } from '../support/fixtures';
import { expectSignedIn, expectSignedOut, openAs, refreshCookie, signOutFromHeader, submitSignIn } from '../support/ui';

const GENERIC = 'The email or password is not right.';
const JWT = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/;

/** Everything a script on the page could read: both storages and the visible cookies. */
const scriptReadable = (page: Page) =>
  page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie }));

test('sign in with a password, then sign out: the server session ends', async ({ page, newCustomer }) => {
  const customer = await newCustomer('pw', 'Maya Gurung');
  await page.goto('/');
  await page.getByTestId('header-signin').click();
  await expect(page.getByTestId('auth-dialog')).toBeVisible();
  await submitSignIn(page, customer.email, customer.password);
  await expect(page.getByTestId('auth-dialog')).toBeHidden();
  await expectSignedIn(page);
  await expect(page.getByTestId('account-menu')).toHaveText('MG');
  await expect(page.getByTestId('account-menu')).toHaveAccessibleName('MG, account menu for Maya Gurung');
  // One from sign-up through the API, one from this browser.
  expect(await liveSessions(customer.email)).toBe(2);

  await signOutFromHeader(page);
  await expect(page.getByTestId('toast')).toHaveText(/You are signed out\./);
  await expectSignedOut(page);
  expect(await liveSessions(customer.email)).toBe(1);
  expect(await refreshCookie(page.context())).toBeUndefined();

  await page.reload();
  await expectSignedOut(page);
});

test('sign in with a one-time code sent by email', async ({ page, newCustomer }) => {
  const customer = await newCustomer('otp');
  await page.goto('/sign-in');
  await page.getByTestId('auth-use-code').click();
  const form = page.getByTestId('auth-screen-otp');
  await expect(form.getByTestId('auth-otp-email')).toHaveAttribute('aria-checked', 'true');
  const since = new Date(Date.now() - 2_000);
  await form.getByTestId('auth-email').fill(customer.email);
  await form.getByTestId('auth-submit').click();

  const codeForm = page.getByTestId('auth-screen-otp-code');
  await expect(codeForm).toContainText(customer.email);
  const code = await lastCode(customer.email, since);

  // A wrong code is refused and does not sign anyone in.
  const wrong = code === '000000' ? '000001' : '000000';
  await codeForm.getByTestId('auth-code').fill(wrong);
  await codeForm.getByTestId('auth-submit').click();
  await expect(page.getByTestId('auth-error')).toBeVisible();
  await expect(page.getByTestId('header-bell')).toHaveCount(0);

  await codeForm.getByTestId('auth-code').fill(code);
  await codeForm.getByTestId('auth-submit').click();
  await page.waitForURL(/\/account\/bookings$/);
  await expectSignedIn(page);
});

test('forgot password: the emailed link carries the token in the URL fragment and works once', async ({ page, newCustomer }) => {
  const customer = await newCustomer('reset');
  const newPassword = 'amber-lantern-47-harbor';
  const requested: string[] = [];
  page.on('request', (r) => requested.push(`${r.url()} ${r.method() === 'GET' ? '' : (r.postData() ?? '')}`));

  await page.goto('/sign-in');
  await page.getByTestId('auth-forgot').click();
  const since = new Date(Date.now() - 2_000);
  await page.getByTestId('auth-screen-forgot').getByTestId('auth-email').fill(customer.email);
  await page.getByTestId('auth-screen-forgot').getByTestId('auth-submit').click();
  await expect(page.getByTestId('auth-forgot-sent')).toContainText(customer.email);

  const link = await lastResetLink(customer.email, since);
  expect(link.startsWith(`${WEB_ORIGIN}/reset-password#token=`)).toBe(true);
  const token = link.split('#token=')[1]!;
  expect(token.length).toBeGreaterThanOrEqual(20);

  requested.length = 0;
  await page.goto(link);
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  // A fragment never leaves the browser: no request made while opening the link contains the token.
  await expect(page.getByTestId('reset-password')).toBeVisible();
  expect(requested.filter((r) => r.includes(token))).toEqual([]);

  await page.getByTestId('reset-password').fill(newPassword);
  await page.getByTestId('reset-password-again').fill(`${newPassword}-typo`);
  await page.getByTestId('reset-submit').click();
  await expect(page.getByText('The two passwords do not match')).toBeVisible();
  await page.getByTestId('reset-password-again').fill(newPassword);
  await page.getByTestId('reset-submit').click();
  await expect(page.getByTestId('reset-done')).toContainText('Your password has been changed');
  // The only place the token is sent is the body of the reset call itself.
  const carrying = requested.filter((r) => r.includes(token));
  expect(carrying).toHaveLength(1);
  expect(carrying[0]).toMatch(/\/api\/v1\/auth\/password\/reset \{/);
  // Resetting signs the account out everywhere.
  expect(await liveSessions(customer.email)).toBe(0);

  await page.getByTestId('reset-done').getByRole('link', { name: 'Sign in' }).click();
  await page.waitForURL(/\/sign-in/);
  await submitSignIn(page, customer.email, customer.password);
  await expect(page.getByTestId('auth-error')).toHaveText(GENERIC);
  await submitSignIn(page, customer.email, newPassword);
  await page.waitForURL(/\/account\/bookings$/);
  await expectSignedIn(page);

  // The link works once.
  await signOutFromHeader(page);
  await page.waitForURL(`${WEB_ORIGIN}/`);
  await page.goto(link);
  await page.getByTestId('reset-password').fill('copper-meadow-58-signal');
  await page.getByTestId('reset-password-again').fill('copper-meadow-58-signal');
  await page.getByTestId('reset-submit').click();
  await expect(page.getByTestId('reset-error')).toBeVisible();
  await expect(page.getByTestId('reset-done')).toHaveCount(0);
});

test('a reset link without a usable token says so instead of showing the form', async ({ page }) => {
  await page.goto('/reset-password#token=short');
  await expect(page.getByTestId('reset-invalid')).toBeVisible();
  await expect(page.getByTestId('reset-submit')).toHaveCount(0);
});

test('wrong password and unknown email give the same generic message', async ({ page, newCustomer }) => {
  const customer = await newCustomer('wrongpw');
  await page.goto('/sign-in');

  await submitSignIn(page, customer.email, 'not-the-right-password-1');
  await expect(page.getByTestId('auth-error')).toHaveText(GENERIC);
  await expect(page).toHaveURL(/\/sign-in/);

  await submitSignIn(page, 'e2e-nobody-here@example.test', 'not-the-right-password-1');
  await expect(page.getByTestId('auth-error')).toHaveText(GENERIC);
  await expect(page.getByTestId('header-bell')).toHaveCount(0);
  expect(await refreshCookie(page.context())).toBeUndefined();
});

test('account pages send a signed-out visitor to sign-in and back again afterwards', async ({ page, newCustomer }) => {
  const customer = await newCustomer('guard');
  for (const path of ['/account/bookings', '/account/profile', '/account/security', '/account/notifications']) {
    await page.goto(path);
    await page.waitForURL(`${WEB_ORIGIN}/sign-in?next=${encodeURIComponent(path)}`);
    await expect(page.getByTestId('auth-screen-signin')).toBeVisible();
  }
  await submitSignIn(page, customer.email, customer.password);
  await page.waitForURL(`${WEB_ORIGIN}/account/notifications`);
  await expect(page.getByTestId('account-nav-notifications')).toHaveAttribute('aria-current', 'page');
});

test('the session survives a reload through the refresh cookie, and the access token is never where a script could read it', async ({ page, newCustomer }) => {
  const customer = await newCustomer('storage');
  await page.goto('/sign-in');
  const login = page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/login') && r.request().method() === 'POST');
  await submitSignIn(page, customer.email, customer.password);
  const first = ((await (await login).json()) as { accessToken: string }).accessToken;
  expect(first).toMatch(JWT);
  await page.waitForURL(/\/account\/bookings$/);
  await expectSignedIn(page);

  const cookie = await refreshCookie(page.context());
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/api/v1/auth' });
  // The login response must not carry the refresh token in its body.
  expect(JSON.stringify(await (await login).json())).not.toContain(cookie!.value);

  let readable = await scriptReadable(page);
  expect(readable).not.toContain(first);
  expect(readable).not.toMatch(JWT);
  expect(readable).not.toContain(cookie!.value);
  expect(readable).not.toContain('sw_rt');

  // Reload: memory is gone, the httpOnly cookie restores the session with a new access token.
  const refresh = page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/refresh') && r.status() === 200);
  await page.reload();
  const second = ((await (await refresh).json()) as { accessToken: string }).accessToken;
  await expectSignedIn(page);
  await expect(page.getByRole('heading', { name: 'My bookings' })).toBeVisible();

  readable = await scriptReadable(page);
  expect(readable).not.toContain(second);
  expect(readable).not.toMatch(JWT);
  const rotated = await refreshCookie(page.context());
  expect(rotated).toMatchObject({ httpOnly: true, sameSite: 'Strict' });
  expect(rotated!.value).not.toBe(cookie!.value);
  expect(readable).not.toContain(rotated!.value);

  // And it survives opening a brand-new tab in the same browser.
  const tab = await page.context().newPage();
  await tab.goto('/account/profile');
  await expect(tab.getByTestId('profile-email')).toHaveValue(customer.email);
  await tab.close();
});

test('a signed-in customer who opens /sign-in is taken to their account', async ({ page, newCustomer }) => {
  const customer = await newCustomer('already');
  await openAs(page, customer, '/sign-in');
  await page.waitForURL(/\/account\/bookings$/);
});
