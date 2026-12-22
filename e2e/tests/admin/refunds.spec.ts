import { bookWithCash, fleetScene, fleetTrip, ops, rowWith, toast } from '../../support/admin';
import { query } from '../../support/db';
import { expect, test } from '../../support/fixtures';
import { createStaff, openAdminAs } from '../../support/staff';
import { ktmTime } from '../../support/time';
import { chooseOption, openAs, rupees } from '../../support/ui';

/**
 * A refund passes through three pairs of hands: staff who cancel (and so request it), finance
 * who approve and settle it, and the customer who sees it arrive. The person who asked for the
 * refund may not be the one to approve it.
 */
test('staff cancellation with refund: the canceller cannot approve it; finance approves and settles; the customer sees it paid back', async ({ page, browser, newCustomer }) => {
  test.slow();
  const scene = await fleetScene({ farePaisa: 360_000 });
  const customer = await newCustomer('refund');
  const booking = await bookWithCash(customer, scene.vehicle.id, await fleetTrip(ktmTime(21, 10, 0)));
  // The customer has paid in full before the trip (recorded by a third member of staff).
  await ops.approve(scene.api, booking.id);
  await ops.cash(scene.api, booking.id, booking.price.totalPaisa);
  await scene.api.dispose();
  const amount = rupees(booking.price.totalPaisa);

  // Both have the right to decide refunds; only one of them asked for this one.
  const canceller = await createStaff('ADMIN');
  const finance = await createStaff('FINANCE_MANAGER');

  await test.step('staff cancel the booking with a refund', async () => {
    await openAdminAs(page, canceller, `/admin/bookings/${booking.id}`);
    const detail = page.getByTestId('booking-detail');
    await expect(detail).toHaveAttribute('data-status', 'CONFIRMED');
    await expect(detail.getByTestId('booking-paid')).toHaveText(amount);
    await detail.getByTestId('booking-cancel').click();
    const dialog = page.getByTestId('booking-cancel-dialog');
    await expect(dialog).toContainText(`Leave empty to refund everything still refundable (${amount}).`);

    // A reason is required, and no more than was paid can go back.
    await dialog.getByTestId('booking-cancel-submit').click();
    await expect(dialog.getByText('The reason must be at least 3 characters')).toBeVisible();
    await dialog.getByTestId('booking-cancel-reason').fill('Vehicle breakdown, no replacement available');
    await dialog.getByTestId('booking-cancel-refund').fill(String(booking.price.totalPaisa / 100 + 1));
    await dialog.getByTestId('booking-cancel-submit').click();
    await expect(dialog.getByText(`At most ${amount} can be refunded on this booking`)).toBeVisible();
    await expect(detail).toHaveAttribute('data-status', 'CONFIRMED');

    await dialog.getByTestId('booking-cancel-refund').fill('');
    await dialog.getByTestId('booking-cancel-submit').click();
    await expect(toast(page)).toHaveText(/Booking cancelled\./);
    await expect(detail).toHaveAttribute('data-status', 'CANCELLED');
    await expect(detail).toContainText('Vehicle breakdown, no replacement available');
    const refund = page.getByTestId('booking-refunds-row');
    await expect(refund).toHaveCount(1);
    await expect(refund).toContainText('Requested');
    await expect(refund).toContainText(amount);
    await expect(refund).toContainText('Cancelled by staff: Vehicle breakdown, no replacement available');
    // Requested is not refunded: nothing has left the booking yet.
    await expect(detail.getByTestId('booking-paid')).toHaveText(amount);
  });

  await test.step('the person who cancelled cannot approve their own refund', async () => {
    await page.getByRole('link', { name: 'Decide and settle refunds' }).click();
    await expect(page).toHaveURL(/\/admin\/finance\/refunds$/);
    await chooseOption(page.getByTestId('refunds-status'), 'REQUESTED');
    const row = rowWith(page, 'refunds-table', booking.reference);
    await expect(row).toHaveCount(1);
    await row.getByTestId('refund-approve').click();
    const dialog = page.getByTestId('refund-approve-dialog');
    await dialog.getByTestId('refund-approve-submit').click();
    await expect(dialog.getByTestId('action-error')).toHaveText('A refund you requested must be decided by someone else');
    await dialog.getByTestId('refund-approve-cancel').click();
    // Nor decline it.
    await row.getByTestId('refund-decline').click();
    const decline = page.getByTestId('refund-decline-dialog');
    await decline.getByTestId('refund-note').fill('Changed my mind');
    await decline.getByTestId('refund-decline-submit').click();
    await expect(decline.getByTestId('action-error')).toHaveText('A refund you requested must be decided by someone else');
    await decline.getByTestId('refund-decline-cancel').click();
    const [stored] = await query<{ status: string }>(`SELECT "status"::text AS status FROM "Refund" WHERE "bookingId" = $1`, [booking.id]);
    expect(stored!.status).toBe('REQUESTED');
  });

  await test.step('a finance user approves it, then settles it with a transfer reference', async () => {
    const context = await browser.newContext();
    const desk = await context.newPage();
    await openAdminAs(desk, finance, '/admin/finance/refunds');
    const row = rowWith(desk, 'refunds-table', booking.reference);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(amount);
    await expect(row).toContainText('Cash');
    await expect(row).toContainText('Requested');
    // It cannot be settled before it is approved.
    await expect(row.getByTestId('refund-settle')).toHaveCount(0);

    await row.getByTestId('refund-approve').click();
    const approve = desk.getByTestId('refund-approve-dialog');
    await approve.getByTestId('refund-note').fill('Checked against the cash book');
    await approve.getByTestId('refund-approve-submit').click();
    await expect(toast(desk)).toHaveText(/Refund approved\./);
    await expect(row).toContainText('Approved');
    await expect(row).toContainText('Decision note: Checked against the cash book');
    await expect(row.getByTestId('refund-approve')).toHaveCount(0);

    await row.getByTestId('refund-settle').click();
    const settle = desk.getByTestId('refund-settle-dialog');
    // A reference is required and must look like one.
    await settle.getByTestId('refund-settle-submit').click();
    await expect(settle.getByText('The reference must be 3 to 60 letters, digits, spaces or / _ . -')).toBeVisible();
    await settle.getByTestId('refund-reference').fill('NIBL/TRF-20261222-0042');
    await settle.getByTestId('refund-settle-submit').click();
    await expect(toast(desk)).toHaveText(/Refund settled\./);
    await expect(row).toContainText('Settled');
    await expect(row).toContainText('ref NIBL/TRF-20261222-0042');
    await expect(row.getByTestId('refund-settle')).toHaveCount(0);

    // The booking now shows the money as gone back.
    await row.getByRole('link', { name: booking.reference }).click();
    const detail = desk.getByTestId('booking-detail');
    await expect(detail.getByTestId('booking-refunds-row')).toContainText('Settled');
    await expect(detail).toContainText('Refunded');
    await context.close();
  });

  await test.step("the customer's booking page shows the refund as paid back", async () => {
    const context = await browser.newContext();
    const own = await context.newPage();
    await openAs(own, customer, `/account/bookings/${booking.id}`);
    const refunds = own.getByTestId('booking-refunds');
    await expect(refunds.locator('li')).toHaveCount(1);
    await expect(refunds).toContainText(amount);
    await expect(refunds).toContainText('Paid back');
    await expect(own.getByText('Vehicle breakdown, no replacement available').first()).toBeVisible();
    await context.close();
  });

  const [row] = await query<{ status: string; refundedPaisa: number; paidPaisa: number }>(
    `SELECT r."status"::text AS status, b."refundedPaisa", b."paidPaisa" FROM "Refund" r JOIN "Booking" b ON b."id" = r."bookingId" WHERE b."id" = $1`,
    [booking.id],
  );
  expect(row).toEqual({ status: 'SETTLED', refundedPaisa: booking.price.totalPaisa, paidPaisa: booking.price.totalPaisa });
});
