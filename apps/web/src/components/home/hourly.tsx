'use client';

import { useState } from 'react';
import { VehiclePhoto } from '@/components/search/vehicle-art';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/misc';
import { api } from '@/lib/api';
import { useQuery } from '@/lib/hooks';
import { formatMoney } from '@/lib/money';
import { ENGINE_LABEL } from '@/lib/search';
import type { HourlyClass, LocationRef } from '@/lib/types';
import { Carousel } from './carousel';
import { useApplyPreset } from './preset';

export function HomeHourly() {
  const apply = useApplyPreset();
  const cities = useQuery('hourly-cities', (signal) => api<LocationRef[]>('/hourly/cities', { signal }));
  const [chosen, setChosen] = useState('');
  const cityId = chosen || cities.data?.[0]?.id || '';
  const classes = useQuery(cityId ? `hourly-classes:${cityId}` : null, (signal) => api<HourlyClass[]>('/hourly/classes', { signal, query: { cityId } }));

  return (
    <section aria-labelledby="home-hourly-title" data-testid="home-hourly">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="home-hourly-title" className="text-2xl font-extrabold">
            By the hour, inside the city
          </h2>
          <p className="text-sm text-secondary">A vehicle and driver for a few hours of meetings, errands or sightseeing.</p>
        </div>
        <Select
          label="City"
          value={cityId}
          onChange={(e) => setChosen(e.target.value)}
          icon="pin"
          wrapClassName="w-full sm:w-56"
          disabled={!cities.data?.length}
          placeholder={cities.loading ? 'Loading cities…' : cities.error ? 'Cities unavailable' : cities.data?.length ? undefined : 'No cities yet'}
          data-testid="home-hourly-city"
        >
          {(cities.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </div>

      {cities.error || classes.error ? (
        <div className="rounded-card bg-surface p-6 text-sm text-secondary shadow-card" data-testid="home-hourly-error">
          Hourly vehicles could not be loaded right now.{' '}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              cities.reload();
              classes.reload();
            }}
          >
            Try again
          </Button>
        </div>
      ) : cities.loading || (cityId && !classes.data) ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-hidden="true">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className={`h-72 ${i > 0 ? 'hidden sm:block' : ''} ${i > 1 ? 'sm:hidden xl:block' : ''}`} />
          ))}
        </div>
      ) : !classes.data?.length ? (
        <p className="rounded-card bg-surface p-6 text-sm text-secondary shadow-card" data-testid="home-hourly-empty">
          {cityId ? 'No hourly vehicles are listed in this city yet.' : 'Hourly hire is not available yet.'}
        </p>
      ) : (
        <Carousel label="Vehicle classes for hourly hire">
          {classes.data.map((c) => (
            <article key={c.vehicleType.id} className="flex h-full flex-col rounded-card bg-surface p-4 shadow-card" data-testid="hourly-class-card">
              <h3 className="text-lg font-bold">{c.vehicleType.name}</h3>
              <p className="text-sm text-secondary">e.g. {c.sample.name}</p>
              <VehiclePhoto src={c.sample.image} alt={c.sample.name} className="mt-3 aspect-[16/9] w-full rounded-card" />
              <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-secondary">
                <span title={ENGINE_LABEL[c.sample.engine]}>
                  <span className="sr-only">Engine: </span>
                  {ENGINE_LABEL[c.sample.engine]}
                </span>
                <span>{c.sample.year}</span>
                <span>{c.vehicleType.seatMin === c.vehicleType.seatMax ? c.vehicleType.seatMax : `${c.vehicleType.seatMin}–${c.vehicleType.seatMax}`} seats</span>
              </p>
              <div className="mt-auto flex items-end justify-between gap-3 pt-4">
                <span className="text-sm text-secondary">
                  {c.fromPaisa != null ? (
                    <>
                      from <strong className="text-lg font-extrabold text-ink">{formatMoney(c.fromPaisa)}</strong>
                    </>
                  ) : (
                    'Price on search'
                  )}
                </span>
                <Button onClick={() => apply({ service: 'hourly', cityId, vehicleTypeId: c.vehicleType.id })} data-testid="hourly-search-now">
                  Search now
                </Button>
              </div>
            </article>
          ))}
        </Carousel>
      )}
    </section>
  );
}
