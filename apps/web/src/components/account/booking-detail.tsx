'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { SupportLine } from '@/components/layout/support-contact';
import { CostBreakdown, TermBadges, TermsLists } from '@/components/search/vehicle-card';
import { useSettings } from '@/components/settings-provider';
import { VehiclePhoto } from '@/components/search/vehicle-art';
import { Button, LinkButton } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { TextArea } from '@/components/ui/controls';
import { Icon } from '@/components/ui/icons';
import { Alert, Badge, Card, EmptyState, PageLoading, Row } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { ApiError, api, errorMessage } from '@/lib/api';
import { METHOD_LABEL, PAYMENT_STATUS_LABEL, STATUS_LABEL, routeLine, searchAgainHref, serviceLine, statusTone } from '@/lib/booking';
import { telHref } from '@/lib/config';
import { useQuery } from '@/lib/hooks';
import { formatMoney } from '@/lib/money';
import { ENGINE_LABEL } from '@/lib/search';
import { refundPolicy } from '@/lib/settings';
import { formatDateTime } from '@/lib/time';
import type { Booking, BookingStatus, CancellationQuote, PaymentRow } from '@/lib/types';

/** Finished one way or another: the same trip can be searched for again. */
const REBOOKABLE: BookingStatus[] = ['COMPLETED', 'CANCELLED', 'EXPIRED', 'REJECTED', 'NO_SHOW'];
const CANCELLABLE: BookingStatus[] = ['HELD', 'PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED'];
const REFUND_STATUS: Record<string, string> = { REQUESTED: 'Requested', APPROVED: 'Approved', REJECTED: 'Declined', SETTLED: 'Paid back' };
const h2 = 'text-lg font-bold';

export function BookingDetail({ id }: { id: string }) {
  const validId = /^[A-Za-z0-9_-]{1,40}$/.test(id);
  const query = useQuery(validId ? `booking:${id}` : null, (signal) => api<Booking>(`/bookings/${id}`, { signal }));
  const payments = useQuery(validId ? `payments:${id}` : null, (signal) => api<PaymentRow[]>(`/payments/booking/${id}`, { signal }));
  const [cancelling, setCancelling] = useState(false);
  const toast = useToast();
  const b = query.data;

  const back = (
    <Link href="/account/bookings" className="inline-flex items-center gap-1 rounded-btn text-sm font-semibold text-primary" data-testid="back-to-bookings">
      <Icon name="chevronLeft" size={16} /> My bookings
    </Link>
  );

  if (!validId || (query.error instanceof ApiError && query.error.status === 404)) {
    return (
      <div className="flex flex-col gap-4" data-testid="booking-not-found">
        {back}
        <EmptyState icon="alert" title="Booking not found">
          This booking does not exist on your account.
        </EmptyState>
      </div>
    );
  }
  if (query.error && !b) {
    return (
      <div className="flex flex-col gap-4">
        {back}
        <Alert title="This booking could not be loaded">
          {errorMessage(query.error)} If you need help with a booking in the meantime, <SupportLine />.
        </Alert>
        <div>
          <Button variant="outline" onClick={query.reload}>
            Try again
          </Button>
        </div>
      </div>
    );
  }
  if (!b) return <PageLoading label="Loading booking…" />;

  const canCancel = CANCELLABLE.includes(b.status) && b.status !== 'HELD';
  const v = b.vehicle;

  return (
    <article className="flex flex-col gap-4" data-testid="booking-detail" data-status={b.status}>
      {back}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-secondary">
            {serviceLine(b)} · Booking <span data-testid="booking-reference">{b.reference}</span>
          </p>
          <h1 className="text-2xl font-extrabold">{routeLine(b)}</h1>
        </div>
        <Badge tone={statusTone(b.status)} className="!px-3 !py-1 !text-sm">
          <span data-testid="booking-status">{STATUS_LABEL[b.status]}</span>
        </Badge>
      </header>

      {b.status === 'HELD' && (
        <Alert tone="info" title="This reservation is not booked yet">
          <Link href={`/checkout/${b.id}`} className="font-bold text-primary underline">
            Continue to checkout
          </Link>{' '}
          before the reservation time runs out.
        </Alert>
      )}
      {b.status === 'PENDING_PAYMENT' && (
        <Alert tone="warn" title="Payment needed to confirm this booking">
          {formatMoney(Math.max(0, b.payment.duePaisa - b.payment.paidPaisa))} is due.{' '}
          <Link href={`/checkout/${b.id}`} className="font-bold text-primary underline" data-testid="booking-pay-now">
            Pay now
          </Link>
        </Alert>
      )}
      {b.status === 'PENDING_CONFIRMATION' && (
        <Alert tone="info" title="Waiting for our team to confirm">
          Cash bookings are checked by our team. You will be notified as soon as this one is confirmed.
        </Alert>
      )}
      {(b.status === 'CANCELLED' || b.status === 'REJECTED') && b.cancelReason && (
        <Alert tone="warn" title={b.status === 'CANCELLED' ? 'This booking was cancelled' : 'This booking was declined'}>
          Reason: {b.cancelReason}
        </Alert>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card className="p-5">
            <h2 className={h2}>Trip</h2>
            <dl className="mt-3">
              <Row label="Pickup">
                {b.pickup.name}
                <span className="block text-xs font-medium text-secondary">{formatDateTime(b.pickupAt)}</span>
              </Row>
              {b.destination && (
                <Row label="Destination">
                  {b.destination.name}
                  {b.etaAt && <span className="block text-xs font-medium text-secondary">Arrives about {formatDateTime(b.etaAt)}</span>}
                </Row>
              )}
              {b.returnAt && <Row label="Return">{formatDateTime(b.returnAt)}</Row>}
              {b.packageTitle && <Row label="Package">{b.packageTitle}</Row>}
              {b.hourlyPlanName && <Row label="Plan">{b.hourlyPlanName}</Row>}
              {b.pickupPoint && <Row label="Pickup point">{b.pickupPoint}</Row>}
              {b.dropoffPoint && <Row label="Drop-off point">{b.dropoffPoint}</Row>}
              {b.flightNumber && <Row label="Flight number">{b.flightNumber}</Row>}
              {b.passengers != null && <Row label="Passengers">{b.passengers}</Row>}
              {b.notes && <Row label="Notes">{b.notes}</Row>}
            </dl>
          </Card>

          <Card className="p-5">
            <h2 className={h2}>Vehicle</h2>
            <div className="mt-3 flex gap-4">
              <VehiclePhoto src={v.images[0]} alt={v.name} className="aspect-[4/3] w-32 shrink-0 rounded-btn" />
              <div className="min-w-0">
                <p className="font-bold">{v.name}</p>
                <p className="text-sm text-secondary">
                  {v.vehicleType.name} · {ENGINE_LABEL[v.engine]} · {v.gear === 'AUTOMATIC' ? 'Automatic' : 'Manual'} · {v.seats} seats · {v.year}
                </p>
                <p className="text-sm text-secondary">Operated by {v.supplier.name}</p>
                <div className="mt-2">
                  <TermBadges badges={b.terms.badges} />
                </div>
              </div>
            </div>
          </Card>

          <Card className="p-5" data-testid="booking-driver">
            <h2 className={h2}>Driver</h2>
            {b.driver ? (
              <dl className="mt-3">
                <Row label="Name">{b.driver.name}</Row>
                <Row label="Phone">
                  <a href={telHref(b.driver.phone)} className="text-primary underline">
                    {b.driver.phone}
                  </a>
                </Row>
              </dl>
            ) : (
              <p className="mt-2 text-sm text-secondary">
                {b.serviceType === 'SELF_DRIVE' ? 'This is a self-drive booking, so no driver is assigned.' : b.status === 'CONFIRMED' ? 'Your driver’s name and phone number will appear here before the trip.' : 'Driver details are shared once the booking is confirmed.'}
              </p>
            )}
          </Card>

          {(b.contact.name || b.contact.phone || b.contact.email) && (
            <Card className="p-5">
              <h2 className={h2}>Contact for this trip</h2>
              <dl className="mt-3">
                {b.contact.name && <Row label="Name">{b.contact.name}</Row>}
                {b.contact.phone && <Row label="Phone">{b.contact.phone}</Row>}
                {b.contact.email && <Row label="Email">{b.contact.email}</Row>}
              </dl>
            </Card>
          )}

          <Card className="p-5">
            <h2 className={h2}>What is included</h2>
            <div className="mt-3">
              <TermsLists terms={b.terms} />
            </div>
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Card className="p-5" data-testid="booking-payment">
            <h2 className={h2}>Price and payment</h2>
            <div className="mt-3">
              <CostBreakdown price={b.price} promoLabel={b.promoCode ? `Promo ${b.promoCode}` : undefined} />
            </div>
            <dl className="mt-3 border-t border-line/50 pt-3">
              <Row label="Payment method">{b.payment.method ? METHOD_LABEL[b.payment.method] : 'Not chosen yet'}</Row>
              {b.payment.method && b.payment.method !== 'CASH' && <Row label="Plan">{b.payment.plan === 'ADVANCE' ? 'Advance now, balance in cash' : 'Paid in full online'}</Row>}
              <Row label="Paid">
                <span data-testid="booking-paid">{formatMoney(b.payment.paidPaisa)}</span>
              </Row>
              {b.payment.refundedPaisa > 0 && <Row label="Refunded">{formatMoney(b.payment.refundedPaisa)}</Row>}
              {!['CANCELLED', 'REJECTED', 'EXPIRED', 'NO_SHOW'].includes(b.status) && <Row label="Still to pay">{formatMoney(b.payment.balancePaisa)}</Row>}
            </dl>
            {payments.data && payments.data.length > 0 && (
              <>
                <h3 className="mt-4 text-sm font-bold">Online payment attempts</h3>
                <ul className="mt-2 flex flex-col gap-2" data-testid="payment-attempts">
                  {payments.data.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 rounded-btn bg-page px-3 py-2 text-sm">
                      <span>
                        <span className="font-semibold">{formatMoney(p.amountPaisa)}</span>
                        <span className="block text-xs text-secondary">{formatDateTime(p.createdAt)}</span>
                      </span>
                      <Badge tone={p.status === 'SUCCEEDED' ? 'green' : p.status === 'INITIATED' ? 'amber' : 'red'}>{PAYMENT_STATUS_LABEL[p.status]}</Badge>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {payments.error ? <p className="mt-3 text-xs text-secondary">Payment attempts could not be loaded.</p> : null}
            {b.refunds.length > 0 && (
              <>
                <h3 className="mt-4 text-sm font-bold">Refunds</h3>
                <ul className="mt-2 flex flex-col gap-2" data-testid="booking-refunds">
                  {b.refunds.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-3 rounded-btn bg-page px-3 py-2 text-sm">
                      <span>
                        <span className="font-semibold">{formatMoney(r.amountPaisa)}</span>
                        <span className="block text-xs text-secondary">{formatDateTime(r.createdAt)}</span>
                      </span>
                      <Badge tone={r.status === 'SETTLED' ? 'green' : r.status === 'REJECTED' ? 'red' : 'amber'}>{REFUND_STATUS[r.status] ?? r.status}</Badge>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>

          <Card className="p-5">
            <h2 className={h2}>Timeline</h2>
            <ol className="mt-3 flex flex-col" data-testid="booking-timeline">
              {b.timeline.map((e, i) => (
                <li key={`${e.status}-${e.at}`} className="relative flex gap-3 pb-4 last:pb-0">
                  {i < b.timeline.length - 1 && <span className="absolute left-[7px] top-4 h-full w-px bg-line" aria-hidden="true" />}
                  <span className="relative mt-1 size-[15px] shrink-0 rounded-full border-[3px] border-primary bg-surface" aria-hidden="true" />
                  <span>
                    <span className="block text-sm font-bold">{STATUS_LABEL[e.status]}</span>
                    <span className="block text-xs text-secondary">{formatDateTime(e.at)}</span>
                  </span>
                </li>
              ))}
            </ol>
          </Card>

          {canCancel && (
            <Card className="p-5">
              <h2 className={h2}>Need to cancel?</h2>
              <p className="mt-1 text-sm text-secondary">We will show you exactly what would be refunded before anything is cancelled.</p>
              <Button variant="outline" className="mt-3 !border-danger !text-danger" onClick={() => setCancelling(true)} data-testid="booking-cancel">
                Cancel booking
              </Button>
            </Card>
          )}
          {REBOOKABLE.includes(b.status) && (
            <LinkButton href={searchAgainHref(b)} variant="outline" data-testid="booking-book-again">
              Book again
            </LinkButton>
          )}
        </div>
      </div>

      {cancelling && (
        <CancelDialog
          booking={b}
          onClose={() => setCancelling(false)}
          onCancelled={(next) => {
            query.mutate(next);
            payments.reload();
            setCancelling(false);
            toast(`Booking ${next.reference} has been cancelled.`, 'success');
          }}
        />
      )}
    </article>
  );
}

function CancelDialog({ booking, onClose, onCancelled }: { booking: Booking; onClose: () => void; onCancelled: (b: Booking) => void }) {
  const quote = useQuery(`cancel-quote:${booking.id}`, (signal) => api<CancellationQuote>(`/bookings/${booking.id}/cancellation-quote`, { signal }));
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const q = quote.data;
  const paid = booking.payment.paidPaisa - booking.payment.refundedPaisa;
  const settings = useSettings();
  // The rules behind the figure, written from the same tiers the API applies. Only the rules for
  // how this booking was paid are listed, and only when the settings could actually be read.
  const policy = refundPolicy(settings);
  const rules = !settings.live || paid <= 0 ? [] : booking.payment.plan === 'ADVANCE' ? policy.advance : policy.full;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) return setReasonError('Please tell us why you are cancelling (at least 3 characters)');
    setReasonError(null);
    setBusy(true);
    setError(null);
    try {
      onCancelled(await api<Booking>(`/bookings/${booking.id}/cancel`, { method: 'POST', body: { reason: reason.trim() } }));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} title={`Cancel booking ${booking.reference}?`} size="sm" testId="cancel-dialog">
      {quote.error ? (
        <div className="flex flex-col gap-3">
          <Alert title="The refund could not be worked out">{errorMessage(quote.error)}</Alert>
          <Button variant="outline" onClick={quote.reload}>
            Try again
          </Button>
        </div>
      ) : !q ? (
        <PageLoading label="Working out your refund…" />
      ) : !q.allowed ? (
        <div className="flex flex-col gap-3" data-testid="cancel-not-allowed">
          <Alert tone="warn" title="This booking can no longer be cancelled online">
            The pickup time has passed or the trip has already started. To change this booking, <SupportLine />.
          </Alert>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="rounded-card bg-page p-4" data-testid="cancel-quote">
            <dl>
              <Row label="Paid so far">{formatMoney(Math.max(0, paid))}</Row>
              <Row label="Refund if you cancel now" strong>
                <span data-testid="cancel-refund">{formatMoney(q.refundPaisa)}</span>
              </Row>
            </dl>
            <p className="mt-2 text-xs text-secondary">
              {q.rule}.{q.hoursBeforePickup > 0 && ` Pickup is in about ${q.hoursBeforePickup >= 48 ? `${Math.floor(q.hoursBeforePickup / 24)} days` : `${Math.floor(q.hoursBeforePickup)} hours`}.`}
              {q.refundPaisa > 0 && ' Refunds go back to the account you paid from after our finance team approves them.'}
            </p>
            {rules.length > 0 && (
              <div className="mt-3 border-t border-line/50 pt-3 text-xs text-secondary" data-testid="cancel-policy">
                <p className="font-semibold text-ink">{booking.payment.plan === 'ADVANCE' ? 'How refunds work for an advance' : 'How refunds work when you paid in full'}</p>
                <ul className="mt-1 list-disc pl-4">
                  {rules.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          {error && <Alert testId="cancel-error">{error}</Alert>}
          <TextArea label="Why are you cancelling?" required value={reason} onChange={(e) => setReason(e.target.value)} error={reasonError} maxLength={300} data-testid="cancel-reason" />
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="outline" onClick={onClose} disabled={busy}>
              Keep booking
            </Button>
            <Button type="submit" variant="danger" loading={busy} data-testid="cancel-confirm">
              Cancel booking
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
