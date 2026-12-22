'use client';

import Link from 'next/link';
import { useState } from 'react';
import { VehiclePhoto } from '@/components/search/vehicle-art';
import { Button, LinkButton } from '@/components/ui/button';
import { Switch } from '@/components/ui/controls';
import { Icon } from '@/components/ui/icons';
import { Alert, Badge, EmptyState, Pagination, Skeleton } from '@/components/ui/misc';
import { api, errorMessage } from '@/lib/api';
import { STATUS_LABEL, routeLine, serviceLine, statusTone } from '@/lib/booking';
import { useQuery } from '@/lib/hooks';
import { formatMoney } from '@/lib/money';
import { formatDateTime } from '@/lib/time';
import type { Booking, Paged } from '@/lib/types';

const PAGE_SIZE = 10;

export function BookingsList() {
  const [includeCancelled, setIncludeCancelled] = useState(false);
  const [page, setPage] = useState(1);
  const query = useQuery(`bookings:${includeCancelled}:${page}`, (signal) => api<Paged<Booking>>('/bookings', { signal, query: { includeCancelled, page, pageSize: PAGE_SIZE } }));
  const data = query.data;

  return (
    <section aria-labelledby="bookings-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 id="bookings-title" className="text-2xl font-extrabold">
          My bookings
        </h1>
        <Switch
          label="Show cancelled trips"
          checked={includeCancelled}
          onChange={(v) => {
            setIncludeCancelled(v);
            setPage(1);
          }}
          testId="bookings-show-cancelled"
        />
      </div>

      <div className="mt-4" aria-busy={query.loading}>
        {query.error ? (
          <div data-testid="bookings-error">
            <Alert title="Your bookings could not be loaded">{errorMessage(query.error)}</Alert>
            <Button className="mt-4" variant="outline" onClick={query.reload}>
              Try again
            </Button>
          </div>
        ) : !data ? (
          <div className="flex flex-col gap-3" aria-hidden="true">
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </div>
        ) : data.items.length === 0 ? (
          <EmptyState icon="car" title="No bookings found" action={<LinkButton href="/">Find a vehicle</LinkButton>}>
            {includeCancelled ? 'You have not booked anything yet.' : 'You have no current or past trips. Cancelled trips are hidden; use the switch above to see them.'}
          </EmptyState>
        ) : (
          <>
            <ul className="flex flex-col gap-3" data-testid="bookings-list">
              {data.items.map((b) => (
                <li key={b.id}>
                  <Link href={`/account/bookings/${b.id}`} className="flex flex-col gap-4 rounded-card bg-surface p-4 shadow-card transition-shadow hover:shadow-pop sm:flex-row sm:items-center" data-testid="booking-row" data-booking-id={b.id}>
                    <VehiclePhoto src={b.vehicle.images[0]} alt="" className="aspect-[4/3] w-full shrink-0 rounded-btn sm:w-32" />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <Badge tone={statusTone(b.status)}>{STATUS_LABEL[b.status]}</Badge>
                        <span className="text-xs font-semibold text-secondary">
                          {serviceLine(b)} · {b.reference}
                        </span>
                      </span>
                      <span className="mt-1 block truncate text-base font-bold">{routeLine(b)}</span>
                      <span className="block text-sm text-secondary">
                        {formatDateTime(b.pickupAt)} · {b.vehicle.name}
                      </span>
                    </span>
                    <span className="flex items-center justify-between gap-3 sm:flex-col sm:items-end">
                      <span className="text-lg font-extrabold">{formatMoney(b.price.totalPaisa)}</span>
                      <span className="inline-flex items-center gap-1 text-sm font-semibold text-primary">
                        Details <Icon name="chevronRight" size={16} />
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </>
        )}
      </div>
    </section>
  );
}
