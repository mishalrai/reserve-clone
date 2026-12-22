'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useRef, useState } from 'react';
import { ConfirmDialog, DataTable, Dialog, ErrorBox, FormDialog, Mono, PageHeader, Panel, RowAction, SearchBox, useFields, usePaged } from '@/components/admin/kit';
import { Require, useAdmin } from '@/components/admin/session';
import type { AdminBooking, AssignableDriver } from '@/components/admin/types';
import { adminError, dateOnly, length, money, optional, rupeesText, titleCase, toPaisa } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/field';
import { Alert, Badge, PageLoading, Row } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api, newIdempotencyKey } from '@/lib/api';
import { METHOD_LABEL, PAYMENT_STATUS_LABEL, STATUS_LABEL, routeLine, statusTone } from '@/lib/booking';
import { useQuery } from '@/lib/hooks';
import { formatMoney } from '@/lib/money';
import { SERVICE_LABEL } from '@/lib/search';
import { formatDateTime } from '@/lib/time';

type Action = 'approve' | 'reject' | 'cancel' | 'driver' | 'start' | 'complete' | 'no-show' | 'cash';

const SIMPLE: Record<'approve' | 'start' | 'complete' | 'no-show', { title: string; body: string; label: string; done: string; danger?: boolean }> = {
  approve: { title: 'Approve this booking?', body: 'The customer is told the booking is confirmed.', label: 'Approve', done: 'Booking approved.' },
  start: { title: 'Start the trip?', body: 'The booking moves to "Trip in progress".', label: 'Start trip', done: 'Trip started.' },
  complete: { title: 'Complete the trip?', body: 'The vehicle is released and the customer is thanked. This cannot be undone.', label: 'Complete trip', done: 'Trip completed.' },
  'no-show': { title: 'Mark as a no-show?', body: 'The booking is closed without a refund. This cannot be undone.', label: 'Mark no-show', done: 'Marked as a no-show.', danger: true },
};

function ReasonDialog({ booking, kind, onDone, onClose }: { booking: AdminBooking; kind: 'reject' | 'cancel'; onDone: (b: AdminBooking) => void; onClose: () => void }) {
  const refundable = booking.payment.paidPaisa - booking.payment.refundedPaisa;
  const f = useFields({ reason: '', refund: '' });
  const submit = async () => {
    const ok = f.validate({
      reason: length(3, 300, 'The reason'),
      refund: kind === 'cancel' ? optional((v) => money(0, 'The refund')(v) ?? ((toPaisa(v) ?? 0) > refundable ? `At most ${formatMoney(refundable)} can be refunded on this booking` : null)) : null,
    });
    if (!ok) return false;
    const refundPaisa = kind === 'cancel' && f.v.refund.trim() ? toPaisa(f.v.refund) : undefined;
    onDone(await api<AdminBooking>(`/admin/bookings/${booking.id}/${kind}`, { method: 'POST', body: { reason: f.v.reason.trim(), ...(refundPaisa != null ? { refundPaisa } : {}) } }));
  };
  return (
    <FormDialog title={kind === 'reject' ? `Reject ${booking.reference}` : `Cancel ${booking.reference}`} submitLabel={kind === 'reject' ? 'Reject booking' : 'Cancel booking'} cancelLabel="Keep booking" danger onSubmit={submit} onClose={onClose} testId={`booking-${kind}`}>
      <p className="text-sm text-secondary">
        {kind === 'reject' ? 'The customer is told why, and anything paid is put up for a full refund.' : 'The customer is told why. This cannot be undone.'}
      </p>
      <Textarea label="Reason (shown to the customer)" {...f.text('reason')} maxLength={300} required data-testid={`booking-${kind}-reason`} />
      {kind === 'cancel' && (
        <Input
          label="Refund amount (Rs.)"
          {...f.text('refund')}
          inputMode="decimal"
          hint={`Leave empty to refund everything still refundable (${formatMoney(refundable)}).`}
          data-testid="booking-cancel-refund"
        />
      )}
    </FormDialog>
  );
}

function CashDialog({ booking, onDone, onClose }: { booking: AdminBooking; onDone: (b: AdminBooking) => void; onClose: () => void }) {
  const balance = booking.payment.balancePaisa;
  const f = useFields({ amount: rupeesText(balance) });
  // One key per distinct submission: a retry of the same amount reuses it, so cash is never recorded twice.
  const attempt = useRef<{ amountPaisa: number; key: string } | null>(null);
  const submit = async () => {
    if (!f.validate({ amount: (v) => money(1, 'The amount')(v) ?? ((toPaisa(v) ?? 0) > balance ? `Only ${formatMoney(balance)} is outstanding on this booking` : null) })) return false;
    const amountPaisa = toPaisa(f.v.amount)!;
    if (attempt.current?.amountPaisa !== amountPaisa) attempt.current = { amountPaisa, key: newIdempotencyKey() };
    onDone(await api<AdminBooking>(`/admin/bookings/${booking.id}/cash`, { method: 'POST', body: { amountPaisa }, idempotencyKey: attempt.current.key }));
  };
  return (
    <FormDialog title={`Record cash for ${booking.reference}`} submitLabel="Record cash" onSubmit={submit} onClose={onClose} testId="booking-cash">
      <p className="text-sm text-secondary">Record cash only once it has actually been received. Outstanding: {formatMoney(balance)}.</p>
      <Input label="Amount received (Rs.)" {...f.text('amount')} inputMode="decimal" required data-testid="booking-cash-amount" />
    </FormDialog>
  );
}

function DriverDialog({ booking, onDone, onClose }: { booking: AdminBooking; onDone: (b: AdminBooking) => void; onClose: () => void }) {
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A read made for this picker: it needs bookings.manage only, not the permission to manage drivers.
  const drivers = usePaged<AssignableDriver>('/admin/assignable-drivers', { search }, { pageSize: 8 });
  const assign = async (driverId: string) => {
    setBusy(driverId);
    setError(null);
    try {
      onDone(await api<AdminBooking>(`/admin/bookings/${booking.id}/driver`, { method: 'POST', body: { driverId } }));
      onClose();
    } catch (e) {
      setError(adminError(e));
      setBusy(null);
    }
  };
  return (
    <Dialog title={`Assign a driver to ${booking.reference}`} onClose={busy ? () => {} : onClose} size="lg" testId="booking-driver-dialog">
      <div className="flex flex-col gap-4">
      <SearchBox label="Find a driver" placeholder="Name or phone" onSearch={setSearch} testId="driver-search" />
      {error && <Alert testId="action-error">{error}</Alert>}
      <DataTable<AssignableDriver>
        caption="Drivers"
        testId="driver-picker"
        rows={drivers.data?.items}
        error={drivers.error}
        onRetry={drivers.reload}
        rowKey={(d) => d.id}
        empty="No drivers match."
        minWidth={480}
        columns={[
          { header: 'Driver', cell: (d) => <span className="font-semibold">{d.name}</span> },
          { header: 'Phone', cell: (d) => d.phone },
          { header: 'Licence expires', cell: (d) => dateOnly(d.licenseExpiresOn) || '—', className: 'whitespace-nowrap' },
          { header: 'Status', cell: (d) => <Badge tone={d.status === 'ACTIVE' ? 'green' : 'neutral'}>{titleCase(d.status)}</Badge> },
          {
            header: 'Choose',
            align: 'right',
            cell: (d) => (
              <RowAction onClick={() => assign(d.id)} disabled={busy !== null || d.status !== 'ACTIVE'} testId="driver-pick">
                {busy === d.id ? 'Assigning…' : booking.driver?.id === d.id ? 'Assigned' : 'Assign'}
              </RowAction>
            ),
          },
        ]}
      />
      {drivers.data && drivers.data.total > drivers.data.items.length && <p className="text-xs text-secondary">Showing {drivers.data.items.length} of {drivers.data.total}. Search to narrow the list.</p>}
      </div>
    </Dialog>
  );
}

function Detail({ id }: { id: string }) {
  const { can } = useAdmin();
  const toast = useToast();
  const q = useQuery(`admin:booking:${id}`, (signal) => api<AdminBooking>(`/admin/bookings/${id}`, { signal }));
  const [action, setAction] = useState<Action | null>(null);
  const b = q.data;

  if (q.error) return <ErrorBox error={q.error} onRetry={q.reload} title="This booking could not be loaded" testId="booking-error" />;
  if (!b) return <PageLoading label="Loading booking…" />;

  // The list answer has no `customer`; keep the one already loaded when an action returns the booking.
  const done = (message: string) => (next: AdminBooking) => {
    q.mutate({ ...next, customer: next.customer ?? b.customer });
    toast(message, 'success');
  };
  const manage = can('bookings.manage');
  const s = b.status;
  const buttons: { action: Action; label: string; show: boolean; variant?: 'primary' | 'outline' | 'danger' }[] = [
    { action: 'approve', label: 'Approve', show: manage && s === 'PENDING_CONFIRMATION', variant: 'primary' },
    { action: 'reject', label: 'Reject', show: manage && s === 'PENDING_CONFIRMATION', variant: 'danger' },
    { action: 'driver', label: b.driver ? 'Change driver' : 'Assign driver', show: manage && b.serviceType !== 'SELF_DRIVE' && ['PENDING_CONFIRMATION', 'CONFIRMED', 'IN_PROGRESS'].includes(s) },
    { action: 'start', label: 'Start trip', show: manage && s === 'CONFIRMED', variant: 'primary' },
    { action: 'complete', label: 'Complete trip', show: manage && s === 'IN_PROGRESS', variant: 'primary' },
    { action: 'cash', label: 'Record cash', show: can('payments.record') && ['PENDING_CONFIRMATION', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(s) && b.payment.balancePaisa > 0 },
    { action: 'no-show', label: 'No-show', show: manage && s === 'CONFIRMED' },
    { action: 'cancel', label: 'Cancel booking', show: manage && ['HELD', 'PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED'].includes(s), variant: 'danger' },
  ];
  const shown = buttons.filter((x) => x.show);
  const simple = action === 'approve' || action === 'start' || action === 'complete' || action === 'no-show' ? action : null;

  return (
    <div className="flex flex-col gap-5" data-testid="booking-detail" data-booking-id={b.id} data-status={b.status}>
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone={statusTone(s)} className="text-sm">
          <span data-testid="booking-status">{STATUS_LABEL[s]}</span>
        </Badge>
        <span className="text-lg font-extrabold" data-testid="booking-reference">
          {b.reference}
        </span>
        <span className="text-sm text-secondary">
          {SERVICE_LABEL[b.serviceType]} · booked {formatDateTime(b.createdAt)}
        </span>
      </div>

      {shown.length > 0 && (
        <Panel title="Actions" testId="booking-actions">
          <div className="flex flex-wrap gap-2">
            {shown.map((x) => (
              <Button key={x.action} size="sm" variant={x.variant ?? 'outline'} onClick={() => setAction(x.action)} data-testid={`booking-${x.action}`}>
                {x.label}
              </Button>
            ))}
          </div>
        </Panel>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel title="Trip">
          <dl>
            <Row label="Route">{routeLine(b)}</Row>
            <Row label="Pickup">{formatDateTime(b.pickupAt)}</Row>
            {b.returnAt && <Row label="Return">{formatDateTime(b.returnAt)}</Row>}
            {b.pickupPoint && <Row label="Pickup point">{b.pickupPoint}</Row>}
            {b.dropoffPoint && <Row label="Drop-off point">{b.dropoffPoint}</Row>}
            {b.flightNumber && <Row label="Flight">{b.flightNumber}</Row>}
            {b.passengers != null && <Row label="Passengers">{b.passengers}</Row>}
            {b.notes && <Row label="Notes">{b.notes}</Row>}
            {b.cancelReason && <Row label="Closing reason">{b.cancelReason}</Row>}
          </dl>
        </Panel>
        <Panel title="Customer">
          <dl>
            <Row label="Contact name">{b.contact.name ?? '—'}</Row>
            <Row label="Contact phone">{b.contact.phone ?? '—'}</Row>
            <Row label="Contact email">{b.contact.email ?? '—'}</Row>
            {b.customer && (
              <Row label="Account">
                {can('users.view') ? (
                  <Link href={`/admin/users/${b.customer.id}`} className="text-primary hover:underline">
                    {b.customer.fullName} ({b.customer.email})
                  </Link>
                ) : (
                  `${b.customer.fullName} (${b.customer.email})`
                )}
              </Row>
            )}
          </dl>
        </Panel>
        <Panel title="Vehicle and driver">
          <dl>
            <Row label="Vehicle">
              {can('vehicles.view') ? (
                <Link href={`/admin/fleet/vehicles/${b.vehicle.id}`} className="text-primary hover:underline">
                  {b.vehicle.name}
                </Link>
              ) : (
                b.vehicle.name
              )}
            </Row>
            <Row label="Plate">{b.plateNumber}</Row>
            <Row label="Category">{b.vehicle.vehicleType.name}</Row>
            <Row label="Supplier">{b.vehicle.supplier.name}</Row>
            <Row label="Driver">
              <span data-testid="booking-driver-name">{b.serviceType === 'SELF_DRIVE' ? 'Self-drive' : b.driver ? `${b.driver.name}, ${b.driver.phone}` : 'Not assigned'}</span>
            </Row>
          </dl>
        </Panel>
        <Panel title="Price">
          <dl>
            <Row label="Transport">{formatMoney(b.price.transportPaisa)}</Row>
            {b.price.pickupDropPaisa > 0 && <Row label="Pickup and drop">{formatMoney(b.price.pickupDropPaisa)}</Row>}
            {b.price.discountPaisa > 0 && <Row label="Discount">{formatMoney(-b.price.discountPaisa)}</Row>}
            {(b.promoCode || b.price.promoDiscountPaisa > 0) && (
              <Row label="Promo code">
                <span data-testid="booking-promo-code">{b.promoCode ?? 'Code no longer on record'}</span>
                {b.price.promoDiscountPaisa > 0 ? `, ${formatMoney(-b.price.promoDiscountPaisa)}` : ''}
              </Row>
            )}
            <Row label="Total" strong>
              {formatMoney(b.price.totalPaisa)}
            </Row>
            <Row label="Payment">{b.payment.method ? `${METHOD_LABEL[b.payment.method]}${b.payment.plan ? `, ${b.payment.plan === 'FULL' ? 'in full' : 'advance'}` : ''}` : '—'}</Row>
            <Row label="Paid">
              <span data-testid="booking-paid">{formatMoney(b.payment.paidPaisa)}</span>
            </Row>
            {b.payment.refundedPaisa > 0 && <Row label="Refunded">{formatMoney(b.payment.refundedPaisa)}</Row>}
            <Row label="Outstanding">
              <span data-testid="booking-balance">{formatMoney(b.payment.balancePaisa)}</span>
            </Row>
          </dl>
        </Panel>
      </div>

      <div>
        <h2 className="mb-3 text-base font-bold">Payments</h2>
        <DataTable
          caption="Payments on this booking"
          testId="booking-payments"
          rows={b.payments}
          rowKey={(p) => p.id}
          empty="No payments yet."
          columns={[
            { header: 'When', cell: (p) => formatDateTime(p.createdAt), className: 'whitespace-nowrap' },
            { header: 'Method', cell: (p) => METHOD_LABEL[p.method] ?? p.method },
            { header: 'Status', cell: (p) => <Badge tone={p.status === 'SUCCEEDED' ? 'green' : p.status === 'INITIATED' ? 'amber' : 'red'}>{PAYMENT_STATUS_LABEL[p.status] ?? p.status}</Badge> },
            { header: 'Transaction', cell: (p) => <Mono>{p.txnId ?? '—'}</Mono> },
            { header: 'Reconciled', cell: (p) => (p.reconciledAt ? formatDateTime(p.reconciledAt) : 'No') },
            { header: 'Amount', align: 'right', cell: (p) => formatMoney(p.amountPaisa) },
          ]}
        />
      </div>

      <div>
        <h2 className="mb-3 text-base font-bold">Refunds</h2>
        <DataTable
          caption="Refunds on this booking"
          testId="booking-refunds"
          rows={b.refunds}
          rowKey={(r) => r.id}
          empty="No refunds."
          columns={[
            { header: 'Requested', cell: (r) => formatDateTime(r.createdAt), className: 'whitespace-nowrap' },
            { header: 'Status', cell: (r) => <Badge tone={r.status === 'SETTLED' ? 'green' : r.status === 'REJECTED' ? 'red' : 'amber'}>{titleCase(r.status)}</Badge> },
            { header: 'Reason', cell: (r) => `${r.reason}${r.surplus ? ' (payment that was not owed)' : ''}` },
            { header: 'Amount', align: 'right', cell: (r) => formatMoney(r.amountPaisa) },
          ]}
        />
        {b.refunds.length > 0 && can('refunds.view') && (
          <p className="mt-2 text-sm">
            <Link href="/admin/finance/refunds" className="font-semibold text-primary hover:underline">
              Decide and settle refunds
            </Link>
          </p>
        )}
      </div>

      <Panel title="Timeline" testId="booking-timeline">
        {b.timeline.length === 0 ? (
          <p className="text-sm text-secondary">Nothing recorded yet.</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {b.timeline.map((e, i) => (
              <li key={`${e.at}-${i}`} className="flex gap-3 text-sm">
                <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="font-semibold">{STATUS_LABEL[e.status] ?? e.status}</span>
                  <span className="text-secondary"> · {formatDateTime(e.at)}</span>
                  <span className="text-secondary"> · {e.actorId ? (e.actorId === b.userId ? 'customer' : 'staff') : 'system'}</span>
                  {e.note && <span className="block break-words text-secondary">{e.note}</span>}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Panel>

      {simple && (
        <ConfirmDialog
          title={SIMPLE[simple].title}
          confirmLabel={SIMPLE[simple].label}
          danger={SIMPLE[simple].danger}
          testId={`booking-${simple}`}
          onClose={() => setAction(null)}
          onConfirm={async () => done(SIMPLE[simple].done)(await api<AdminBooking>(`/admin/bookings/${b.id}/${simple}`, { method: 'POST' }))}
        >
          {SIMPLE[simple].body}
        </ConfirmDialog>
      )}
      {(action === 'reject' || action === 'cancel') && <ReasonDialog booking={b} kind={action} onDone={done(action === 'reject' ? 'Booking rejected.' : 'Booking cancelled.')} onClose={() => setAction(null)} />}
      {action === 'cash' && <CashDialog booking={b} onDone={done('Cash recorded.')} onClose={() => setAction(null)} />}
      {action === 'driver' && <DriverDialog booking={b} onDone={done('Driver assigned.')} onClose={() => setAction(null)} />}
    </div>
  );
}

export default function BookingDetailPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <>
      <PageHeader title="Booking" back={{ href: '/admin/bookings', label: 'All bookings' }} />
      <Require permission="bookings.view">
        <Detail id={id} />
      </Require>
    </>
  );
}
