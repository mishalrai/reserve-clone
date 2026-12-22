'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ConfirmDialog, FilterInput, FilterSelect, Mono, PagedTable, PageHeader, RowAction, Toolbar, usePaged } from '@/components/admin/kit';
import { Require, useAdmin } from '@/components/admin/session';
import type { AdminPayment } from '@/components/admin/types';
import { dayToIso } from '@/components/admin/util';
import { Badge } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { METHOD_LABEL, PAYMENT_STATUS_LABEL } from '@/lib/booking';
import { formatMoney } from '@/lib/money';
import { formatDateTime } from '@/lib/time';

function Payments() {
  const { can, me } = useAdmin();
  const toast = useToast();
  const [status, setStatus] = useState('');
  const [method, setMethod] = useState('');
  const [reconciled, setReconciled] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const query = usePaged<AdminPayment>('/admin/payments', { status, method, reconciled, from: dayToIso(from), to: dayToIso(to, 1) });
  const [reconciling, setReconciling] = useState<AdminPayment | null>(null);
  const mayReconcile = can('payments.reconcile');

  return (
    <>
      <Toolbar>
        <FilterSelect label="Status" value={status} onChange={setStatus} options={Object.entries(PAYMENT_STATUS_LABEL).map(([value, label]) => ({ value, label }))} testId="payments-status" />
        <FilterSelect label="Method" value={method} onChange={setMethod} options={Object.entries(METHOD_LABEL).map(([value, label]) => ({ value, label }))} testId="payments-method" />
        <FilterSelect label="Reconciled" value={reconciled} onChange={setReconciled} options={[{ value: 'true', label: 'Reconciled' }, { value: 'false', label: 'Not reconciled' }]} testId="payments-reconciled" />
        <FilterInput label="From" value={from} onChange={setFrom} max={to || undefined} testId="payments-from" />
        <FilterInput label="To" value={to} onChange={setTo} min={from || undefined} testId="payments-to" />
      </Toolbar>
      <PagedTable<AdminPayment>
        query={query}
        caption="Payments"
        testId="payments-table"
        rowKey={(p) => p.id}
        empty="No payments match these filters."
        minWidth={860}
        columns={[
          { header: 'When', cell: (p) => formatDateTime(p.createdAt), className: 'whitespace-nowrap' },
          {
            header: 'Booking',
            cell: (p) =>
              can('bookings.view') ? (
                <Link href={`/admin/bookings/${p.bookingId}`} className="font-semibold text-primary hover:underline">
                  {p.booking.reference}
                </Link>
              ) : (
                p.booking.reference
              ),
          },
          { header: 'Method', cell: (p) => METHOD_LABEL[p.method] ?? p.method },
          {
            header: 'Status',
            cell: (p) => (
              <>
                <Badge tone={p.status === 'SUCCEEDED' ? 'green' : p.status === 'INITIATED' ? 'amber' : 'red'}>{PAYMENT_STATUS_LABEL[p.status] ?? p.status}</Badge>
                {p.failureReason && <span className="mt-1 block text-xs text-secondary">{p.failureReason}</span>}
              </>
            ),
          },
          { header: 'Transaction', cell: (p) => <Mono>{p.txnId ?? '—'}</Mono> },
          { header: 'Amount', align: 'right', cell: (p) => formatMoney(p.amountPaisa) },
          { header: 'Reconciled', cell: (p) => (p.reconciledAt ? formatDateTime(p.reconciledAt) : 'No') },
          {
            header: 'Actions',
            align: 'right',
            cell: (p) =>
              mayReconcile && p.status === 'SUCCEEDED' && !p.reconciledAt ? (
                <RowAction onClick={() => setReconciling(p)} testId="payment-reconcile">
                  Reconcile
                </RowAction>
              ) : null,
          },
        ]}
      />
      {reconciling && (
        <ConfirmDialog
          title="Mark this payment as reconciled?"
          confirmLabel="Reconcile"
          testId="payment-reconcile"
          onClose={() => setReconciling(null)}
          onConfirm={async () => {
            await api(`/admin/payments/${reconciling.id}/reconcile`, { method: 'POST' });
            toast('Payment reconciled.', 'success');
            query.reload();
          }}
        >
          {formatMoney(reconciling.amountPaisa)} by {METHOD_LABEL[reconciling.method]} on booking {reconciling.booking.reference} has been matched against the bank statement or cash book.
          {reconciling.recordedById === me.id && ' You recorded this payment, so someone else must reconcile it.'}
        </ConfirmDialog>
      )}
    </>
  );
}

export default function PaymentsPage() {
  return (
    <>
      <PageHeader title="Payments" />
      <Require permission="payments.view">
        <Payments />
      </Require>
    </>
  );
}
