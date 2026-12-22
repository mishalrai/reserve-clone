import type { Browser, Page } from '@playwright/test';
import { rowWith, searchTable, toast } from '../../support/admin';
import { uniqueEmail } from '../../support/api';
import { auditActions, inviteLinks, lastInviteLink, userByEmail } from '../../support/db';
import { expect, test } from '../../support/fixtures';
import { createStaff, expectAdminReady, mfaCode, openAdminAs, submitStaffPassword } from '../../support/staff';
import { chooseOption } from '../../support/ui';

const GOOD_PASSWORD = 'harbour-lantern-58-quartz';

/** Opens an invitation link the way its recipient would: in a browser with no session at all. */
async function openInvite(browser: Browser, link: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(link);
  await expect(page.getByTestId('admin-accept-invite')).toBeVisible();
  return page;
}

async function choosePassword(page: Page, password: string, again = password): Promise<void> {
  await page.getByTestId('invite-password').fill(password);
  await page.getByTestId('invite-password-again').fill(again);
  await page.getByTestId('invite-submit').click();
}

test('a new member of staff is invited, re-invited, sets a password, enrols a second factor and signs in', async ({ page, browser }) => {
  test.slow();
  const owner = await createStaff('SUPER_ADMIN');
  const email = uniqueEmail('invited');
  const fullName = `Invited Agent ${email.slice(12, 18)}`;

  await test.step('a super admin creates the account', async () => {
    await openAdminAs(page, owner, '/admin/users');
    await page.getByTestId('staff-create').click();
    const dialog = page.getByTestId('staff-dialog');
    await dialog.getByTestId('staff-email').fill('not-an-email');
    await dialog.getByTestId('staff-name').fill(fullName);
    await dialog.getByTestId('staff-submit').click();
    await expect(dialog.getByText('Enter a valid email address')).toBeVisible();
    await dialog.getByTestId('staff-email').fill(email);
    await chooseOption(dialog.getByTestId('staff-role'), 'SUPPORT_AGENT');
    await dialog.getByTestId('staff-submit').click();
    await expect(toast(page)).toHaveText(new RegExp(`Account created\\. An invitation has been sent to ${email.replace(/[.+]/g, '\\$&')}\\.`));

    await searchTable(page, 'users-search', email);
    const row = rowWith(page, 'users-table', email);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Support agent');
    await expect(row).toContainText('Active');
  });

  const first = await lastInviteLink(email);
  // The token is in the fragment, which browsers never send to a server.
  expect(first).toMatch(/^http:\/\/localhost:\d+\/admin\/accept-invite#token=[A-Za-z0-9_-]{40,}$/);
  expect(new URL(first).search).toBe('');

  await test.step('before the invitation is accepted the account cannot be signed in to', async () => {
    const context = await browser.newContext();
    const visitor = await context.newPage();
    await visitor.goto('/admin/sign-in');
    await submitStaffPassword(visitor, { email, password: GOOD_PASSWORD });
    await expect(visitor.getByTestId('admin-sign-in-error')).toBeVisible();
    await expect(visitor.getByTestId('admin-mfa-enrol')).toHaveCount(0);
    await context.close();
  });

  await test.step('re-sending the invitation invalidates the earlier link', async () => {
    await rowWith(page, 'users-table', email).getByTestId('user-link').click();
    const detail = page.getByTestId('user-detail');
    await expect(detail.getByTestId('user-invite-state')).toHaveText('Not accepted yet');
    await detail.getByTestId('user-invite').click();
    const dialog = page.getByTestId('user-invite-dialog');
    await expect(dialog).toContainText(`A new single-use link goes to ${email}. Any earlier invitation stops working.`);
    await dialog.getByTestId('user-invite-yes').click();
    await expect(toast(page)).toHaveText(/Invitation sent\./);

    const second = await lastInviteLink(email, 2);
    expect(second).not.toBe(first);

    const stale = await openInvite(browser, first);
    await choosePassword(stale, GOOD_PASSWORD);
    await expect(stale.getByTestId('invite-invalid')).toContainText('This invitation is invalid or has expired.');
    await expect(stale.getByTestId('invite-form')).toHaveCount(0);
    await stale.context().close();
    // The dead link set nothing: the account still has no usable password.
    await expect(detail.getByTestId('user-invite-state')).toHaveText('Not accepted yet');
  });

  const link = (await inviteLinks(email))[1]!;
  const invitee = await openInvite(browser, link);

  await test.step('a weak password is refused', async () => {
    // Too short: stopped on the form.
    await choosePassword(invitee, 'short1');
    await expect(invitee.getByText('Password must be at least 10 characters')).toBeVisible();
    // Mismatch.
    await choosePassword(invitee, GOOD_PASSWORD, `${GOOD_PASSWORD}x`);
    await expect(invitee.getByText('The two passwords do not match')).toBeVisible();
    // Long enough but on the list of passwords everybody tries: refused by the server.
    await choosePassword(invitee, 'password1234');
    await expect(invitee.getByTestId('invite-error')).toHaveText('Password is too common');
    // Built from their own name.
    await choosePassword(invitee, 'Invited-agent-2026');
    await expect(invitee.getByTestId('invite-error')).toHaveText('Password must not contain your name or email');
    // None of those spent the link.
    await expect(invitee.getByTestId('invite-form')).toBeVisible();
    expect((await userByEmail(email))).not.toBeNull();
  });

  await test.step('a good password is accepted and the link leaves the address bar', async () => {
    await choosePassword(invitee, GOOD_PASSWORD);
    await expect(invitee.getByTestId('invite-done')).toBeVisible();
    expect(new URL(invitee.url()).hash).toBe('');
    // Accepting does not sign anyone in.
    expect((await invitee.context().cookies()).filter((c) => c.name === 'sw_rt')).toEqual([]);
  });

  await test.step('first sign-in enrols the second factor', async () => {
    await invitee.getByTestId('invite-sign-in').click();
    await submitStaffPassword(invitee, { email, password: GOOD_PASSWORD });
    const enrol = invitee.getByTestId('admin-mfa-enrol');
    await expect(enrol).toBeVisible();
    const secret = (await enrol.getByTestId('admin-mfa-secret').innerText()).trim();
    await enrol.getByTestId('admin-mfa-code').fill(await mfaCode(secret));
    await enrol.getByTestId('admin-mfa-submit').click();
    const recovery = invitee.getByTestId('admin-mfa-recovery');
    await expect(recovery.getByTestId('admin-recovery-codes').locator('li')).toHaveCount(8);
    await expect(recovery.getByTestId('admin-recovery-continue')).toBeDisabled();
    await recovery.getByTestId('admin-recovery-saved').check();
    await recovery.getByTestId('admin-recovery-continue').click();
    await expectAdminReady(invitee, { fullName, role: 'SUPPORT_AGENT' });
    // They got the role they were invited to, and no more.
    await expect(invitee.getByTestId('admin-sidebar').getByTestId('admin-nav-bookings')).toBeVisible();
    await expect(invitee.getByTestId('admin-sidebar').getByTestId('admin-nav-settings')).toHaveCount(0);
  });

  await test.step('the used link now shows the invalid state', async () => {
    const again = await openInvite(browser, link);
    await choosePassword(again, 'another-good-password-77');
    await expect(again.getByTestId('invite-invalid')).toContainText('This invitation is invalid or has expired.');
    await again.context().close();
    // A link with no usable token says so without asking the server.
    const broken = await openInvite(browser, link.replace(/#token=.*/, '#token=abc'));
    await expect(broken.getByTestId('invite-invalid')).toContainText('The link is incomplete.');
    await broken.context().close();
  });

  await test.step('the admin sees the invitation as accepted and can no longer re-send it', async () => {
    await page.reload();
    const detail = page.getByTestId('user-detail');
    await expect(detail.getByTestId('user-invite-state')).toHaveText('Accepted');
    await expect(detail.getByTestId('user-invite')).toHaveCount(0);
    const user = (await userByEmail(email))!;
    expect(await auditActions({ targetId: user.id })).toEqual(expect.arrayContaining(['user.staff_created', 'user.staff_invite_resent', 'auth.invite_accepted', 'auth.mfa_enabled']));
  });
  await invitee.context().close();
});

test('only a super admin is offered "Add staff member": an admin sees the users list without it', async ({ page }) => {
  const admin = await createStaff('ADMIN');
  await openAdminAs(page, admin, '/admin/users');
  await expect(page.getByTestId('users-table')).toBeVisible();
  await expect(page.getByTestId('staff-create')).toHaveCount(0);
});
