'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/auth-provider';
import { SupportLine } from '@/components/layout/support-contact';
import { Button, LinkButton } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icons';
import { Card, PageLoading } from '@/components/ui/misc';
import { ApiError, api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatMoney } from '@/lib/money';
import type { VerifyResult } from '@/lib/types';

type View =
  | { kind: 'checking' }
  | { kind: 'result'; result: VerifyResult }
  | { kind: 'error'; message: string; notFound: boolean };

const MAX_AUTO_CHECKS = 5;

export function PaymentReturn() {
  const params = useSearchParams();
  const raw = params.get('TXNID') ?? params.get('txnId') ?? '';
  const txnId = /^[A-Za-z0-9-]{1,20}$/.test(raw) ? raw : null;
  const { status, openAuth } = useAuth();
  const [view, setView] = useState<View>({ kind: 'checking' });
  const [attempt, setAttempt] = useState(0);
  const autoChecks = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (status !== 'authed' || !txnId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    api<VerifyResult>('/payments/verify', { method: 'POST', body: { txnId } }).then(
      (result) => {
        if (cancelled) return;
        setView({ kind: 'result', result });
        // The bank may need a moment; look again a few times before asking the customer to.
        if (result.status === 'INITIATED' && autoChecks.current < MAX_AUTO_CHECKS) {
          autoChecks.current += 1;
          timer = setTimeout(() => setAttempt((n) => n + 1), 4000);
        }
      },
      (e: unknown) => {
        if (cancelled) return;
        setView({ kind: 'error', message: errorMessage(e), notFound: e instanceof ApiError && e.status === 404 });
      },
    );
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [status, txnId, attempt]);

  const settled = view.kind === 'result' ? view.result.status : view.kind;
  useEffect(() => {
    if (settled !== 'checking') heading.current?.focus();
  }, [settled]);

  const recheck = () => {
    autoChecks.current = MAX_AUTO_CHECKS;
    setView({ kind: 'checking' });
    setAttempt((n) => n + 1);
  };

  let icon: IconName = 'info';
  let tone = 'bg-tint text-primary';
  let title: string;
  let body: React.ReactNode;
  let actions: React.ReactNode = null;
  let testId = 'payment-unknown';

  if (!txnId) {
    icon = 'alert';
    tone = 'bg-warn-tint text-warn';
    title = 'We could not read the payment reference';
    body = 'This page needs the transaction reference the bank sends back. Open your booking to see whether the payment arrived.';
    actions = <LinkButton href="/account/bookings">My bookings</LinkButton>;
    testId = 'payment-missing-ref';
  } else if (status === 'loading' || (status === 'authed' && view.kind === 'checking')) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <PageLoading label="Checking your payment with the bank…" />
      </div>
    );
  } else if (status === 'anon') {
    icon = 'lock';
    title = 'Sign in to see your payment result';
    body = 'Your session ended while you were at the bank. Sign in again and we will check the payment straight away.';
    actions = (
      <Button onClick={() => openAuth('signin')} data-testid="payment-signin">
        Sign in
      </Button>
    );
    testId = 'payment-needs-signin';
  } else if (view.kind === 'error') {
    icon = 'alert';
    tone = 'bg-danger-tint text-danger';
    title = view.notFound ? 'We could not find this payment' : 'We could not check the payment';
    body = view.notFound ? (
      <>
        This reference does not match a payment on your account. If money left your bank, <SupportLine /> and quote the reference below.
      </>
    ) : (
      `${view.message} Your money is safe: we keep checking with the bank in the background.`
    );
    actions = (
      <>
        {!view.notFound && (
          <Button onClick={recheck} data-testid="payment-recheck">
            Check again
          </Button>
        )}
        <LinkButton href="/account/bookings" variant="outline">
          My bookings
        </LinkButton>
      </>
    );
    testId = 'payment-error';
  } else if (view.kind === 'result') {
    const r = view.result;
    const bookingLink = (
      <LinkButton href={`/account/bookings/${r.bookingId}`} variant={r.status === 'SUCCEEDED' ? 'primary' : 'outline'} data-testid="payment-view-booking">
        View booking
      </LinkButton>
    );
    if (r.status === 'SUCCEEDED') {
      icon = 'check';
      tone = 'bg-success-tint text-success';
      title = 'Payment received';
      body = `The bank has confirmed your payment of ${formatMoney(r.amountPaisa)}. Your booking shows the latest status.`;
      actions = bookingLink;
      testId = 'payment-success';
    } else if (r.status === 'INITIATED') {
      icon = 'clock';
      tone = 'bg-warn-tint text-warn';
      title = 'The bank has not confirmed this payment yet';
      body = 'This can take a minute. If you approved the payment, it will be applied to your booking automatically, even if you close this page.';
      actions = (
        <>
          <Button onClick={recheck} data-testid="payment-recheck">
            Check again
          </Button>
          {bookingLink}
        </>
      );
      testId = 'payment-pending';
    } else {
      icon = 'alert';
      tone = 'bg-danger-tint text-danger';
      title = r.status === 'FAILED' ? 'The payment did not go through' : r.status === 'EXPIRED' ? 'The payment timed out' : 'The payment was cancelled';
      body = 'The bank reports that no money was taken for this attempt. If your booking is still waiting for payment you can try again from checkout.';
      actions = (
        <>
          <LinkButton href={`/checkout/${r.bookingId}`} data-testid="payment-retry">
            Try paying again
          </LinkButton>
          {bookingLink}
        </>
      );
      testId = 'payment-failed';
    }
  } else {
    title = 'Checking your payment';
    body = null;
  }

  return (
    <div className="mx-auto max-w-xl px-4 py-12">
      <Card className="flex flex-col items-center gap-3 px-6 py-10 text-center" data-testid={testId}>
        <span className={cn('flex size-14 items-center justify-center rounded-full', tone)}>
          <Icon name={icon} size={30} />
        </span>
        <h1 ref={heading} tabIndex={-1} className="text-2xl font-extrabold outline-none" data-testid="payment-title">
          {title}
        </h1>
        <p className="text-sm text-secondary" aria-live="polite">
          {body}
        </p>
        {txnId && (
          <p className="text-xs text-secondary">
            Transaction reference <span className="font-mono font-semibold text-ink">{txnId}</span>
          </p>
        )}
        <div className="mt-2 flex flex-wrap justify-center gap-3">{actions}</div>
      </Card>
    </div>
  );
}
