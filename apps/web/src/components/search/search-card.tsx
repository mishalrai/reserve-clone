'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { DateRangePicker, DateTimePicker, RoutePicker, SegmentedControl, Select, type PickedLocation } from '@/components/ui/controls';
import { Icon, type IconName } from '@/components/ui/icons';
import { VehicleArt } from './vehicle-art';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { SupportPhone } from '@/components/layout/support-contact';
import { useSettings } from '@/components/settings-provider';
import { useMinute, useQuery } from '@/lib/hooks';
import { searchHref, type SearchState, type ServiceSlug } from '@/lib/search';
import { leadMessage } from '@/lib/settings';
import { DAY, HOUR, MONTHS_LONG, dayKeyToDate, formatTime, ktmDayKey, ktmParts } from '@/lib/time';
import type { HourlyPlan, LocationRef, Paged, TourPackage, VehicleType } from '@/lib/types';

export interface SearchPreset {
  service?: ServiceSlug;
  from?: PickedLocation | null;
  to?: PickedLocation | null;
  pickupAt?: string | null;
  returnAt?: string | null;
  /** City for packages and hourly hire. */
  cityId?: string;
  packageId?: string;
  planId?: string;
  vehicleTypeId?: string;
}

type Chip = ServiceSlug | 'multi-city';
const TRIP_CHIPS: { id: Chip; label: string; icon: IconName }[] = [
  { id: 'one-way', label: 'One Way', icon: 'oneWay' },
  { id: 'round-trip', label: 'Round Trip', icon: 'roundTrip' },
  { id: 'self-drive', label: 'Self Drive', icon: 'steering' },
  { id: 'multi-city', label: 'Multi City', icon: 'route' },
];
const TOUR_CHIPS: { id: Chip; label: string; icon: IconName }[] = [
  { id: 'package', label: 'Packages', icon: 'suitcase' },
  { id: 'hourly', label: 'By The Hour', icon: 'clock' },
];

type Errors = Partial<Record<'from' | 'to' | 'pickupAt' | 'returnAt' | 'dates' | 'pickupTime' | 'returnTime' | 'city' | 'package' | 'plan', string>>;

/** The time most trips start; offered as soon as a day is chosen so one pick is enough. */
const DEFAULT_TIME = '10:00';

const timeOf = (iso: string | null | undefined): string => {
  if (!iso) return '';
  const p = ktmParts(new Date(iso));
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
};

/** UTC ISO instant for a Kathmandu day (`YYYY-MM-DD`) and time (`HH:MM`); null until both are set. */
function toInstant(day: string, time: string): string | null {
  const start = day ? dayKeyToDate(day) : null;
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  if (!start || !m) return null;
  return new Date(start.getTime() + (Number(m[1]) * 60 + Number(m[2])) * 60_000).toISOString();
}

/** The form's contents in a few words: where, when and what. */
export interface SearchSummaryText {
  tab: 'trips' | 'tours';
  where: string;
  when: string;
  what: string;
}

const shortWhen = (iso: string): string => {
  const p = ktmParts(new Date(iso));
  return `${p.day} ${MONTHS_LONG[p.month - 1]!.slice(0, 3)}, ${formatTime(iso)}`;
};

/** Two snow-capped peaks under a sun: the picture on the Tours tab. Drawn inline. */
function ToursArt() {
  return (
    <svg viewBox="0 0 48 36" className="h-9 w-12">
      <circle cx="36" cy="9" r="5" fill="#FFD166" />
      <path d="M2 33 17 8l8 13 5-7 16 19Z" fill="#264BC8" />
      <path d="M17 8l5.200 8.500-3 1.800-2.400-2.300-2.600 2.300-2.300-2Z" fill="#fff" />
      <path d="M30 14l4.600 5.500-2.600.9-2-1.600-2.100 1.200-.9-1.700Z" fill="#D6E4FD" />
      <path d="M0 33h48" stroke="#1A202C" strokeOpacity="0.12" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * The search form. It only builds a URL: the results page reads everything from the query
 * string, so any search can be bookmarked or shared.
 */
export function SearchCard({
  preset,
  onSubmitted,
  floatingButton = true,
  flat = false,
  onSummary,
}: {
  preset?: SearchPreset;
  onSubmitted?: () => void;
  floatingButton?: boolean;
  /** No card of its own: the form sits straight on a band the page provides (the home page). */
  flat?: boolean;
  /** Told, in a few words, what the form currently holds (for the compact search bar). */
  onSummary?: (summary: SearchSummaryText) => void;
}) {
  const router = useRouter();
  const [chip, setChip] = useState<Chip>(preset?.service ?? 'one-way');
  const [from, setFrom] = useState<PickedLocation | null>(preset?.from ?? null);
  const [fromTouched, setFromTouched] = useState(Boolean(preset?.from));
  const [to, setTo] = useState<PickedLocation | null>(preset?.to ?? null);
  const [pickupAt, setPickupAt] = useState<string | null>(preset?.pickupAt ?? null);
  const [returnAt, setReturnAt] = useState<string | null>(preset?.returnAt ?? null);
  // Trips with a return pick both days from one calendar, so a day can be chosen before its time.
  // These hold that partial input; `pickupAt` and `returnAt` stay the values that are searched.
  const [days, setDays] = useState({ from: preset?.pickupAt ? ktmDayKey(preset.pickupAt) : '', to: preset?.returnAt ? ktmDayKey(preset.returnAt) : '' });
  const [times, setTimes] = useState({ from: timeOf(preset?.pickupAt), to: timeOf(preset?.returnAt) });
  const [cityId, setCityId] = useState(preset?.cityId ?? '');
  const [packageId, setPackageId] = useState(preset?.packageId ?? '');
  const [planId, setPlanId] = useState(preset?.planId ?? '');
  const [vehicleTypeId, setVehicleTypeId] = useState(preset?.vehicleTypeId ?? '');
  const [errors, setErrors] = useState<Errors>({});
  const [openPickup, setOpenPickup] = useState(0);
  const [busy, startNavigation] = useTransition();

  const tab: 'trips' | 'tours' = chip === 'package' || chip === 'hourly' ? 'tours' : 'trips';
  const isTrip = chip === 'one-way' || chip === 'round-trip' || chip === 'self-drive';
  const needsReturn = chip === 'round-trip' || chip === 'self-drive';
  const needsDestination = chip === 'one-way' || chip === 'round-trip';

  const settings = useSettings();
  const minute = useMinute();
  // Earliest and latest pickup the form offers, from the public settings; the API has the final say.
  const minPickup = minute ? new Date(minute + settings.minLeadMinutes * 60_000) : null;
  const maxPickup = minute ? new Date(minute + settings.maxAdvanceDays * DAY) : null;

  const types = useQuery('vehicle-types', () => api<VehicleType[]>('/vehicle-types'));
  const cities = useQuery(tab === 'tours' ? `cities:${chip}` : null, () => api<LocationRef[]>(chip === 'package' ? '/tour-packages/cities' : '/hourly/cities'));
  const packages = useQuery(chip === 'package' && cityId ? `packages:${cityId}` : null, () => api<TourPackage[]>('/tour-packages', { query: { cityId } }));
  const plans = useQuery(chip === 'hourly' && cityId ? `plans:${cityId}` : null, () => api<HourlyPlan[]>('/hourly/plans', { query: { cityId } }));

  // Keep the compact bar's wording in step with the form.
  const cityName = cities.data?.find((c) => c.id === cityId)?.name;
  const typeName = types.data?.find((t) => t.id === vehicleTypeId)?.name;
  const summaryWhere = isTrip ? `${from?.name ?? 'Pickup'}${needsDestination ? ` → ${to?.name ?? 'Where to?'}` : ''}` : chip === 'multi-city' ? 'Multi city' : (cityName ?? 'Choose a city');
  const summaryWhen = pickupAt ? `${shortWhen(pickupAt)}${needsReturn && returnAt ? ` – ${shortWhen(returnAt)}` : ''}` : 'Any date';
  const summaryWhat = typeName ?? 'Any vehicle';
  useEffect(() => {
    onSummary?.({ tab, where: summaryWhere, when: summaryWhen, what: summaryWhat });
  }, [onSummary, tab, summaryWhere, summaryWhen, summaryWhat]);

  // Most trips start in Kathmandu, so offer it as the pickup until the customer chooses otherwise.
  useEffect(() => {
    if (fromTouched) return;
    let cancelled = false;
    api<Paged<LocationRef>>('/locations', { query: { search: 'Kathmandu', type: 'CITY', pageSize: 1 } }).then(
      (res) => {
        const city = res.items[0];
        if (!cancelled && city) setFrom((current) => current ?? { id: city.id, name: city.name, district: city.district });
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [fromTouched]);

  /** Applies a change made in the range picker or a time box and works out both instants. */
  const setTrip = (nextDays: { from: string; to: string }, nextTimes: { from: string; to: string }) => {
    const filled = { from: nextTimes.from || (nextDays.from ? DEFAULT_TIME : ''), to: nextTimes.to || (nextDays.to ? DEFAULT_TIME : '') };
    setDays(nextDays);
    setTimes(filled);
    setPickupAt(toInstant(nextDays.from, filled.from));
    setReturnAt(toInstant(nextDays.to, filled.to));
    setErrors((e) => ({ ...e, dates: undefined, pickupTime: undefined, returnTime: undefined }));
  };
  /** Keeps the day and time boxes in step when the single date-and-time picker is used. */
  const setPickup = (iso: string | null) => {
    setPickupAt(iso);
    setDays((d) => ({ ...d, from: iso ? ktmDayKey(iso) : '' }));
    setTimes((t) => ({ ...t, from: timeOf(iso) }));
  };

  const pickChip = (next: Chip) => {
    setChip(next);
    setErrors({});
    if (next !== chip) {
      // Package cities and hourly cities are different lists.
      setCityId('');
      setPackageId('');
      setPlanId('');
    }
    if (next !== 'round-trip' && next !== 'self-drive') {
      setReturnAt(null);
      setDays((d) => ({ ...d, to: '' }));
      setTimes((t) => ({ ...t, to: '' }));
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (chip === 'multi-city') return;
    const errs: Errors = {};
    if (isTrip && !from) errs.from = 'Pickup location is required';
    if (needsDestination && !to) errs.to = 'Destination is required';
    if (!isTrip && !cityId) errs.city = 'City is required';
    if (chip === 'package' && !packageId) errs.package = 'Package is required';
    if (chip === 'hourly' && !planId) errs.plan = 'Duration is required';
    if (needsReturn) {
      // One calendar for both days, then a time box for each end.
      if (!days.from || !days.to) errs.dates = !days.from ? 'Departure and return dates are required' : 'Return date is required';
      if (days.from && !times.from) errs.pickupTime = 'Departure time is required';
      else if (pickupAt && minPickup && new Date(pickupAt) < minPickup) errs.pickupTime = leadMessage(settings);
      else if (pickupAt && maxPickup && new Date(pickupAt) > maxPickup) errs.dates = `We take bookings up to ${settings.maxAdvanceDays} days ahead`;
      if (days.to && !times.to) errs.returnTime = 'Return time is required';
      else if (pickupAt && returnAt && new Date(returnAt).getTime() - new Date(pickupAt).getTime() < HOUR) errs.returnTime = 'Return must be at least one hour after departure';
    } else if (!pickupAt) errs.pickupAt = 'Pickup date and time is required';
    else if (minPickup && new Date(pickupAt) < minPickup) errs.pickupAt = leadMessage(settings);
    else if (maxPickup && new Date(pickupAt) > maxPickup) errs.pickupAt = `We take bookings up to ${settings.maxAdvanceDays} days ahead`;
    setErrors(errs);
    if (Object.keys(errs).length || !pickupAt || (needsReturn && !returnAt)) return;

    const state: SearchState = {
      service: chip,
      from: isTrip ? from!.id : cityId,
      to: needsDestination ? to!.id : undefined,
      pickupAt,
      returnAt: needsReturn ? (returnAt ?? undefined) : undefined,
      packageId: chip === 'package' ? packageId : undefined,
      planId: chip === 'hourly' ? planId : undefined,
      vehicleTypeId: vehicleTypeId || undefined,
      engine: [],
      sort: 'price_asc',
      page: 1,
    };
    startNavigation(() => {
      router.push(searchHref(state));
      onSubmitted?.();
    });
  };

  const tabBtn = (id: 'trips' | 'tours', label: string) => (
    <button
      type="button"
      role="tab"
      id={`search-tab-${id}`}
      aria-selected={tab === id}
      aria-controls="search-panel"
      onClick={() => pickChip(id === 'trips' ? 'one-way' : 'package')}
      data-testid={`search-tab-${id}`}
      className={cn(
        // A picture and a word. The bar under the chosen one is drawn once, by the tab list, so it can slide.
        'group relative inline-flex min-h-12 items-center justify-center gap-2.5 rounded-btn px-2 pb-3 pt-1 text-base font-bold transition-colors duration-300 sm:px-3',
        tab === id ? 'text-ink' : 'text-secondary hover:text-ink',
      )}
    >
      <span aria-hidden="true" className={cn('flex h-9 w-12 items-center justify-center transition-[transform,opacity,filter] duration-300 group-hover:scale-110', tab !== id && 'opacity-70 grayscale-[35%]')}>
        {id === 'trips' ? <VehicleArt className="w-12" /> : <ToursArt />}
      </span>
      {label}
      {tab !== id && <span aria-hidden="true" className="absolute inset-x-1 bottom-0 h-[3px] rounded-btn bg-transparent transition-colors group-hover:bg-line" />}
    </button>
  );

  const typeSelect = (
    <Select
      label="Vehicle type"
      value={vehicleTypeId}
      onChange={setVehicleTypeId}
      options={[{ value: '', label: 'Any vehicle type' }, ...(types.data ?? []).map((t) => ({ value: t.id, label: `${t.name} (${t.seatMin === t.seatMax ? t.seatMax : `${t.seatMin}–${t.seatMax}`} seats)` }))]}
      icon="car"
      data-testid="search-vehicle-type"
    />
  );

  return (
    <form onSubmit={submit} noValidate className={cn(
        '@container relative bg-surface',
        flat ? 'pt-4 sm:pt-5' : 'rounded-card p-4 shadow-card sm:p-6',
        // Room under the fields for a validation message, clear of the button that hangs off the bottom edge.
        floatingButton && 'pb-16 sm:pb-16',
      )} data-testid="search-card" aria-label="Search vehicles">
      {/* Two equal columns, so the bar under the chosen tab can slide from one to the other. */}
      <div role="tablist" aria-label="What are you booking?" className="relative mx-auto grid w-fit grid-cols-2 gap-[var(--tab-gap)] [--tab-gap:1rem] sm:[--tab-gap:2rem]">
        {tabBtn('trips', 'Trips')}
        {tabBtn('tours', 'Tours')}
        <span
          aria-hidden="true"
          data-testid="search-tab-indicator"
          className={cn(
            'pointer-events-none absolute bottom-0 left-1 h-[3px] w-[calc((100%-var(--tab-gap))/2-0.5rem)] rounded-btn bg-ink transition-transform duration-300 ease-out',
            tab === 'tours' && 'translate-x-[calc(100%+var(--tab-gap)+0.5rem)]',
          )}
        />
      </div>

      <div id="search-panel" role="tabpanel" aria-labelledby={`search-tab-${tab}`} className="mt-8 sm:mt-11">
        <SegmentedControl
          label="Service"
          variant="pills"
          value={chip}
          onChange={pickChip}
          options={(tab === 'trips' ? TRIP_CHIPS : TOUR_CHIPS).map((c) => ({ value: c.id, label: c.label, icon: c.icon, testId: `search-service-${c.id}` }))}
          scroll
          className="sm:justify-center"
        />

        {chip === 'multi-city' ? (
          <div className="mt-5 flex flex-col items-center gap-3 rounded-card bg-page px-6 py-10 text-center" data-testid="multi-city-panel">
            <span className="flex size-12 items-center justify-center rounded-btn bg-tint text-primary">
              <Icon name="route" size={24} />
            </span>
            <p className="text-lg font-bold">Multi-city booking is coming soon</p>
            <p className="max-w-md text-sm text-secondary">We are still building online booking for trips with several stops. Call us and we will plan the route and price it for you.</p>
            <SupportPhone className="inline-flex min-h-11 items-center gap-2 rounded-pill bg-primary px-6 text-sm font-bold text-white hover:bg-primary-dark" testId="multi-city-call">
              <Icon name="phone" size={16} />
              Call{' '}
            </SupportPhone>
          </div>
        ) : (
          <div className="mt-5 flex flex-col gap-2.5 @[68rem]:flex-row @[68rem]:items-stretch">
            {/* One row when the card is wide enough (measured on the card, so the narrower "Change" dialog keeps two rows). */}
            {/* Row 1: where. Row 2: when and what. Both rows use the compact labelled boxes. */}
            {isTrip ? (
              <>
                <div className="min-w-0 @[68rem]:flex-[1.4]">
                  <RoutePicker
                    from={from}
                    to={to}
                    onFrom={(v) => {
                      setFrom(v);
                      setFromTouched(true);
                      if (v && to?.id === v.id) setTo(null);
                    }}
                    onTo={(v) => {
                      setTo(v);
                      if (v && !pickupAt) setOpenPickup((n) => n + 1);
                    }}
                    onSwap={() => {
                      setFrom(to);
                      setTo(from);
                      setFromTouched(true);
                    }}
                    destinationDisabled={!needsDestination}
                    fromError={errors.from}
                    toError={errors.to}
                  />
                </div>
              </>
            ) : (
              <div className="seg grid min-w-0 gap-2.5 sm:grid-cols-2 @[68rem]:flex-[1.7]">
                <Select
                  label="City"
                  value={cityId}
                  onChange={(v) => {
                    setCityId(v);
                    setPackageId('');
                    setPlanId('');
                  }}
                  options={(cities.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
                  loading={cities.loading}
                  placeholder={cities.loading ? 'Loading cities…' : cities.error ? 'Cities could not be loaded' : 'Select a city'}
                  icon="pin"
                  error={errors.city}
                  data-testid="search-city"
                />
                {chip === 'package' ? (
                  <Select
                    label="Package"
                    value={packageId}
                    onChange={(v) => {
                      setPackageId(v);
                      if (v && !pickupAt) setOpenPickup((n) => n + 1);
                    }}
                    options={(packages.data ?? []).map((p) => ({ value: p.id, label: `${p.title} (${p.nights > 0 ? `${p.nights} night${p.nights > 1 ? 's' : ''} / ${p.days} days` : 'day trip'})` }))}
                    disabled={!cityId}
                    placeholder={!cityId ? 'Choose a city first' : packages.loading ? 'Loading packages…' : packages.data?.length === 0 ? 'No packages from this city yet' : 'Select a package'}
                    emptyText="No packages from this city yet"
                    icon="route"
                    error={errors.package}
                    data-testid="search-package"
                  />
                ) : (
                  <Select
                    label="Duration"
                    value={planId}
                    onChange={(v) => {
                      setPlanId(v);
                      if (v && !pickupAt) setOpenPickup((n) => n + 1);
                    }}
                    options={(plans.data ?? []).map((p) => ({ value: p.id, label: p.name || `${p.hours} hours / ${p.km} km` }))}
                    disabled={!cityId}
                    placeholder={!cityId ? 'Choose a city first' : plans.loading ? 'Loading plans…' : plans.data?.length === 0 ? 'No hourly plans in this city yet' : 'Select a duration'}
                    emptyText="No hourly plans in this city yet"
                    icon="clock"
                    error={errors.plan}
                    data-testid="search-plan"
                  />
                )}
              </div>
            )}

            {needsReturn ? (
              <div className="seg grid min-w-0 gap-2.5 lg:grid-cols-[2fr_1fr] @[68rem]:flex-[2.6] @[68rem]:grid-cols-[1.9fr_1fr]">
                <DateRangePicker
                  label="Departure – return"
                  value={days}
                  onChange={(next) => setTrip(next, times)}
                  min={minPickup ? ktmDayKey(minPickup) : undefined}
                  max={maxPickup ? ktmDayKey(maxPickup) : undefined}
                  fromLabel="Departure"
                  toLabel="Return"
                  times={times}
                  onTimesChange={(next) => setTrip(days, next)}
                  timeTestId="search-time"
                  error={errors.dates ?? errors.pickupTime ?? errors.returnTime}
                  fromTestId="search-pickup-date"
                  toTestId="search-return-date"
                  errorTestId="search-dates-error"
                />
                <div>{typeSelect}</div>
              </div>
            ) : (
              <div className="seg grid min-w-0 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 @[68rem]:flex-[2.5] @[68rem]:grid-cols-[1.55fr_0.6fr_1.15fr]">
                <DateTimePicker
                  label="Departure"
                  value={pickupAt}
                  onChange={setPickup}
                  min={minPickup}
                  max={maxPickup}
                  error={errors.pickupAt}
                  openSignal={openPickup}
                  testId="search-pickup-at"
                />
                <DateTimePicker label="Return" value={null} onChange={() => {}} disabled disabledText="N/A" testId="search-return-at" />
                <div className="sm:col-span-2 lg:col-span-1">{typeSelect}</div>
              </div>
            )}
          </div>
        )}
      </div>

      {chip !== 'multi-city' && (
        <div className={cn('flex justify-center', floatingButton ? 'absolute inset-x-0 -bottom-6' : 'mt-6')}>
          <Button type="submit" size="lg" pill loading={busy} className="min-w-56 shadow-pop" data-testid="search-submit">
            <Icon name="search" size={18} />
            Search vehicles
          </Button>
        </div>
      )}
    </form>
  );
}
