'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from 'react';
import { Button, LinkButton } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Icon } from '@/components/ui/icons';
import { Alert, EmptyState, Pagination, Skeleton } from '@/components/ui/misc';
import { api, errorCode, errorMessage } from '@/lib/api';
import { SupportPhone } from '@/components/layout/support-contact';
import { useSettings } from '@/components/settings-provider';
import { useQuery } from '@/lib/hooks';
import { useLocation } from '@/lib/locations';
import { SERVICES, SERVICE_LABEL, parseSearch, partialSearch, searchHref, tripErrorMessage, tripFields, type SearchState } from '@/lib/search';
import { holdLabel } from '@/lib/settings';
import { formatDateTime } from '@/lib/time';
import type { SearchResult, SearchSummary, VehicleType } from '@/lib/types';
import { useHold } from '@/lib/use-hold';
import { Filters } from './filters';
import { SearchCard, type SearchPreset } from './search-card';
import { VehicleCard } from './vehicle-card';

const PAGE_SIZE = 12;

const tripLineOf = (s: SearchSummary): string => {
  if (s.tourPackage) return `${SERVICE_LABEL[s.service]}: ${s.tourPackage.title}`;
  if (s.hourlyPlan) return `${SERVICE_LABEL[s.service]}: ${s.pickup.name}, ${s.hourlyPlan.name}`;
  if (s.destination) return `${SERVICE_LABEL[s.service]}: ${s.pickup.name} → ${s.destination.name}`;
  return `${SERVICE_LABEL[s.service]}: ${s.pickup.name}`;
};
const whenLineOf = (s: SearchSummary): string => `${formatDateTime(s.pickupAt)}${s.returnAt ? ` – ${formatDateTime(s.returnAt)}` : ''}`;

/** Whether a link's query string and a query string say the same thing, whatever the order. */
function sameQuery(href: string, qs: string): boolean {
  const sorted = (q: string) => [...new URLSearchParams(q).entries()].map(([k, v]) => `${k}=${v}`).sort().join('&');
  const i = href.indexOf('?');
  return sorted(i < 0 ? '' : href.slice(i + 1)) === sorted(qs);
}

export function SearchResults() {
  const router = useRouter();
  const params = useSearchParams();
  const qs = params.toString();
  const { state, problem } = useMemo(() => parseSearch(new URLSearchParams(qs)), [qs]);
  const partial = useMemo(() => partialSearch(new URLSearchParams(qs)), [qs]);
  const settings = useSettings();
  const [changing, setChanging] = useState(false);
  const [drawer, setDrawer] = useState(false);

  const query = useQuery(state ? `search:${searchHref(state)}` : null, (signal) =>
    api<SearchResult>('/search/vehicles', {
      signal,
      query: { ...tripFields(state!), vehicleTypeId: state!.vehicleTypeId, engine: state!.engine.join(','), sort: state!.sort, page: state!.page, pageSize: PAGE_SIZE },
    }),
  );
  const types = useQuery('vehicle-types', () => api<VehicleType[]>('/vehicle-types'));
  const reload = query.reload;
  const hold = useHold(
    useCallback(
      (code: string | null) => {
        // Someone else got there first: show what is still free.
        if (code === 'UNAVAILABLE') reload();
      },
      [reload],
    ),
  );

  // Filter controls respond at once; the URL (and with it the results) follows.
  const [, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic({ engine: state?.engine ?? [], sort: state?.sort ?? 'price_asc' });
  // The URL only catches up once a navigation finishes. Changes made in quick succession are
  // therefore built on the last state that was asked for, not on the (possibly stale) URL,
  // so a second change cannot silently drop the first.
  const requested = useRef<SearchState | null>(null);
  useEffect(() => {
    const want = requested.current;
    if (want && sameQuery(searchHref(want), qs)) requested.current = null;
  }, [qs]);
  const update = (patch: Partial<SearchState>) => {
    if (!state) return;
    const next = { ...(requested.current ?? state), page: 1, ...patch };
    requested.current = next;
    startTransition(() => {
      setShown((current) => ({ engine: patch.engine ?? current.engine, sort: patch.sort ?? current.sort }));
      router.replace(searchHref(next), { scroll: false });
    });
  };

  const data = query.data;
  const summary = data?.summary;
  // The URL carries ids only. The results name the places; until they arrive (or when the search
  // is refused, or the link has no date yet) the names are looked up so nothing is shown blank.
  const isTrip = partial.service !== undefined && SERVICES[partial.service].group === 'trips';
  const fromPlace = useLocation(summary ? null : partial.from);
  const toPlace = useLocation(summary || !isTrip ? null : partial.to);

  if (!state) {
    // An incomplete link (for example "book again", which has the trip but no date): keep what it does say.
    const waiting = isTrip && (fromPlace.loading || toPlace.loading);
    const prefill: SearchPreset = {
      service: partial.service,
      vehicleTypeId: partial.vehicleTypeId,
      ...(isTrip ? { from: fromPlace.location, to: toPlace.location } : { cityId: partial.from, packageId: partial.packageId, planId: partial.planId }),
    };
    return (
      <div className="mx-auto max-w-4xl px-4 py-10">
        <Alert tone="info" title="Let’s start a search" className="mb-6" testId="search-incomplete">
          {problem}
        </Alert>
        {waiting ? <Skeleton className="h-72" /> : <SearchCard key={`${qs}:${fromPlace.location?.id ?? ''}:${toPlace.location?.id ?? ''}`} preset={prefill} floatingButton={false} />}
      </div>
    );
  }

  const pickupName = summary?.pickup.name ?? fromPlace.location?.name ?? null;
  const destinationName = summary?.destination?.name ?? toPlace.location?.name ?? null;
  // What the summary bar says before (or without) results: the service and the places from the link.
  const pendingLine = pickupName
    ? `${SERVICE_LABEL[SERVICES[state.service].api]}: ${pickupName}${state.to && destinationName ? ` → ${destinationName}` : ''}`
    : SERVICES[state.service].label;
  const typeName = state.vehicleTypeId ? (types.data?.find((t) => t.id === state.vehicleTypeId)?.name ?? 'Selected type') : 'Any vehicle type';
  const preset: SearchPreset = {
    service: state.service,
    pickupAt: state.pickupAt,
    returnAt: state.returnAt ?? null,
    vehicleTypeId: state.vehicleTypeId,
    ...(SERVICES[state.service].group === 'trips'
      ? { from: pickupName ? { id: state.from, name: pickupName } : null, to: state.to && destinationName ? { id: state.to, name: destinationName } : null }
      : { cityId: state.from, packageId: state.packageId, planId: state.planId }),
  };

  const code = errorCode(query.error);
  const failed = query.error !== undefined && query.error !== null;
  const filters = (prefix: string) => <Filters idPrefix={prefix} engine={shown.engine} sort={shown.sort} onEngine={(engine) => update({ engine })} onSort={(sort) => update({ sort })} />;

  return (
    <div>
      {/* Summary bar */}
      <section className="bg-tint" aria-label="Your search" data-testid="search-summary">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-4 md:px-8 xl:px-gutter">
          <div className="min-w-0 text-sm">
            <p className="font-bold text-primary-dark" data-testid="search-trip-line">
              {summary ? tripLineOf(summary) : pendingLine}
            </p>
            <p className="text-ink">
              {formatDateTime(state.pickupAt)}
              {state.returnAt && <> – {formatDateTime(state.returnAt)}</>}
              <span className="mx-2 text-secondary" aria-hidden="true">
                ·
              </span>
              {typeName}
              {summary?.distanceKm ? (
                <>
                  <span className="mx-2 text-secondary" aria-hidden="true">
                    ·
                  </span>
                  about {summary.distanceKm} km
                </>
              ) : null}
            </p>
          </div>
          <Button variant="outline" onClick={() => setChanging(true)} data-testid="search-change">
            Change
          </Button>
        </div>
      </section>

      <div className="mx-auto grid max-w-[1440px] grid-cols-[minmax(0,1fr)] gap-6 px-4 py-6 md:px-8 lg:grid-cols-[260px_minmax(0,1fr)] xl:px-gutter">
        <aside className="hidden self-start rounded-card bg-surface p-6 shadow-card lg:sticky lg:top-20 lg:block" aria-label="Filters">
          {filters('desktop')}
        </aside>

        <section aria-label="Results" aria-busy={query.loading}>
          <div className="mb-4 flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-secondary" aria-live="polite" data-testid="result-count">
              {query.loading && !data ? 'Searching…' : data ? `${data.total} vehicle${data.total === 1 ? '' : 's'} available` : ''}
            </p>
            <Button variant="outline" size="sm" className="lg:hidden" onClick={() => setDrawer(true)} data-testid="filter-open">
              <Icon name="filter" size={16} />
              Filter & sort{state.engine.length ? ` (${state.engine.length})` : ''}
            </Button>
          </div>

          {hold.error && (
            <Alert className="mb-4" testId="hold-error">
              {hold.error}
            </Alert>
          )}

          {failed ? (
            code === 'ROUTE_NOT_SERVED' ? (
              <EmptyState
                icon="route"
                title="We do not serve this route yet"
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button onClick={() => setChanging(true)}>Change search</Button>
                    <SupportPhone className="inline-flex min-h-11 items-center gap-2 rounded-btn border border-primary px-4 text-sm font-semibold text-primary" testId="route-not-served-call">
                      <Icon name="phone" size={16} /> Call{' '}
                    </SupportPhone>
                  </div>
                }
              >
                Try a nearby city as the pickup or destination, or call us and we will arrange the trip for you.
              </EmptyState>
            ) : (
              <div data-testid="search-error">
                <Alert title="This search could not be run">{tripErrorMessage(code, errorMessage(query.error))}</Alert>
                <div className="mt-4 flex gap-2">
                  <Button onClick={() => setChanging(true)}>Change search</Button>
                  <Button variant="outline" onClick={query.reload}>
                    Try again
                  </Button>
                </div>
              </div>
            )
          ) : !data ? (
            <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3" aria-hidden="true">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-80" />
              ))}
            </div>
          ) : data.items.length === 0 ? (
            <EmptyState
              icon="car"
              title="No vehicles are free for this search"
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  {(state.engine.length > 0 || state.vehicleTypeId) && (
                    <Button variant="outline" onClick={() => update({ engine: [], vehicleTypeId: undefined })} data-testid="clear-filters">
                      Clear filters
                    </Button>
                  )}
                  <Button onClick={() => setChanging(true)}>Change search</Button>
                </div>
              }
            >
              {state.engine.length > 0 || state.vehicleTypeId ? 'Nothing matches the vehicle type or engine you chose. Clear the filters to see everything available.' : 'Everything is booked for that time. Try a different time or date.'}
            </EmptyState>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
                {data.items.map(({ vehicle, price }) => (
                  <VehicleCard
                    key={vehicle.id}
                    vehicle={vehicle}
                    price={price}
                    terms={data.terms}
                    tripLine={tripLineOf(data.summary)}
                    whenLine={whenLineOf(data.summary)}
                    selecting={hold.busyId === vehicle.id}
                    disabled={hold.busyId !== null && hold.busyId !== vehicle.id}
                    onSelect={() => hold.start({ ...tripFields(state), vehicleId: vehicle.id })}
                  />
                ))}
              </div>
              <Pagination
                page={data.page}
                pageSize={data.pageSize}
                total={data.total}
                onPage={(page) => {
                  router.push(searchHref({ ...state, page }));
                }}
              />
            </>
          )}
        </section>
      </div>

      <Dialog open={changing} onClose={() => setChanging(false)} title="Change your search" size="lg" testId="search-change-dialog">
        {/* The time pickers open below their fields, so leave room for them inside the dialog. */}
        <div className="min-h-[30rem]">
          <SearchCard key={`${qs}:${pickupName ?? ''}:${destinationName ?? ''}`} preset={preset} onSubmitted={() => setChanging(false)} floatingButton={false} />
        </div>
      </Dialog>

      <Dialog open={drawer} onClose={() => setDrawer(false)} title="Filter & sort" variant="drawer" testId="filter-drawer" footer={<Button className="w-full" onClick={() => setDrawer(false)} data-testid="filter-apply">Show results</Button>}>
        {filters('mobile')}
      </Dialog>

      {!data && !failed ? null : (
        <p className="mx-auto max-w-[1440px] px-4 pb-2 text-xs text-secondary md:px-8 xl:px-gutter">
          Prices are for the whole vehicle. Selecting a vehicle reserves it for {holdLabel(settings)} while you check out.{' '}
          <LinkButton href="/terms" variant="ghost" size="sm" className="!min-h-0 !p-0 underline">
            Booking terms
          </LinkButton>
        </p>
      )}
    </div>
  );
}
