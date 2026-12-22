'use client';

import { useCallback } from 'react';
import { DealCard } from '@/components/search/deal-card';
import { Button, LinkButton } from '@/components/ui/button';
import { Alert, Skeleton } from '@/components/ui/misc';
import { api } from '@/lib/api';
import { useQuery } from '@/lib/hooks';
import type { HotDealsResult } from '@/lib/types';
import { useHold } from '@/lib/use-hold';
import { Carousel } from './carousel';

export function HomeHotDeals() {
  const query = useQuery('home-deals', (signal) => api<HotDealsResult>('/hot-deals', { signal, query: { pageSize: 8 } }));
  const reload = query.reload;
  const hold = useHold(
    useCallback(
      (code: string | null) => {
        if (code === 'UNAVAILABLE') reload();
      },
      [reload],
    ),
  );
  const data = query.data;

  return (
    <section aria-labelledby="home-deals-title" data-testid="home-hot-deals">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="home-deals-title" className="text-2xl font-extrabold">
            Hot deals <span className="text-hot">· limited offers</span>
          </h2>
          <p className="text-sm text-secondary">Fixed-price rides on vehicles already heading your way.</p>
        </div>
        <LinkButton href="/hot-deals" variant="outline" data-testid="home-explore-deals">
          Explore deals
        </LinkButton>
      </div>
      {hold.error && (
        <Alert className="mb-4" testId="hold-error">
          {hold.error}
        </Alert>
      )}
      {query.error ? (
        <div className="rounded-card bg-surface p-6 text-sm text-secondary shadow-card" data-testid="home-deals-error">
          Deals could not be loaded right now.{' '}
          <Button variant="ghost" size="sm" onClick={query.reload}>
            Try again
          </Button>
        </div>
      ) : !data ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-hidden="true">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className={`h-96 ${i > 0 ? 'hidden sm:block' : ''} ${i > 1 ? 'sm:hidden xl:block' : ''}`} />
          ))}
        </div>
      ) : data.items.length === 0 ? (
        <p className="rounded-card bg-surface p-6 text-sm text-secondary shadow-card" data-testid="home-deals-empty">
          There are no hot deals at the moment. New ones appear as vehicles become free, so check back soon.
        </p>
      ) : (
        <Carousel label="Hot deals">
          {data.items.map((deal) => (
            <DealCard key={deal.id} deal={deal} selecting={hold.busyId === deal.id} disabled={hold.busyId !== null && hold.busyId !== deal.id} onSelect={(request) => hold.start(request, deal.id)} />
          ))}
        </Carousel>
      )}
    </section>
  );
}
