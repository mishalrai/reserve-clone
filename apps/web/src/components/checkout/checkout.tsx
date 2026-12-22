'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '@/components/auth/auth-provider';
import { SupportLine } from '@/components/layout/support-contact';
import { useRefreshSettings, useSettings } from '@/components/settings-provider';
import { CostBreakdown, TermBadges } from '@/components/search/vehicle-card';
import { VehiclePhoto } from '@/components/search/vehicle-art';
import { Button, LinkButton } from '@/components/ui/button';
import { Checkbox, Input, RadioCard, Select, Textarea } from '@/components/ui/field';
import { Icon } from '@/components/ui/icons';
import { Alert, Card, EmptyState, PageLoading, Row } from '@/components/ui/misc';
import { ApiError, api, errorCode, errorMessage, newIdempotencyKey } from '@/lib/api';
import { METHOD_LABEL, postToGateway, routeLine, searchAgainHref, serviceLine } from '@/lib/booking';
import { cn } from '@/lib/cn';
import { EMAIL_RE, PHONE_RE } from '@/lib/config';
import { useHydrated, useNow, useQuery } from '@/lib/hooks';
import { formatMoney } from '@/lib/money';
import { ENGINE_LABEL, tripErrorMessage } from '@/lib/search';
import { advanceDuePaisa, holdLabel, refundPolicy } from '@/lib/settings';
import { formatCountdown, formatDate, formatDateTime, formatTime } from '@/lib/time';
import type { Booking, Me, PaymentMethod, PaymentPlan, PaymentRedirect } from '@/lib/types';
import { rememberedSearch } from '@/lib/use-hold';

const sectionTitle = 'text-lg font-bold';

function useSearchAgain(booking: Booking | undefined): string {
  const hydrated = useHydrated();
  if (!booking) return '/';
  return (hydrated ? rememberedSearch(booking.id) : null) ?? searchAgainHref(booking);
}

export function Checkout({ bookingId }: { bookingId: string }) {
  const { status, user, openAuth } = useAuth();
  const validId = /^[A-Za-z0-9_-]{1,40}$/.test(bookingId);
  const query = useQuery(status === 'authed' && validId ? `booking:${bookingId}` : null, (signal) => api<Booking>(`/bookings/${bookingId}`, { signal }));
  const booking = query.data;

  let body: React.ReactNode;
  if (status === 'loading' || (status === 'authed' && validId && !booking && !query.error)) {
    body = <PageLoading label="Loading your reservation…" />;
  } else if (status === 'anon') {
    body = (
      <EmptyState icon="lock" title="Sign in to continue your booking" action={<Button onClick={() => openAuth('signin')} data-testid="checkout-signin">Sign in</Button>}>
        Reservations belong to the account that made them.
      </EmptyState>
    );
  } else if (!booking || !user) {
    const missing = !validId || (query.error instanceof ApiError && query.error.status === 404);
    body = (
      <div data-testid="checkout-error">
        <EmptyState
          icon="alert"
          title={missing ? 'We could not find this reservation' : 'Your reservation could not be loaded'}
          action={
            <div className="flex gap-2">
              {!missing && <Button onClick={query.reload}>Try again</Button>}
              <LinkButton href="/" variant="outline">
                Start a new search
              </LinkButton>
            </div>
          }
        >
          {missing ? (
            'It may belong to a different account, or the link may be incomplete.'
          ) : (
            <>
              {errorMessage(query.error)} If you need help with a booking, <SupportLine />.
            </>
          )}
        </EmptyState>
      </div>
    );
  } else {
    body = <CheckoutBody key={booking.id} booking={booking} user={user} onBooking={query.mutate} reload={query.reload} />;
  }

  return <div className="mx-auto max-w-[1280px] px-4 py-8 md:px-8">{body}</div>;
}

function CheckoutBody({ booking, user, onBooking, reload }: { booking: Booking; user: Me; onBooking: (b: Booking) => void; reload: () => void }) {
  const now = useNow();
  const again = useSearchAgain(booking);
  const settings = useSettings();
  const expiresAt = booking.holdExpiresAt ? new Date(booking.holdExpiresAt).getTime() : null;
  const remaining = expiresAt !== null && now > 0 ? expiresAt - now : null;
  const ranOut = remaining !== null && remaining <= 0;

  // When the clock runs out, ask the server what really happened (a payment may have landed).
  const asked = useRef(false);
  useEffect(() => {
    if (!ranOut || asked.current) return;
    asked.current = true;
    const t = setTimeout(reload, 1500);
    return () => clearTimeout(t);
  }, [ranOut, reload]);

  if (booking.status === 'EXPIRED' || (booking.status === 'HELD' && ranOut)) {
    return (
      <div data-testid="checkout-expired">
        <EmptyState
          icon="clock"
          title="Your reservation time ran out"
          action={
            <LinkButton href={again} data-testid="checkout-search-again">
              Search again
            </LinkButton>
          }
        >
          We hold a vehicle for {holdLabel(settings)} so nobody else can take it while you check out. That time has passed and the vehicle is back on sale. Nothing was charged.
        </EmptyState>
      </div>
    );
  }

  if (booking.status === 'CONFIRMED' || booking.status === 'PENDING_CONFIRMATION') return <Confirmation booking={booking} />;

  if (booking.status === 'PENDING_PAYMENT') return <AwaitingPayment booking={booking} remaining={remaining} ranOut={ranOut} again={again} />;

  if (booking.status !== 'HELD') {
    return (
      <EmptyState icon="info" title="This reservation is closed" action={<LinkButton href={`/account/bookings/${booking.id}`}>View booking</LinkButton>}>
        Booking {booking.reference} can no longer be changed from checkout.
      </EmptyState>
    );
  }

  return <CheckoutForm booking={booking} user={user} remaining={remaining} onBooking={onBooking} reload={reload} />;
}

function HoldBanner({ remaining, label }: { remaining: number | null; label: string }) {
  const low = remaining !== null && remaining < 60_000;
  return (
    <div className={cn('flex items-center gap-3 rounded-card px-4 py-3', low ? 'bg-danger-tint text-danger' : 'bg-tint text-primary-dark')} data-testid="hold-banner">
      <Icon name="clock" size={22} className="shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">{label}</p>
        <p className="text-xs text-ink">Complete this step before the time runs out.</p>
      </div>
      <span role="timer" aria-label="Time remaining" className="text-2xl font-extrabold tabular-nums" data-testid="hold-countdown">
        {remaining === null ? '–:––' : formatCountdown(remaining)}
      </span>
      {/* Announced once, when a minute is left, rather than every second. */}
      <span className="sr-only" aria-live="assertive">
        {low ? 'Less than one minute left to complete your booking.' : ''}
      </span>
    </div>
  );
}

function TripSummary({ booking }: { booking: Booking }) {
  const v = booking.vehicle;
  return (
    <>
      <div className="flex gap-3">
        <VehiclePhoto src={v.images[0]} alt={v.name} className="aspect-[4/3] w-28 shrink-0 rounded-btn" />
        <div className="min-w-0">
          <p className="truncate font-bold">{v.name}</p>
          <p className="text-sm text-secondary">
            {v.vehicleType.name} · {ENGINE_LABEL[v.engine]} · {v.seats} seats
          </p>
          <div className="mt-1.5">
            <TermBadges badges={booking.terms.badges} />
          </div>
        </div>
      </div>
      <dl className="mt-4 border-t border-line/50 pt-3">
        <Row label="Service">{serviceLine(booking)}</Row>
        <Row label="Date">{formatDate(booking.pickupAt)}</Row>
        <Row label={booking.packageTitle ? 'Package' : booking.hourlyPlanName ? 'Plan' : 'From'}>
          {booking.packageTitle ?? (booking.hourlyPlanName ? routeLine(booking) : booking.pickup.name)}
          <span className="block text-xs font-medium text-secondary">Pickup {formatTime(booking.pickupAt)}</span>
        </Row>
        {booking.destination && (
          <Row label="To">
            {booking.destination.name}
            {booking.etaAt && <span className="block text-xs font-medium text-secondary">Arrives about {formatTime(booking.etaAt)}</span>}
          </Row>
        )}
        {booking.returnAt && <Row label="Return">{formatDateTime(booking.returnAt)}</Row>}
      </dl>
    </>
  );
}

function CheckoutForm({ booking, user, remaining, onBooking, reload }: { booking: Booking; user: Me; remaining: number | null; onBooking: (b: Booking) => void; reload: () => void }) {
  const methods = useQuery('payment-methods', () => api<{ methods: PaymentMethod[] }>('/bookings/payment-methods'));
  const [name, setName] = useState(booking.contact.name ?? user.fullName);
  const [phone, setPhone] = useState(booking.contact.phone ?? user.phone ?? '+977');
  const [email, setEmail] = useState(booking.contact.email ?? user.email);
  const [pickupPoint, setPickupPoint] = useState(booking.pickupPoint ?? '');
  const [dropoffPoint, setDropoffPoint] = useState(booking.dropoffPoint ?? '');
  const [flightNumber, setFlightNumber] = useState(booking.flightNumber ?? '');
  const [notes, setNotes] = useState(booking.notes ?? '');
  const [passengers, setPassengers] = useState(1);
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [plan, setPlan] = useState<PaymentPlan>('FULL');
  const [marketing, setMarketing] = useState(user.marketingOptIn);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ message: string; code: string | null } | null>(null);

  const [promo, setPromo] = useState('');
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoError, setPromoError] = useState<string | null>(null);
  // The booking itself says which code is applied, so it is still named after a reload.
  const appliedCode = booking.promoCode;
  const hasPromo = booking.price.promoDiscountPaisa > 0 || appliedCode !== null;

  // What is due now for each way of paying, worked out the way the API will when the booking is
  // placed. The settings are read again on arrival so the advance shown is the current one; if
  // they cannot be read at all, no advance figure is quoted (the bank page still shows it).
  const settings = useSettings();
  const refreshSettings = useRefreshSettings();
  useEffect(() => {
    void refreshSettings();
  }, [refreshSettings]);
  const totalPaisa = booking.price.totalPaisa;
  const advancePaisa = settings.live ? advanceDuePaisa(totalPaisa, settings.advancePercent) : null;
  const policy = refundPolicy(settings);

  const paymentKey = useRef<string | null>(null);
  const errorBox = useRef<HTMLDivElement>(null);
  const selfDrive = booking.serviceType === 'SELF_DRIVE';
  const online = method !== 'CASH';
  const available = methods.data?.methods ?? ['CASH'];

  const applyPromo = async (e: FormEvent) => {
    e.preventDefault();
    const code = promo.trim();
    if (!/^[A-Za-z0-9-]{3,30}$/.test(code)) return setPromoError('Enter a valid promo code');
    setPromoBusy(true);
    setPromoError(null);
    try {
      onBooking(await api<Booking>(`/bookings/${booking.id}/promo`, { method: 'POST', body: { code } }));
      setPromo('');
    } catch (err) {
      setPromoError(errorMessage(err));
      if (errorCode(err) === 'HOLD_EXPIRED' || errorCode(err) === 'NOT_HELD') reload();
    } finally {
      setPromoBusy(false);
    }
  };

  const removePromo = async () => {
    setPromoBusy(true);
    setPromoError(null);
    try {
      onBooking(await api<Booking>(`/bookings/${booking.id}/promo`, { method: 'DELETE' }));
    } catch (err) {
      setPromoError(errorMessage(err));
    } finally {
      setPromoBusy(false);
    }
  };

  const fail = (err: unknown) => {
    const code = errorCode(err);
    const message =
      code === 'LICENCE_REQUIRED'
        ? 'Self-drive bookings need an approved driving licence on your account.'
        : code === 'HOLD_EXPIRED'
          ? 'Your reservation time ran out before the booking was placed.'
          : code === 'PAYMENT_METHOD_UNAVAILABLE'
            ? 'That payment method is not available right now. Please choose another.'
            : code === 'PROMO_INVALID'
              ? `${errorMessage(err)}. Remove the promo code to continue.`
              : tripErrorMessage(code, errorMessage(err));
    setFailure({ message, code });
    if (code === 'HOLD_EXPIRED' || code === 'NOT_HELD' || code === 'PROMO_INVALID') reload();
    if (code === 'PAYMENT_METHOD_UNAVAILABLE') methods.reload();
    requestAnimationFrame(() => errorBox.current?.focus());
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanPhone = phone.replace(/[\s()-]/g, '');
    const errs: Record<string, string> = {};
    if (name.trim().length < 2) errs.name = 'Full name is required';
    if (!PHONE_RE.test(cleanPhone)) errs.phone = 'Enter the number with country code, e.g. +9779800000000';
    if (!EMAIL_RE.test(email.trim())) errs.email = 'Enter a valid email address';
    if (pickupPoint.trim().length < 3) errs.pickupPoint = 'Tell the driver where to meet you';
    if (flightNumber.trim() && !/^[A-Za-z0-9 -]{2,10}$/.test(flightNumber.trim())) errs.flightNumber = 'Flight numbers look like RA 205';
    setErrors(errs);
    if (Object.keys(errs).length) {
      setFailure({ message: 'Please fix the highlighted fields.', code: null });
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="checkout-form"] [aria-invalid="true"]')?.focus());
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const confirmed = await api<Booking>(`/bookings/${booking.id}/confirm`, {
        method: 'POST',
        body: {
          contactName: name.trim(),
          contactPhone: cleanPhone,
          contactEmail: email.trim(),
          pickupPoint: pickupPoint.trim(),
          dropoffPoint: dropoffPoint.trim() || undefined,
          flightNumber: flightNumber.trim() || undefined,
          notes: notes.trim() || undefined,
          passengers,
          paymentMethod: method,
          paymentPlan: online ? plan : undefined,
          marketingOptIn: marketing,
        },
      });
      if (confirmed.status === 'PENDING_PAYMENT') {
        // One key for this payment attempt; a retry of the same click reuses it.
        paymentKey.current ??= newIdempotencyKey();
        try {
          const pay = await api<PaymentRedirect>('/payments', { method: 'POST', body: { bookingId: booking.id }, idempotencyKey: paymentKey.current });
          postToGateway(pay.redirect.url, pay.redirect.fields);
          return; // The browser is leaving for the bank; keep the button busy.
        } catch {
          // The booking exists and is waiting for payment; that screen offers "Pay now" again.
          onBooking(confirmed);
          return;
        }
      }
      onBooking(confirmed);
    } catch (err) {
      fail(err);
    }
    setBusy(false);
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
      <div className="order-2 lg:order-1">
        <h1 className="text-2xl font-extrabold">Complete your booking</h1>
        <form
          onSubmit={submit}
          noValidate
          // Editing anything clears the previous round of field messages; they are checked again on submit.
          onChange={() => {
            if (Object.keys(errors).length) setErrors({});
            if (failure && failure.code === null) setFailure(null);
          }}
          className="mt-4 flex flex-col gap-5"
          data-testid="checkout-form"
        >
          <Card className="p-5">
            <h2 className={sectionTitle}>Contact information</h2>
            <p className="text-sm text-secondary">The driver and our team will use these details for this trip.</p>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <Input label="Full name" required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} error={errors.name} maxLength={80} data-testid="checkout-name" wrapClassName="md:col-span-2" />
              <Input label="Phone number" required type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} error={errors.phone} hint="With country code" icon="phone" data-testid="checkout-phone" />
              <Input label="Email address" required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} icon="mail" data-testid="checkout-email" />
            </div>
          </Card>

          <Card className="p-5">
            <h2 className={sectionTitle}>Pickup and drop-off</h2>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <Input label="Pickup point" required value={pickupPoint} onChange={(e) => setPickupPoint(e.target.value)} error={errors.pickupPoint} placeholder="Hotel, street or landmark" icon="pin" maxLength={200} data-testid="checkout-pickup-point" />
              <Input label="Drop-off point" value={dropoffPoint} onChange={(e) => setDropoffPoint(e.target.value)} placeholder={selfDrive ? 'Where you will return the vehicle' : 'Hotel, street or landmark'} icon="pin" maxLength={200} data-testid="checkout-dropoff-point" />
              <Select label="Passengers" value={String(passengers)} onChange={(e) => setPassengers(Number(e.target.value))} icon="user" data-testid="checkout-passengers">
                {Array.from({ length: Math.min(60, Math.max(1, booking.vehicle.seats)) }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    {i + 1}
                  </option>
                ))}
              </Select>
              <Input label="Flight number (optional)" value={flightNumber} onChange={(e) => setFlightNumber(e.target.value)} error={errors.flightNumber} hint="For airport pickups, so the driver can follow delays" maxLength={10} data-testid="checkout-flight" />
              <Textarea label="Notes for the driver (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} wrapClassName="md:col-span-2" data-testid="checkout-notes" />
            </div>
          </Card>

          <Card className="p-5">
            <h2 className={sectionTitle}>Payment method</h2>
            {methods.loading && !methods.data ? (
              <PageLoading label="Loading payment methods…" />
            ) : (
              <fieldset className="mt-4">
                <legend className="sr-only">Payment method</legend>
                {methods.error ? (
                  <Alert tone="warn" className="mb-3">
                    Online payment options could not be loaded, so only cash is shown.{' '}
                    <button type="button" onClick={methods.reload} className="font-bold underline">
                      Try again
                    </button>
                  </Alert>
                ) : null}
                <div className="grid gap-3">
                  {available.includes('CASH') && (
                    <RadioCard name="method" value="CASH" checked={method === 'CASH'} onChange={() => setMethod('CASH')} title="Cash" description={selfDrive ? 'Pay in cash when you collect the vehicle.' : 'Pay the driver in cash on the day.'} icon="wallet" testId="pay-method-cash" />
                  )}
                  {available.includes('CONNECT_IPS') && (
                    <RadioCard name="method" value="CONNECT_IPS" checked={method === 'CONNECT_IPS'} onChange={() => setMethod('CONNECT_IPS')} title="connectIPS" description="Pay now from your bank account. You will be taken to the bank’s page." icon="shield" testId="pay-method-connect_ips" />
                  )}
                  {available.includes('CARD') && (
                    <RadioCard name="method" value="CARD" checked={method === 'CARD'} onChange={() => setMethod('CARD')} title="Card" description="Pay now by debit or credit card." icon="wallet" testId="pay-method-card" />
                  )}
                </div>
              </fieldset>
            )}
            {online && (
              <fieldset className="mt-5 border-t border-line/50 pt-4">
                <legend className="sr-only">How much to pay now</legend>
                <p className="text-sm font-bold" aria-hidden="true">
                  How much would you like to pay now?
                </p>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <RadioCard name="plan" value="FULL" checked={plan === 'FULL'} onChange={() => setPlan('FULL')} title={`Pay in full · ${formatMoney(totalPaisa)}`} description={`Nothing more to pay on the day.${settings.live && policy.best ? ` ${policy.best}` : ''}`} testId="pay-plan-full" />
                  <RadioCard
                    name="plan"
                    value="ADVANCE"
                    checked={plan === 'ADVANCE'}
                    onChange={() => setPlan('ADVANCE')}
                    title={advancePaisa !== null ? `Pay an advance · ${formatMoney(advancePaisa)}` : 'Pay an advance'}
                    description={
                      advancePaisa !== null
                        ? `${settings.advancePercent}% now to secure the vehicle, and ${formatMoney(totalPaisa - advancePaisa)} in cash at pickup.`
                        : 'Pay part now to secure the vehicle and the rest in cash. The bank page shows the advance before you approve it.'
                    }
                    testId="pay-plan-advance"
                  />
                </div>
              </fieldset>
            )}
            {/* Exactly what leaves the customer's account when they press the button below. */}
            <dl className="mt-5 rounded-card bg-page px-4 py-3" data-testid="pay-now-summary" aria-live="polite">
              {!online ? (
                <>
                  <Row label="To pay now" strong>
                    <span data-testid="pay-now-amount">{formatMoney(0)}</span>
                  </Row>
                  <Row label={selfDrive ? 'In cash when you collect the vehicle' : 'In cash on the day'}>
                    <span data-testid="pay-later-amount">{formatMoney(totalPaisa)}</span>
                  </Row>
                </>
              ) : plan === 'FULL' ? (
                <Row label="To pay now" strong>
                  <span data-testid="pay-now-amount">{formatMoney(totalPaisa)}</span>
                </Row>
              ) : advancePaisa !== null ? (
                <>
                  <Row label={`Advance to pay now (${settings.advancePercent}%)`} strong>
                    <span data-testid="pay-now-amount">{formatMoney(advancePaisa)}</span>
                  </Row>
                  <Row label="Balance in cash at pickup">
                    <span data-testid="pay-later-amount">{formatMoney(totalPaisa - advancePaisa)}</span>
                  </Row>
                </>
              ) : (
                <Row label="Advance to pay now" strong>
                  <span data-testid="pay-now-amount">Shown on the next step</span>
                </Row>
              )}
            </dl>
            {online && plan === 'ADVANCE' && advancePaisa === null && (
              <p className="mt-2 text-xs text-secondary" data-testid="pay-now-unavailable">
                We could not work out the advance just now. You will see the exact amount on the next screen and on the bank’s page before you approve anything.
              </p>
            )}
          </Card>

          <Card className="p-5">
            <h2 className={sectionTitle}>Confirmation</h2>
            <Checkbox className="mt-4" label="Email me offers and travel ideas from Sawari (optional)" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} data-testid="checkout-marketing" />
            <p className="mt-3 text-xs text-secondary">
              By booking you accept our{' '}
              <Link href="/terms" target="_blank" className="font-semibold text-primary underline">
                booking terms and cancellation policy
              </Link>
              .
            </p>
            <div ref={errorBox} tabIndex={-1} className="mt-4 outline-none">
              {failure && (
                <Alert testId="checkout-error-message">
                  {failure.message}
                  {failure.code === 'LICENCE_REQUIRED' && (
                    <>
                      {' '}
                      <Link href="/account/profile#documents" className="font-bold text-primary underline" data-testid="checkout-licence-link">
                        Upload your licence in your profile
                      </Link>
                      . We review documents before a self-drive booking can be placed.
                    </>
                  )}
                  {failure.code === 'TOO_MANY_UNPAID' && (
                    <>
                      {' '}
                      <Link href="/account/bookings" className="font-bold text-primary underline">
                        Go to My bookings
                      </Link>
                    </>
                  )}
                </Alert>
              )}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-4">
              <Button type="submit" size="lg" loading={busy} className="min-w-48" data-testid="checkout-book">
                {online ? 'Book now and pay' : 'Book now'}
              </Button>
              <p className="flex items-center gap-2 text-xs text-secondary">
                <Icon name="shield" size={16} className="text-success" />
                Your details are sent over an encrypted connection and used only for this booking.
              </p>
            </div>
          </Card>
        </form>
      </div>

      <aside className="order-1 flex flex-col gap-4 self-start lg:sticky lg:top-20 lg:order-2" aria-label="Booking summary">
        <HoldBanner remaining={remaining} label="Vehicle reserved for you" />
        <Card className="p-5" data-testid="booking-summary">
          <h2 className={sectionTitle}>Booking summary</h2>
          <div className="mt-4">
            <TripSummary booking={booking} />
          </div>
          <div className="mt-3 border-t border-line/50 pt-3">
            <CostBreakdown price={booking.price} promoLabel={appliedCode ? `Promo ${appliedCode}` : 'Promo code'} />
          </div>
          <div className="mt-4 border-t border-line/50 pt-4">
            {hasPromo ? (
              <div className="flex items-center justify-between gap-3 rounded-btn bg-success-tint px-3 py-2 text-sm" data-testid="promo-applied">
                <span className="flex items-center gap-2 font-semibold text-success">
                  <Icon name="tag" size={16} />
                  {appliedCode ? `${appliedCode} applied` : 'Promo code applied'}
                </span>
                <Button variant="ghost" size="sm" onClick={removePromo} loading={promoBusy} data-testid="promo-remove">
                  Remove
                </Button>
              </div>
            ) : (
              <form onSubmit={applyPromo} noValidate className="flex items-start gap-2">
                <Input label="Promo code" hideLabel placeholder="Promo code" value={promo} onChange={(e) => {
                    setPromo(e.target.value);
                    setPromoError(null);
                  }}
                  error={promoError} maxLength={30} autoCapitalize="characters" icon="tag" wrapClassName="min-w-0 flex-1" data-testid="promo-code" />
                <Button type="submit" variant="outline" loading={promoBusy} disabled={!promo.trim()} data-testid="promo-apply">
                  Apply
                </Button>
              </form>
            )}
            {hasPromo && promoError && (
              <p role="alert" className="mt-2 text-xs font-medium text-danger">
                {promoError}
              </p>
            )}
          </div>
        </Card>
      </aside>
    </div>
  );
}

function AwaitingPayment({ booking, remaining, ranOut, again }: { booking: Booking; remaining: number | null; ranOut: boolean; again: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = useRef<string | null>(null);
  const due = Math.max(0, booking.payment.duePaisa - booking.payment.paidPaisa);

  const pay = async () => {
    setBusy(true);
    setError(null);
    key.current ??= newIdempotencyKey();
    try {
      const res = await api<PaymentRedirect>('/payments', { method: 'POST', body: { bookingId: booking.id }, idempotencyKey: key.current });
      postToGateway(res.redirect.url, res.redirect.fields);
    } catch (e) {
      // A closed attempt needs a new key; anything else may be retried with the same one.
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) key.current = null;
      const code = errorCode(e);
      setError(
        code === 'HOLD_EXPIRED'
          ? 'The time to pay for this booking has run out.'
          : code === 'TOO_MANY_ATTEMPTS'
            ? 'There have been too many payment attempts for this booking. Please contact support.'
            : errorMessage(e, 'The payment could not be started. Please try again.'),
      );
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4" data-testid="checkout-awaiting-payment">
      <h1 className="text-2xl font-extrabold">Pay to confirm booking {booking.reference}</h1>
      {ranOut ? (
        <Alert tone="warn" title="The payment window has closed" testId="payment-window-closed">
          If you have already paid at your bank, we will confirm the booking as soon as the bank tells us. Otherwise please <Link href={again} className="font-bold text-primary underline">search again</Link>.
        </Alert>
      ) : (
        <HoldBanner remaining={remaining} label="Your vehicle is held while you pay" />
      )}
      <Card className="p-5">
        <TripSummary booking={booking} />
        <dl className="mt-3 border-t border-line/50 pt-3">
          <Row label="Total price">{formatMoney(booking.price.totalPaisa)}</Row>
          <Row label={booking.payment.plan === 'ADVANCE' ? 'Advance to pay now' : 'To pay now'} strong>
            <span data-testid="payment-due">{formatMoney(due)}</span>
          </Row>
          {booking.payment.plan === 'ADVANCE' && <Row label="Balance in cash at pickup">{formatMoney(booking.price.totalPaisa - booking.payment.duePaisa)}</Row>}
        </dl>
        {error && (
          <Alert className="mt-4" testId="payment-error">
            {error} Need help? You can <SupportLine />.
          </Alert>
        )}
        <div className="mt-5 flex flex-wrap gap-3">
          <Button size="lg" onClick={pay} loading={busy} disabled={ranOut} data-testid="checkout-pay">
            Pay {formatMoney(due)} with {METHOD_LABEL[booking.payment.method ?? 'CONNECT_IPS']}
          </Button>
          <LinkButton href={`/account/bookings/${booking.id}`} variant="outline" size="lg">
            View booking
          </LinkButton>
        </div>
        <p className="mt-3 text-xs text-secondary">You will be taken to the bank’s own page to approve the payment. We confirm the result with the bank before your booking is marked as paid.</p>
      </Card>
    </div>
  );
}

function Confirmation({ booking }: { booking: Booking }) {
  const confirmed = booking.status === 'CONFIRMED';
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4" data-testid="checkout-confirmation">
      <Card className="flex flex-col items-center gap-3 px-6 py-8 text-center">
        <span className={cn('flex size-14 items-center justify-center rounded-full', confirmed ? 'bg-success-tint text-success' : 'bg-warn-tint text-warn')}>
          <Icon name={confirmed ? 'check' : 'clock'} size={30} />
        </span>
        <h1 ref={heading} tabIndex={-1} className="text-2xl font-extrabold outline-none">
          {confirmed ? 'Your booking is confirmed' : 'We have received your booking'}
        </h1>
        <p className="text-sm text-secondary">
          {confirmed
            ? 'A confirmation is on its way to your email. Driver details will appear in your booking before the trip.'
            : 'Our team checks cash bookings before confirming them. You will get an email and a notification here as soon as it is confirmed.'}
        </p>
        <p className="rounded-btn bg-page px-4 py-2 text-sm">
          Booking reference <strong className="text-base tracking-wide" data-testid="booking-reference">{booking.reference}</strong>
        </p>
      </Card>
      <Card className="p-5">
        <TripSummary booking={booking} />
        <dl className="mt-3 border-t border-line/50 pt-3">
          <Row label="Total price" strong>
            {formatMoney(booking.price.totalPaisa)}
          </Row>
          <Row label="Payment">
            {booking.payment.method ? METHOD_LABEL[booking.payment.method] : '—'}
            {booking.payment.paidPaisa > 0 && ` · ${formatMoney(booking.payment.paidPaisa)} paid`}
          </Row>
          {booking.payment.balancePaisa > 0 && <Row label="To pay on the day">{formatMoney(booking.payment.balancePaisa)}</Row>}
        </dl>
        <div className="mt-5 flex flex-wrap gap-3">
          <LinkButton href={`/account/bookings/${booking.id}`} data-testid="confirmation-view-booking">
            View booking
          </LinkButton>
          <LinkButton href="/" variant="outline">
            Back to home
          </LinkButton>
        </div>
      </Card>
    </div>
  );
}
