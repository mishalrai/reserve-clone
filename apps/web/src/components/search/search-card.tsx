'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { Select } from '@/components/ui/field';
import { Icon } from '@/components/ui/icons';
import { LocationAutocomplete, type PickedLocation } from '@/components/ui/location-autocomplete';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { SupportPhone } from '@/components/layout/support-contact';
import { useSettings } from '@/components/settings-provider';
import { useMinute, useQuery } from '@/lib/hooks';
import { searchHref, type SearchState, type ServiceSlug } from '@/lib/search';
import { leadMessage } from '@/lib/settings';
import { DAY, HOUR } from '@/lib/time';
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
const TRIP_CHIPS: { id: Chip; label: string }[] = [
  { id: 'one-way', label: 'One Way' },
  { id: 'round-trip', label: 'Round Trip' },
  { id: 'self-drive', label: 'Self Drive' },
  { id: 'multi-city', label: 'Multi City' },
];
const TOUR_CHIPS: { id: Chip; label: string }[] = [
  { id: 'package', label: 'Packages' },
  { id: 'hourly', label: 'By The Hour' },
];

type Errors = Partial<Record<'from' | 'to' | 'pickupAt' | 'returnAt' | 'city' | 'package' | 'plan', string>>;

/**
 * The search form. It only builds a URL: the results page reads everything from the query
 * string, so any search can be bookmarked or shared.
 */
export function SearchCard({ preset, onSubmitted, floatingButton = true }: { preset?: SearchPreset; onSubmitted?: () => void; floatingButton?: boolean }) {
  const router = useRouter();
  const [chip, setChip] = useState<Chip>(preset?.service ?? 'one-way');
  const [from, setFrom] = useState<PickedLocation | null>(preset?.from ?? null);
  const [fromTouched, setFromTouched] = useState(Boolean(preset?.from));
  const [to, setTo] = useState<PickedLocation | null>(preset?.to ?? null);
  const [pickupAt, setPickupAt] = useState<string | null>(preset?.pickupAt ?? null);
  const [returnAt, setReturnAt] = useState<string | null>(preset?.returnAt ?? null);
  const [cityId, setCityId] = useState(preset?.cityId ?? '');
  const [packageId, setPackageId] = useState(preset?.packageId ?? '');
  const [planId, setPlanId] = useState(preset?.planId ?? '');
  const [vehicleTypeId, setVehicleTypeId] = useState(preset?.vehicleTypeId ?? '');
  const [errors, setErrors] = useState<Errors>({});
  const [openPickup, setOpenPickup] = useState(0);
  const [openReturn, setOpenReturn] = useState(0);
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
  const minReturn = pickupAt ? new Date(new Date(pickupAt).getTime() + HOUR) : minPickup;

  const types = useQuery('vehicle-types', () => api<VehicleType[]>('/vehicle-types'));
  const cities = useQuery(tab === 'tours' ? `cities:${chip}` : null, () => api<LocationRef[]>(chip === 'package' ? '/tour-packages/cities' : '/hourly/cities'));
  const packages = useQuery(chip === 'package' && cityId ? `packages:${cityId}` : null, () => api<TourPackage[]>('/tour-packages', { query: { cityId } }));
  const plans = useQuery(chip === 'hourly' && cityId ? `plans:${cityId}` : null, () => api<HourlyPlan[]>('/hourly/plans', { query: { cityId } }));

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

  const pickChip = (next: Chip) => {
    setChip(next);
    setErrors({});
    if (next !== chip) {
      // Package cities and hourly cities are different lists.
      setCityId('');
      setPackageId('');
      setPlanId('');
    }
    if (next !== 'round-trip' && next !== 'self-drive') setReturnAt(null);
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
    if (!pickupAt) errs.pickupAt = 'Pickup date and time is required';
    else if (minPickup && new Date(pickupAt) < minPickup) errs.pickupAt = leadMessage(settings);
    else if (maxPickup && new Date(pickupAt) > maxPickup) errs.pickupAt = `We take bookings up to ${settings.maxAdvanceDays} days ahead`;
    if (needsReturn) {
      if (!returnAt) errs.returnAt = 'Return date and time is required';
      else if (pickupAt && new Date(returnAt).getTime() - new Date(pickupAt).getTime() < HOUR) errs.returnAt = 'Return must be at least one hour after pickup';
    }
    setErrors(errs);
    if (Object.keys(errs).length || !pickupAt) return;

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
      className={cn('rounded-tab px-6 py-[13px] text-sm font-bold transition-colors', tab === id ? 'bg-primary text-white' : 'bg-field text-secondary hover:bg-tint')}
    >
      {label}
    </button>
  );

  const typeSelect = (
    <Select label="Vehicle type" value={vehicleTypeId} onChange={(e) => setVehicleTypeId(e.target.value)} placeholder="Any vehicle type" icon="car" data-testid="search-vehicle-type" wrapClassName="md:col-span-2">
      {(types.data ?? []).map((t) => (
        <option key={t.id} value={t.id}>
          {t.name} ({t.seatMin === t.seatMax ? t.seatMax : `${t.seatMin}–${t.seatMax}`} seats)
        </option>
      ))}
    </Select>
  );

  return (
    <form onSubmit={submit} noValidate className={cn('relative rounded-card bg-surface p-4 shadow-card sm:p-6', floatingButton && 'pb-12 sm:pb-12')} data-testid="search-card" aria-label="Search vehicles">
      <div role="tablist" aria-label="What are you booking?" className="flex gap-2">
        {tabBtn('trips', 'Trips')}
        {tabBtn('tours', 'Tours')}
      </div>

      <div id="search-panel" role="tabpanel" aria-labelledby={`search-tab-${tab}`} className="mt-4">
        <div role="radiogroup" aria-label="Service" className="no-scrollbar relative -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {(tab === 'trips' ? TRIP_CHIPS : TOUR_CHIPS).map((c) => (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={chip === c.id}
              onClick={() => pickChip(c.id)}
              data-testid={`search-service-${c.id}`}
              className={cn('shrink-0 rounded-pill px-4 py-2 text-sm font-semibold transition-colors', chip === c.id ? 'bg-primary text-white' : 'bg-tint text-primary-dark hover:brightness-95')}
            >
              {c.label}
            </button>
          ))}
        </div>

        {chip === 'multi-city' ? (
          <div className="mt-5 flex flex-col items-center gap-3 rounded-card bg-page px-6 py-10 text-center" data-testid="multi-city-panel">
            <span className="flex size-12 items-center justify-center rounded-full bg-tint text-primary">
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
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            {isTrip ? (
              <>
                <LocationAutocomplete
                  label="Pickup location"
                  placeholder="From city, airport or hotel"
                  value={from}
                  onChange={(v) => {
                    setFrom(v);
                    setFromTouched(true);
                    if (v && to?.id === v.id) setTo(null);
                  }}
                  error={errors.from}
                  testId="search-from"
                />
                <LocationAutocomplete
                  label="Destination"
                  placeholder="To city, airport or hotel"
                  value={needsDestination ? to : null}
                  onChange={(v) => {
                    setTo(v);
                    if (v && !pickupAt) setOpenPickup((n) => n + 1);
                  }}
                  excludeId={from?.id}
                  disabled={!needsDestination}
                  disabledText="No destination"
                  error={errors.to}
                  testId="search-to"
                />
              </>
            ) : (
              <>
                <Select
                  label="City"
                  value={cityId}
                  onChange={(e) => {
                    setCityId(e.target.value);
                    setPackageId('');
                    setPlanId('');
                  }}
                  placeholder={cities.loading ? 'Loading cities…' : cities.error ? 'Cities could not be loaded' : 'Select a city'}
                  icon="pin"
                  error={errors.city}
                  data-testid="search-city"
                >
                  {(cities.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
                {chip === 'package' ? (
                  <Select
                    label="Package"
                    value={packageId}
                    onChange={(e) => {
                      setPackageId(e.target.value);
                      if (e.target.value && !pickupAt) setOpenPickup((n) => n + 1);
                    }}
                    disabled={!cityId}
                    placeholder={!cityId ? 'Choose a city first' : packages.loading ? 'Loading packages…' : packages.data?.length === 0 ? 'No packages from this city yet' : 'Select a package'}
                    icon="route"
                    error={errors.package}
                    data-testid="search-package"
                  >
                    {(packages.data ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title} ({p.nights > 0 ? `${p.nights} night${p.nights > 1 ? 's' : ''} / ${p.days} days` : 'day trip'})
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Select
                    label="Duration"
                    value={planId}
                    onChange={(e) => {
                      setPlanId(e.target.value);
                      if (e.target.value && !pickupAt) setOpenPickup((n) => n + 1);
                    }}
                    disabled={!cityId}
                    placeholder={!cityId ? 'Choose a city first' : plans.loading ? 'Loading plans…' : plans.data?.length === 0 ? 'No hourly plans in this city yet' : 'Select a duration'}
                    icon="clock"
                    error={errors.plan}
                    data-testid="search-plan"
                  >
                    {(plans.data ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name || `${p.hours} hours / ${p.km} km`}
                      </option>
                    ))}
                  </Select>
                )}
              </>
            )}

            <DateTimePicker
              label="Pickup date and time"
              value={pickupAt}
              onChange={(iso) => {
                setPickupAt(iso);
                if (iso && returnAt && new Date(returnAt).getTime() - new Date(iso).getTime() < HOUR) setReturnAt(null);
                if (iso && needsReturn && !returnAt) setOpenReturn((n) => n + 1);
              }}
              min={minPickup}
              max={maxPickup}
              error={errors.pickupAt}
              openSignal={openPickup}
              testId="search-pickup-at"
            />
            <DateTimePicker
              label="Return date and time"
              value={needsReturn ? returnAt : null}
              onChange={setReturnAt}
              min={minReturn}
              disabled={!needsReturn}
              disabledText="N/A"
              error={errors.returnAt}
              openSignal={openReturn}
              testId="search-return-at"
            />
            {typeSelect}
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
