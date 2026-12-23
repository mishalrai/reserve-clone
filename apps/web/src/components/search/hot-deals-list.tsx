'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useMemo, useOptimistic, useState, useTransition, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { DatePicker, RoutePicker, type PickedLocation } from '@/components/ui/controls';
import { Icon } from '@/components/ui/icons';
import { Alert, EmptyState, Pagination, Skeleton } from '@/components/ui/misc';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useHydrated, useMinute, useQuery } from '@/lib/hooks';
import { useLocation } from '@/lib/locations';
import { ktmDayKey } from '@/lib/time';
import type { EngineType, HotDealsResult, SortKey } from '@/lib/types';
import { useHold } from '@/lib/use-hold';
import { DealCard } from './deal-card';
import { Filters } from './filters';

const PAGE_SIZE = 12;
const idLike = (v: string | null) => (v && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : '');
const isEngine = (v: string): v is EngineType => v === 'PETROL' || v === 'DIESEL' || v === 'ELECTRIC';
const SORT_KEYS = ['price_asc', 'price_desc', 'year_desc', 'year_asc'];

const HEADER_PX = 64;
const subscribeScroll = (cb: () => void) => {
  window.addEventListener('scroll', cb, { passive: true });
  window.addEventListener('resize', cb);
  return () => {
    window.removeEventListener('scroll', cb);
    window.removeEventListener('resize', cb);
  };
};
/**
 * The height of the filter row where it can be held under the header (0 where it cannot, on
 * phones): positive while it is being held there, negative while it is in its own place.
 */
const stuckHeight = (): number => {
  const el = document.getElementById('deal-filters');
  if (!el || getComputedStyle(el).position !== 'sticky') return 0;
  const box = el.getBoundingClientRect();
  const height = Math.round(box.height);
  return box.top <= HEADER_PX + 0.5 ? height : -height;
};
const notStuck = () => 0;

/** Hot deals with their filters kept in the URL, so a filtered list can be shared. */
export function HotDealsList() {
  const router = useRouter();
  const params = useSearchParams();
  const hydrated = useHydrated();
  const minute = useMinute();
  const [drawer, setDrawer] = useState(false);
  const held = useSyncExternalStore(subscribeScroll, stuckHeight, notStuck);
  const stuck = held > 0;
  const [showAllRoutes, setShowAllRoutes] = useState(false);

  const f = useMemo(() => {
    const date = params.get('date') ?? '';
    const sort = params.get('sort') ?? '';
    const page = Number(params.get('page') ?? '1');
    return {
      from: idLike(params.get('from')),
      to: idLike(params.get('to')),
      date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '',
      engine: (params.get('engine') ?? '').split(',').filter(isEngine),
      sort: (SORT_KEYS.includes(sort) ? sort : '') as SortKey | '',
      page: Number.isInteger(page) && page >= 1 ? page : 1,
    };
  }, [params]);

  const [, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic({ engine: f.engine, sort: f.sort });
  const setFilters = (patch: Partial<typeof f>) => {
    const next = { ...f, page: 1, ...patch };
    const q = new URLSearchParams();
    if (next.from) q.set('from', next.from);
    if (next.to) q.set('to', next.to);
    if (next.date) q.set('date', next.date);
    if (next.engine.length) q.set('engine', next.engine.join(','));
    if (next.sort) q.set('sort', next.sort);
    if (next.page > 1) q.set('page', String(next.page));
    const s = q.toString();
    startTransition(() => {
      setShown({ engine: next.engine, sort: next.sort });
      router.replace(s ? `/hot-deals?${s}` : '/hot-deals', { scroll: false });
    });
  };

  const key = JSON.stringify(f);
  const query = useQuery(`deals:${key}`, (signal) =>
    api<HotDealsResult>('/hot-deals', {
      signal,
      query: {
        fromLocationId: f.from,
        toLocationId: f.to,
        // The API filters by the Kathmandu calendar day containing this instant.
        date: f.date ? `${f.date}T00:00:00+05:45` : undefined,
        engine: f.engine.join(','),
        sort: f.sort,
        page: f.page,
        pageSize: PAGE_SIZE,
      },
    }),
  );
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
  // The URL carries only ids. A place the customer picked here, or one named in the response, is
  // already known; anything else (a shared link) is looked up by id.
  const [picked, setPicked] = useState<Record<string, string>>({});
  const localName = (id: string): string | null => {
    if (!id) return null;
    if (picked[id]) return picked[id];
    for (const r of data?.routes ?? []) {
      if (r.from?.id === id) return r.from.name;
      if (r.to?.id === id) return r.to.name;
    }
    return null;
  };
  const fromLookup = useLocation(f.from && !localName(f.from) ? f.from : null);
  const toLookup = useLocation(f.to && !localName(f.to) ? f.to : null);
  const withName = (id: string, lookup: typeof fromLookup): PickedLocation | null => {
    if (!id) return null;
    const name = localName(id) ?? lookup.location?.name ?? (lookup.missing ? 'Place no longer available' : 'Loading place…');
    return { id, name };
  };
  const remember = (v: PickedLocation | null) => {
    if (v) setPicked((p) => ({ ...p, [v.id]: v.name }));
  };

  const routes = (data?.routes ?? []).filter((r) => r.from && r.to);
  const visibleRoutes = showAllRoutes ? routes : routes.slice(0, 4);
  const hasFilters = Boolean(f.from || f.to || f.date || f.engine.length);
  const failed = query.error !== undefined && query.error !== null;
  const today = hydrated && minute ? ktmDayKey(new Date(minute)) : undefined;

  const sidebar = (prefix: string) => <Filters idPrefix={prefix} engine={shown.engine} sort={shown.sort} onEngine={(engine) => setFilters({ engine })} onSort={(sort) => setFilters({ sort })} />;

  return (
    <div className="mt-6">
      {/* The same boxes as the search form: origin and destination as one, with swap, then the date.
          Where it is a single row it stays under the header while the list scrolls. */}
      {/*
        Held under the header, the row sits on a white band that runs the full width of the page.
        The band is always there and only fades in, and the row itself never changes size or
        position, so nothing shifts at the moment it is caught.
      */}
      {held !== 0 && (
        <div
          aria-hidden="true"
          style={{ height: Math.abs(held) }}
          className={cn('pointer-events-none fixed inset-x-0 top-16 z-[19] border-b border-line/60 bg-surface shadow-card transition-opacity duration-200 ease-out', stuck ? 'opacity-100' : 'opacity-0')}
          data-testid="deal-filters-band"
          data-stuck={stuck}
        />
      )}
      <form
        id="deal-filters"
        // No card of its own: the boxes run from one edge of the page's content to the other, in both states.
        className="flex flex-col gap-2.5 py-4 md:sticky md:top-16 md:z-20 md:flex-row md:items-stretch"
        onSubmit={(e) => e.preventDefault()} aria-label="Filter deals" data-testid="deal-filters">
        <div className="min-w-0 md:flex-[2.2]">
          <RoutePicker
            from={withName(f.from, fromLookup)}
            to={withName(f.to, toLookup)}
            onFrom={(v) => {
              remember(v);
              setFilters({ from: v?.id ?? '' });
            }}
            onTo={(v) => {
              remember(v);
              setFilters({ to: v?.id ?? '' });
            }}
            onSwap={() => setFilters({ from: f.to, to: f.from })}
            fromPlaceholder="Any pickup"
            toPlaceholder="Any destination"
            fromTestId="deal-from"
            toTestId="deal-to"
          />
        </div>
        <div className="seg min-w-0 md:flex-1">
          <DatePicker label="Pickup date" value={f.date} min={today} onChange={(date) => setFilters({ date })} data-testid="deal-date" />
        </div>
        <Button variant="outline" className="md:h-auto md:self-stretch md:px-6" disabled={!hasFilters && !f.sort} onClick={() => router.replace('/hot-deals', { scroll: false })} data-testid="deal-clear">
          Clear
        </Button>
      </form>

      {routes.length > 0 && (
        <section className="mt-5" aria-label="Popular routes">
          <h2 className="text-xs font-bold uppercase tracking-[0.12em] text-secondary">Popular routes</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {visibleRoutes.map((r) => {
              const active = f.from === r.from!.id && f.to === r.to!.id;
              return (
                <button
                  key={`${r.from!.id}-${r.to!.id}`}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilters(active ? { from: '', to: '' } : { from: r.from!.id, to: r.to!.id })}
                  data-testid="deal-route-chip"
                  className={cn('rounded-pill px-4 py-2 text-sm font-semibold', active ? 'bg-primary text-white' : 'bg-tint text-primary-dark hover:brightness-95')}
                >
                  {r.from!.name} → {r.to!.name} ({r.count})
                </button>
              );
            })}
            {routes.length > 4 && (
              <button type="button" onClick={() => setShowAllRoutes((v) => !v)} aria-expanded={showAllRoutes} className="rounded-pill px-3 py-2 text-sm font-semibold text-primary underline-offset-2 hover:underline" data-testid="deal-routes-more">
                {showAllRoutes ? 'Show fewer' : `+ ${routes.length - 4} more route${routes.length - 4 === 1 ? '' : 's'}`}
              </button>
            )}
          </div>
        </section>
      )}

      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside className="hidden self-start rounded-card bg-surface p-6 shadow-card lg:sticky lg:top-[11.5rem] lg:block" aria-label="Engine and sort">
          {sidebar('desktop')}
        </aside>
        <section aria-label="Deals" aria-busy={query.loading}>
          <div className="mb-4 flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-secondary" aria-live="polite" data-testid="deal-count">
              {query.loading && !data ? 'Loading deals…' : data ? `${data.total} deal${data.total === 1 ? '' : 's'}` : ''}
            </p>
            <Button variant="outline" size="sm" className="lg:hidden" onClick={() => setDrawer(true)} data-testid="filter-open">
              <Icon name="filter" size={16} />
              Filter & sort{f.engine.length ? ` (${f.engine.length})` : ''}
            </Button>
          </div>
          {hold.error && (
            <Alert className="mb-4" testId="hold-error">
              {hold.error}
            </Alert>
          )}
          {failed ? (
            <div data-testid="deals-error">
              <Alert title="Deals could not be loaded">{errorMessage(query.error)}</Alert>
              <Button className="mt-4" variant="outline" onClick={query.reload}>
                Try again
              </Button>
            </div>
          ) : !data ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="h-96" />
              ))}
            </div>
          ) : data.items.length === 0 ? (
            <EmptyState
              icon="flame"
              title={hasFilters ? 'No deals match these filters' : 'No hot deals right now'}
              action={
                hasFilters ? (
                  <Button variant="outline" onClick={() => router.replace('/hot-deals', { scroll: false })}>
                    Clear filters
                  </Button>
                ) : undefined
              }
            >
              {hasFilters ? 'Try another route or date.' : 'New deals appear as vehicles become free. Check back soon, or search for a regular trip from the home page.'}
            </EmptyState>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {data.items.map((deal) => (
                  <DealCard key={deal.id} deal={deal} selecting={hold.busyId === deal.id} disabled={hold.busyId !== null && hold.busyId !== deal.id} onSelect={(request) => hold.start(request, deal.id)} />
                ))}
              </div>
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(page) => setFilters({ page })} />
            </>
          )}
        </section>
      </div>

      <Dialog open={drawer} onClose={() => setDrawer(false)} title="Filter & sort" variant="drawer" testId="filter-drawer" footer={<Button className="w-full" onClick={() => setDrawer(false)} data-testid="filter-apply">Show deals</Button>}>
        {sidebar('mobile')}
      </Dialog>
    </div>
  );
}
