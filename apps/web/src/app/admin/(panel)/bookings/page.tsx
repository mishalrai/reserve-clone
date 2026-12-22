'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { PagedTable, PageHeader, SearchBox, Toolbar, usePaged, FILTER_WIDE, FILTER, withAll } from '@/components/admin/kit';
import { Require } from '@/components/admin/session';
import type { AdminBooking } from '@/components/admin/types';
import { dayToIso } from '@/components/admin/util';
import { DateRangePicker, Select } from '@/components/ui/controls';
import { Badge } from '@/components/ui/misc';
import { STATUS_LABEL, routeLine, statusTone } from '@/lib/booking';
import { formatMoney } from '@/lib/money';
import { SERVICE_LABEL } from '@/lib/search';
import { formatDateTime } from '@/lib/time';
import type { BookingStatus } from '@/lib/types';

const STATUSES = Object.keys(STATUS_LABEL) as BookingStatus[];

function Bookings() {
  const params = useSearchParams();
  const initial = params.get('status') ?? '';
  const [status, setStatus] = useState(STATUSES.includes(initial as BookingStatus) ? initial : '');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const query = usePaged<AdminBooking>('/admin/bookings', { status, search, from: dayToIso(from), to: dayToIso(to, 1) });

  return (
    <>
      <Toolbar>
        <SearchBox label="Search" placeholder="Reference, name, phone or email" onSearch={setSearch} maxLength={80} testId="bookings-search" />
        <Select label="Status" value={status} onChange={setStatus} options={withAll(STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] })), 'All except unfinished holds')} wrapClassName={FILTER} data-testid="bookings-status" />
        <DateRangePicker label="Pickup dates" value={{ from: from, to: to }} onChange={(r) => { setFrom(r.from); setTo(r.to); }} fromTestId="bookings-from" toTestId="bookings-to" wrapClassName={FILTER_WIDE} />
      </Toolbar>
      <PagedTable<AdminBooking>
        query={query}
        caption="Bookings"
        testId="bookings-table"
        rowKey={(b) => b.id}
        empty="No bookings match these filters."
        minWidth={860}
        columns={[
          {
            header: 'Reference',
            cell: (b) => (
              <Link href={`/admin/bookings/${b.id}`} className="font-bold text-primary hover:underline" data-testid="booking-link">
                {b.reference}
              </Link>
            ),
          },
          { header: 'Status', cell: (b) => <Badge tone={statusTone(b.status)}>{STATUS_LABEL[b.status]}</Badge> },
          {
            header: 'Trip',
            cell: (b) => (
              <>
                <span className="block font-semibold">{routeLine(b)}</span>
                <span className="text-xs text-secondary">{SERVICE_LABEL[b.serviceType]}</span>
              </>
            ),
          },
          { header: 'Pickup', cell: (b) => formatDateTime(b.pickupAt), className: 'whitespace-nowrap' },
          {
            header: 'Customer',
            cell: (b) => (
              <>
                <span className="block">{b.contact.name ?? '—'}</span>
                <span className="text-xs text-secondary">{b.contact.phone ?? ''}</span>
              </>
            ),
          },
          {
            header: 'Vehicle',
            cell: (b) => (
              <>
                <span className="block">{b.vehicle.name}</span>
                <span className="text-xs text-secondary">{b.plateNumber}</span>
              </>
            ),
          },
          { header: 'Total', align: 'right', cell: (b) => formatMoney(b.price.totalPaisa) },
          { header: 'Paid', align: 'right', cell: (b) => formatMoney(b.payment.paidPaisa) },
        ]}
      />
    </>
  );
}

export default function BookingsPage() {
  return (
    <>
      <PageHeader title="Bookings" description="Times are Kathmandu time." />
      <Require permission="bookings.view">
        <Bookings />
      </Require>
    </>
  );
}
