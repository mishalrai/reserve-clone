'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Actions, FormDialog, PagedTable, PageHeader, RowAction, Toolbar, useFields, usePaged, FILTER, withAll } from '@/components/admin/kit';
import { Require, useAdmin } from '@/components/admin/session';
import type { AdminRefund, RefundStatus } from '@/components/admin/types';
import { length, optional, pattern, titleCase } from '@/components/admin/util';
import { Select, TextArea, TextField } from '@/components/ui/controls';
import { Badge } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { METHOD_LABEL } from '@/lib/booking';
import { formatMoney } from '@/lib/money';
import { formatDateTime } from '@/lib/time';

const STATUSES: RefundStatus[] = ['REQUESTED', 'APPROVED', 'REJECTED', 'SETTLED'];
const LABEL: Record<RefundStatus, string> = { REQUESTED: 'To decide', APPROVED: 'Approved, to settle', REJECTED: 'Declined', SETTLED: 'Settled' };

function DecideDialog({ refund, approve, onDone, onClose }: { refund: AdminRefund; approve: boolean; onDone: () => void; onClose: () => void }) {
  const f = useFields({ note: '' });
  const submit = async () => {
    if (!f.validate({ note: approve ? optional(length(3, 300, 'The note')) : length(3, 300, 'The reason') })) return false;
    await api(`/admin/refunds/${refund.id}/decision`, { method: 'POST', body: { approve, ...(f.v.note.trim() ? { note: f.v.note.trim() } : {}) } });
    onDone();
  };
  return (
    <FormDialog title={approve ? 'Approve this refund?' : 'Decline this refund?'} submitLabel={approve ? 'Approve refund' : 'Decline refund'} danger={!approve} onSubmit={submit} onClose={onClose} testId={approve ? 'refund-approve' : 'refund-decline'}>
      <p className="text-sm">
        {formatMoney(refund.amountPaisa)} on booking {refund.booking.reference}. {approve ? 'Approving does not send money; it is settled as a separate step.' : 'The person who asked for it is told the reason.'}
      </p>
      <TextArea label={approve ? 'Note (optional)' : 'Reason (required)'} {...f.text('note')} maxLength={300} data-testid="refund-note" />
    </FormDialog>
  );
}

function SettleDialog({ refund, onDone, onClose }: { refund: AdminRefund; onDone: () => void; onClose: () => void }) {
  const f = useFields({ reference: '' });
  const submit = async () => {
    if (!f.validate({ reference: pattern(/^[A-Za-z0-9 /_.-]{3,60}$/, 'The reference must be 3 to 60 letters, digits, spaces or / _ . -') })) return false;
    await api(`/admin/refunds/${refund.id}/settle`, { method: 'POST', body: { reference: f.v.reference.trim() } });
    onDone();
  };
  return (
    <FormDialog title="Record that this refund was sent" submitLabel="Mark as settled" onSubmit={submit} onClose={onClose} testId="refund-settle">
      <p className="text-sm">
        {formatMoney(refund.amountPaisa)} on booking {refund.booking.reference}. Record this only once the money has actually been sent; the customer is told.
      </p>
      <TextField label="Transfer reference" {...f.text('reference')} required maxLength={60} hint="The bank transfer reference, or a cash receipt number" data-testid="refund-reference" />
    </FormDialog>
  );
}

function Refunds() {
  const { can } = useAdmin();
  const toast = useToast();
  const params = useSearchParams();
  const initial = params.get('status') ?? '';
  const [status, setStatus] = useState(STATUSES.includes(initial as RefundStatus) ? initial : '');
  const query = usePaged<AdminRefund>('/admin/refunds', { status });
  const [acting, setActing] = useState<{ refund: AdminRefund; kind: 'approve' | 'decline' | 'settle' } | null>(null);
  const decide = can('refunds.decide');
  const done = (message: string) => () => {
    toast(message, 'success');
    query.reload();
  };

  return (
    <>
      <Toolbar>
        <Select label="Status" value={status} onChange={setStatus} options={withAll(STATUSES.map((s) => ({ value: s, label: LABEL[s] })))} wrapClassName={FILTER} data-testid="refunds-status" />
      </Toolbar>
      <PagedTable<AdminRefund>
        query={query}
        caption="Refunds"
        testId="refunds-table"
        rowKey={(r) => r.id}
        empty="No refunds match."
        minWidth={860}
        columns={[
          { header: 'Requested', cell: (r) => formatDateTime(r.createdAt), className: 'whitespace-nowrap' },
          {
            header: 'Booking',
            cell: (r) =>
              can('bookings.view') ? (
                <Link href={`/admin/bookings/${r.bookingId}`} className="font-semibold text-primary hover:underline">
                  {r.booking.reference}
                </Link>
              ) : (
                r.booking.reference
              ),
          },
          { header: 'Amount', align: 'right', cell: (r) => formatMoney(r.amountPaisa) },
          { header: 'Paid by', cell: (r) => (r.payment ? (METHOD_LABEL[r.payment.method] ?? r.payment.method) : '—') },
          {
            header: 'Reason',
            cell: (r) => (
              <>
                {r.reason}
                {r.surplus && <span className="mt-1 block text-xs text-warn">Payment that was not owed: it must be refunded.</span>}
                {r.decisionNote && <span className="mt-1 block text-xs text-secondary">Decision note: {r.decisionNote}</span>}
                {r.settledRef && <span className="mt-1 block text-xs text-secondary">Settled {r.settledAt ? formatDateTime(r.settledAt) : ''}, ref {r.settledRef}</span>}
              </>
            ),
          },
          { header: 'Status', cell: (r) => <Badge tone={r.status === 'SETTLED' ? 'green' : r.status === 'REJECTED' ? 'red' : 'amber'}>{titleCase(r.status)}</Badge> },
          {
            header: 'Actions',
            align: 'right',
            cell: (r) =>
              decide ? (
                <Actions>
                  {r.status === 'REQUESTED' && (
                    <>
                      <RowAction onClick={() => setActing({ refund: r, kind: 'approve' })} testId="refund-approve">
                        Approve
                      </RowAction>
                      {!r.surplus && (
                        <RowAction danger onClick={() => setActing({ refund: r, kind: 'decline' })} testId="refund-decline">
                          Decline
                        </RowAction>
                      )}
                    </>
                  )}
                  {r.status === 'APPROVED' && (
                    <RowAction onClick={() => setActing({ refund: r, kind: 'settle' })} testId="refund-settle">
                      Settle
                    </RowAction>
                  )}
                </Actions>
              ) : null,
          },
        ]}
      />
      {acting?.kind === 'approve' && <DecideDialog refund={acting.refund} approve onDone={done('Refund approved.')} onClose={() => setActing(null)} />}
      {acting?.kind === 'decline' && <DecideDialog refund={acting.refund} approve={false} onDone={done('Refund declined.')} onClose={() => setActing(null)} />}
      {acting?.kind === 'settle' && <SettleDialog refund={acting.refund} onDone={done('Refund settled.')} onClose={() => setActing(null)} />}
    </>
  );
}

export default function RefundsPage() {
  return (
    <>
      <PageHeader title="Refunds" description="A refund is decided by one person and can only be settled by someone who did not request it." />
      <Require permission="refunds.view">
        <Refunds />
      </Require>
    </>
  );
}
