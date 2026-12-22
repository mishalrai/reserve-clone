import type { Page, Request } from '@playwright/test';
import { expect, test } from '../../support/fixtures';
import { createStaff, expectAdminReady, mfaCode, signInStaffUi, signOutStaff, submitStaffCode, submitStaffPassword, totpAtStep, wrongCode } from '../../support/staff';
import { openAs } from '../../support/ui';

/** Every request the page makes to the admin API. */
function adminRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (r: Request) => {
    if (new URL(r.url()).pathname.startsWith('/api/v1/admin/')) seen.push(`${r.method()} ${r.url()}`);
  });
  return seen;
}

test('staff sign in with a password and an authenticator code', async ({ page }) => {
  const staff = await createStaff('OPERATIONS_MANAGER');
  await page.goto('/admin/sign-in');
  await submitStaffPassword(page, staff);
  // The password alone opens nothing: the second factor is asked for and no admin page is shown.
  await expect(page.getByTestId('admin-mfa-verify')).toBeVisible();
  await expect(page.getByTestId('admin-topbar')).toHaveCount(0);

  await submitStaffCode(page, await mfaCode(staff.secret!));
  await expect(page).toHaveURL(/\/admin$/);
  await expectAdminReady(page, staff);
  await expect(page.getByTestId('dashboard')).toBeVisible();

  // The session survives a reload (httpOnly refresh cookie) and is still second-factor verified.
  await page.reload();
  await expectAdminReady(page, staff);
});

test('a wrong authenticator code is refused with a message, and the right one then works', async ({ page }) => {
  const staff = await createStaff('SUPPORT_AGENT');
  await page.goto('/admin/sign-in');
  await submitStaffPassword(page, staff);

  await submitStaffCode(page, wrongCode(staff.secret!));
  await expect(page.getByTestId('admin-mfa-error')).toHaveText('Incorrect code');
  await expect(page.getByTestId('admin-mfa-verify')).toBeVisible();
  await expect(page.getByTestId('admin-topbar')).toHaveCount(0);

  // Too short to be any kind of code: caught before it is sent.
  await submitStaffCode(page, '123');
  await expect(page.getByText('Enter the 6-digit code from your authenticator app, or a recovery code')).toBeVisible();

  await submitStaffCode(page, await mfaCode(staff.secret!));
  await expectAdminReady(page, staff);
});

test('an authenticator code cannot be used twice', async ({ page, browser }) => {
  const staff = await createStaff('SUPPORT_AGENT');
  const code = await mfaCode(staff.secret!);
  await page.goto('/admin/sign-in');
  await submitStaffPassword(page, staff);
  await submitStaffCode(page, code);
  await expectAdminReady(page, staff);

  // Someone who watched the code being typed tries it from another browser, still inside its 30 seconds.
  const other = await browser.newContext();
  const second = await other.newPage();
  await second.goto('/admin/sign-in');
  await submitStaffPassword(second, staff);
  await submitStaffCode(second, code);
  await expect(second.getByTestId('admin-mfa-error')).toHaveText('Incorrect code');
  await expect(second.getByTestId('admin-topbar')).toHaveCount(0);
  await other.close();
});

test('first sign-in enrols a second factor: secret, code, recovery codes acknowledged before continuing', async ({ page }) => {
  const staff = await createStaff('FINANCE_MANAGER', { mfa: false });
  await page.goto('/admin/sign-in');
  await submitStaffPassword(page, staff);

  const enrol = page.getByTestId('admin-mfa-enrol');
  await expect(enrol).toBeVisible();
  const secret = (await enrol.getByTestId('admin-mfa-secret').innerText()).trim();
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  // The setup address carries the same secret, the account and the usual authenticator parameters.
  const uri = (await enrol.getByTestId('admin-mfa-uri').innerText()).trim();
  expect(uri).toContain(`otpauth://totp/Sawari:${encodeURIComponent(staff.email)}?secret=${secret}`);
  expect(uri).toContain('algorithm=SHA1&digits=6&period=30');

  // Not a code at all, then a wrong one: neither turns the second factor on.
  await enrol.getByTestId('admin-mfa-code').fill('12ab');
  await enrol.getByTestId('admin-mfa-submit').click();
  await expect(enrol.getByText('Enter the 6-digit code your app shows')).toBeVisible();
  await enrol.getByTestId('admin-mfa-code').fill(wrongCode(secret));
  await enrol.getByTestId('admin-mfa-submit').click();
  await expect(enrol.getByTestId('admin-mfa-error')).toHaveText('Incorrect code');
  // The secret on screen is still the one the server expects (no second setup request replaced it).
  await expect(enrol.getByTestId('admin-mfa-secret')).toHaveText(secret);

  await enrol.getByTestId('admin-mfa-code').fill(await mfaCode(secret));
  await enrol.getByTestId('admin-mfa-submit').click();

  const recovery = page.getByTestId('admin-mfa-recovery');
  await expect(recovery).toBeVisible();
  const codes = await recovery.getByTestId('admin-recovery-codes').locator('li').allInnerTexts();
  expect(codes).toHaveLength(8);
  expect(new Set(codes).size).toBe(8);
  for (const c of codes) expect(c.trim()).toMatch(/^[A-Za-z0-9_-]{12}$/);

  // The way on is closed until the codes are acknowledged.
  const onward = recovery.getByTestId('admin-recovery-continue');
  await expect(onward).toBeDisabled();
  await recovery.getByTestId('admin-recovery-saved').check();
  await expect(onward).toBeEnabled();
  await recovery.getByTestId('admin-recovery-saved').uncheck();
  await expect(onward).toBeDisabled();
  await recovery.getByTestId('admin-recovery-saved').check();
  await onward.click();
  await expectAdminReady(page, staff);

  // Shown once: nothing brings the codes back, not the sign-in page and not a new sign-in.
  await page.goto('/admin/sign-in');
  await expectAdminReady(page, staff);
  await expect(page.getByTestId('admin-recovery-codes')).toHaveCount(0);
  await signOutStaff(page);
  await submitStaffPassword(page, staff);
  await expect(page.getByTestId('admin-mfa-verify')).toBeVisible();
  await expect(page.getByTestId('admin-mfa-enrol')).toHaveCount(0);
  await expect(page.getByTestId('admin-recovery-codes')).toHaveCount(0);

  // And the codes that were shown are real: one of them completes this sign-in.
  await submitStaffCode(page, codes[3]!.trim());
  await expectAdminReady(page, staff);
});

test('a recovery code signs in once and never again', async ({ page }) => {
  const staff = await createStaff('OPERATIONS_MANAGER', { recoveryCodes: 2 });
  const [first, second] = staff.recoveryCodes as [string, string];

  await page.goto('/admin/sign-in');
  await submitStaffPassword(page, staff);
  await submitStaffCode(page, first);
  await expectAdminReady(page, staff);

  await signOutStaff(page);
  await submitStaffPassword(page, staff);
  await submitStaffCode(page, first);
  await expect(page.getByTestId('admin-mfa-error')).toHaveText('Incorrect code');
  await expect(page.getByTestId('admin-topbar')).toHaveCount(0);

  // The other code is untouched, and so is the authenticator.
  await submitStaffCode(page, second);
  await expectAdminReady(page, staff);
  await signOutStaff(page);
  await submitStaffPassword(page, staff);
  await submitStaffCode(page, await mfaCode(staff.secret!));
  await expectAdminReady(page, staff);
});

test('an unauthenticated visit to /admin/bookings goes to sign-in, makes no admin request, and returns there after signing in', async ({ page }) => {
  const seen = adminRequests(page);
  await page.goto('/admin/bookings');
  await expect(page).toHaveURL(/\/admin\/sign-in\?next=%2Fadmin%2Fbookings$/);
  await expect(page.getByTestId('admin-sign-in')).toBeVisible();
  await expect(page.getByTestId('bookings-table')).toHaveCount(0);
  await expect(page.getByTestId('admin-topbar')).toHaveCount(0);
  expect(seen, 'admin API requests made while signed out').toEqual([]);

  const staff = await createStaff('SUPPORT_AGENT');
  await submitStaffPassword(page, staff);
  // Password accepted but second factor still owed: still nothing from the admin API.
  await expect(page.getByTestId('admin-mfa-verify')).toBeVisible();
  expect(seen, 'admin API requests made before the second factor').toEqual([]);
  await submitStaffCode(page, await mfaCode(staff.secret!));
  await expect(page).toHaveURL(/\/admin\/bookings$/);
  await expectAdminReady(page, staff);
  await expect(page.getByTestId('admin-page-title')).toHaveText('Bookings');
});

test('a wrong password is refused without saying whether the account exists', async ({ page }) => {
  const staff = await createStaff('SUPPORT_AGENT');
  await page.goto('/admin/sign-in');
  await submitStaffPassword(page, { email: staff.email, password: 'not-the-password-42' });
  const known = await page.getByTestId('admin-sign-in-error').innerText();
  await submitStaffPassword(page, { email: `nobody-${staff.email}`, password: 'not-the-password-42' });
  await expect(page.getByTestId('admin-sign-in-error')).toHaveText(known);
  await expect(page.getByTestId('admin-mfa-verify')).toHaveCount(0);
});

test('a customer account gets the "not available" page and no admin API request is made', async ({ page, newCustomer }) => {
  const customer = await newCustomer('notstaff');
  const seen = adminRequests(page);

  await test.step('signing in on the staff page with customer credentials', async () => {
    await page.goto('/admin/sign-in');
    await submitStaffPassword(page, customer);
    const gate = page.getByTestId('admin-not-available');
    await expect(gate).toBeVisible();
    await expect(gate.getByRole('heading', { level: 1 })).toHaveText('Not available');
    await expect(gate.getByRole('link', { name: 'Back to the site' })).toHaveAttribute('href', '/');
  });

  await test.step('opening admin addresses directly as that customer', async () => {
    for (const path of ['/admin', '/admin/bookings', '/admin/finance/payments', '/admin/users', '/admin/settings']) {
      await page.goto(path);
      await expect(page.getByTestId('admin-not-available'), path).toBeVisible();
      await expect(page.getByTestId('admin-topbar'), path).toHaveCount(0);
      await expect(page.getByTestId('admin-nav'), path).toHaveCount(0);
      await expect(page.getByRole('table'), path).toHaveCount(0);
    }
  });

  expect(seen, 'admin API requests made for a customer').toEqual([]);
});

test('a customer session started on the public site is not let into the admin area either', async ({ page, newCustomer }) => {
  const customer = await newCustomer('notstaff2');
  await openAs(page, customer, '/');
  const seen = adminRequests(page);
  await page.goto('/admin/bookings');
  await expect(page.getByTestId('admin-not-available')).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/bookings$/);
  expect(seen).toEqual([]);
});

test('signing out ends the admin session: the next admin address asks for sign-in again', async ({ page }) => {
  const staff = await createStaff('ADMIN');
  await signInStaffUi(page, staff, '/admin/fleet/vehicles');
  await expect(page).toHaveURL(/\/admin\/fleet\/vehicles$/);
  await signOutStaff(page);
  await page.goto('/admin/fleet/vehicles');
  await expect(page.getByTestId('admin-sign-in')).toBeVisible();
  await expect(page.getByTestId('vehicles-table')).toHaveCount(0);
});

// Kept here so the helper's arithmetic is checked against a published vector (RFC 6238, SHA-1).
test('the test suite computes time-based codes as RFC 6238 defines them', () => {
  // ASCII "12345678901234567890" in base32; T = 59 s is step 1 and gives 94287082 (8 digits).
  expect(totpAtStep('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1)).toBe('287082');
  expect(totpAtStep('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', Math.floor(1111111109 / 30))).toBe('081804');
});
