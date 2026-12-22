import type { Page } from '@playwright/test';
import { FLEET_CITY, fleetScene, ktmDay, rowWith, selfDriveTrip, toast, uploadLicence } from '../../support/admin';
import { Api, searchUrl } from '../../support/api';
import { bookingsOf, query } from '../../support/db';
import { expect, test } from '../../support/fixtures';
import { createStaff, openAdminAs, staffApi, staffToken } from '../../support/staff';
import { DAY, ktmTime } from '../../support/time';
import { chooseOption, fillCheckoutContact, openAs, rupees } from '../../support/ui';

const card = (page: Page, vehicle: string) => page.getByTestId('vehicle-card').filter({ has: page.getByRole('heading', { name: vehicle, exact: true }) });

/**
 * Licence review, and with it the self-drive success path the customer suite could not reach
 * on its own: a self-drive booking is only accepted once staff have approved the customer's
 * licence with an expiry date they read off the document.
 */
test('a licence is reviewed and approved with its expiry date, after which the customer can book self-drive', async ({ page, browser, newCustomer }) => {
  test.slow();
  const scene = await fleetScene({ selfDriveDailyPaisa: 580_000 });
  await scene.api.dispose();
  const customer = await newCustomer('licence', 'Bikram Licence');
  const out = ktmTime(24, 10, 0);
  const back = new Date(out.getTime() + 2 * DAY);
  const trip = await selfDriveTrip(out, back);
  const reviewer = await createStaff('OPERATIONS_MANAGER');

  const customerContext = await browser.newContext();
  const shop = await customerContext.newPage();

  await test.step('without a licence the customer cannot confirm a self-drive booking', async () => {
    await openAs(shop, customer, searchUrl(trip));
    await expect(shop.getByTestId('search-summary')).toContainText(`Self drive: ${FLEET_CITY}`);
    await expect(card(shop, scene.vehicle.name).getByTestId('vehicle-price')).toHaveText(rupees(2 * 580_000));
    await card(shop, scene.vehicle.name).getByTestId('vehicle-select').click();
    await shop.waitForURL(/\/checkout\//);
    await fillCheckoutContact(shop);
    await shop.getByTestId('checkout-book').click();
    await expect(shop.getByTestId('checkout-error-message')).toContainText('Self-drive bookings need an approved driving licence on your account.');
    expect((await bookingsOf(customer.email)).map((b) => b.status)).toEqual(['HELD']);
  });

  const licenceNumber = `DL-${Date.now().toString().slice(-8)}`;
  const doc = await uploadLicence(customer, licenceNumber);

  await test.step('an uploaded but unreviewed licence is not enough either', async () => {
    await shop.getByTestId('checkout-book').click();
    await expect(shop.getByTestId('checkout-error-message')).toContainText('Self-drive bookings need an approved driving licence on your account.');
    await expect(shop.getByTestId('checkout-confirmation')).toHaveCount(0);
  });

  await test.step('the licence appears in the verification queue and its file can be opened', async () => {
    await openAdminAs(page, reviewer, '/admin/verification');
    await expect(page.getByTestId('documents-status')).toHaveAttribute('data-value', 'PENDING');
    const row = rowWith(page, 'documents-table', customer.email);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Bikram Licence');
    await expect(row).toContainText(licenceNumber);
    await expect(row).toContainText('Pending');
    await row.getByTestId('document-view').click();
    const viewer = page.getByTestId('document-viewer');
    await expect(viewer).toBeVisible();
    await expect.poll(() => viewer.getByTestId('document-image').evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBe(48);
    await viewer.getByTestId('dialog-close').click();
    await expect(viewer).toBeHidden();
  });

  await test.step('approval without an expiry date is refused, on the form and by the API', async () => {
    const row = rowWith(page, 'documents-table', customer.email);
    await row.getByTestId('document-approve').click();
    const dialog = page.getByTestId('document-approve-dialog');
    // Nothing is prefilled: the reviewer has to read the date off the document.
    await expect(dialog.getByTestId('document-expiry')).toHaveValue('');
    await dialog.getByTestId('document-approve-submit').click();
    await expect(dialog.getByText('Enter the expiry date shown on the licence')).toBeVisible();
    await expect(dialog).toBeVisible();
    // A date that has passed is no better.
    await dialog.getByTestId('document-expiry').fill(ktmDay(ktmTime(-30)));
    await dialog.getByTestId('document-approve-submit').click();
    await expect(dialog.getByText('This licence has expired')).toBeVisible();

    // The server holds the same line for a client that skips the form.
    const api = await staffApi(reviewer);
    const bare = await api.raw('POST', `/admin/documents/${doc.id}/review`, { approve: true });
    expect(bare.status()).toBe(400);
    expect(((await bare.json()) as { message: string }).message).toBe('Enter the expiry date shown on the licence');
    const stale = await api.raw('POST', `/admin/documents/${doc.id}/review`, { approve: true, expiresOn: ktmDay(ktmTime(-30)) });
    expect(stale.status()).toBe(400);
    expect(((await stale.json()) as { message: string }).message).toBe('This licence has expired');
    await api.dispose();
    const [stored] = await query<{ status: string }>(`SELECT "status"::text AS status FROM "UserDocument" WHERE "id" = $1`, [doc.id]);
    expect(stored!.status).toBe('PENDING');
  });

  await test.step('approve with the date printed on the licence', async () => {
    const dialog = page.getByTestId('document-approve-dialog');
    const expiry = ktmDay(ktmTime(900));
    await dialog.getByTestId('document-expiry').fill(expiry);
    await dialog.getByTestId('document-note').fill('Photo and number match');
    await dialog.getByTestId('document-approve-submit').click();
    await expect(toast(page)).toHaveText(/Document approved\./);
    // It leaves the queue and is filed under approved, with the date the reviewer entered.
    await expect(rowWith(page, 'documents-table', customer.email)).toHaveCount(0);
    await chooseOption(page.getByTestId('documents-status'), 'APPROVED');
    const row = rowWith(page, 'documents-table', customer.email);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Approved');
    await expect(row).toContainText(expiry);
    await expect(row).toContainText('Photo and number match');
    await expect(row.getByTestId('document-approve')).toHaveCount(0);
  });

  await test.step('the customer can now confirm the self-drive booking', async () => {
    await shop.getByTestId('checkout-book').click();
    const done = shop.getByTestId('checkout-confirmation');
    await expect(done).toBeVisible();
    await expect(done.getByTestId('booking-reference')).toHaveText(/^SW-[A-Z0-9]+$/);
    const [booked] = await bookingsOf(customer.email);
    expect(booked!.status).toBe('PENDING_CONFIRMATION');
    expect(booked!.vehicleId).toBe(scene.vehicle.id);
    expect(booked!.totalPaisa).toBe(2 * 580_000);

    // Staff see it as a self-drive booking: there is no driver to assign.
    await page.goto(`/admin/bookings/${booked!.id}`);
    const detail = page.getByTestId('booking-detail');
    await expect(detail).toHaveAttribute('data-status', 'PENDING_CONFIRMATION');
    await expect(detail.getByTestId('booking-driver-name')).toHaveText('Self-drive');
    await expect(detail.getByTestId('booking-driver')).toHaveCount(0);
  });
  await customerContext.close();
});

test('staff cannot review their own document', async () => {
  // A member of staff is also a person with a licence; someone else has to check it.
  const reviewer = await createStaff('OPERATIONS_MANAGER');
  const token = await staffToken(reviewer);
  const api = await Api.as({ token });
  const other = await staffApi(await createStaff('ADMIN'));
  try {
    const doc = await uploadLicence({ token }, 'DL-OWN-0001');
    const own = await api.raw('POST', `/admin/documents/${doc.id}/review`, { approve: true, expiresOn: ktmDay(ktmTime(900)) });
    expect(own.status()).toBe(403);
    expect((await own.json()) as { code: string; message: string }).toMatchObject({ code: 'SEPARATION_OF_DUTIES', message: 'Your own documents must be reviewed by someone else' });
    const byOther = await other.raw('POST', `/admin/documents/${doc.id}/review`, { approve: true, expiresOn: ktmDay(ktmTime(900)) });
    expect(byOther.status()).toBe(200);
  } finally {
    await api.dispose();
    await other.dispose();
  }
});
