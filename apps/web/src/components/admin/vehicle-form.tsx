'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox, MoneyField, NumberField, Select, TextField } from '@/components/ui/controls';
import { Alert } from '@/components/ui/misc';
import { api } from '@/lib/api';
import { ENGINE_LABEL } from '@/lib/search';
import { ErrorBox, Grid, useFields } from './kit';
import { useCities, useSuppliers, useVehicleTypes } from './parts';
import { useAdmin } from './session';
import type { AdminVehicle } from './types';
import { adminError, all, decimal, integer, length, money, optional, pattern, required, rupeesText, toPaisa } from './util';

const PLATE_RE = /^[A-Za-z0-9 -]{4,20}$/;

const featuresOf = (text: string): string[] =>
  text
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean);

/** Create (no `vehicle`) or edit. An edit sends only what changed, so a role without pricing rights can still save the rest. */
export function VehicleForm({ vehicle, onSaved }: { vehicle?: AdminVehicle; onSaved: (v: AdminVehicle) => void }) {
  const { can } = useAdmin();
  const pricing = can('pricing.manage');
  const suppliers = useSuppliers();
  const types = useVehicleTypes();
  const cities = useCities();
  const f = useFields({
    supplierId: vehicle?.supplierId ?? '',
    vehicleTypeId: vehicle?.vehicleTypeId ?? '',
    name: vehicle?.name ?? '',
    plateNumber: vehicle?.plateNumber ?? '',
    engine: vehicle?.engine ?? 'PETROL',
    gear: vehicle?.gear ?? 'MANUAL',
    seats: vehicle ? String(vehicle.seats) : '',
    year: vehicle ? String(vehicle.year) : '',
    color: vehicle?.color ?? '',
    baseCityId: vehicle?.baseCityId ?? '',
    withDriver: vehicle?.withDriver ?? true,
    selfDrive: vehicle?.selfDrive ?? false,
    selfDriveRate: rupeesText(vehicle?.selfDriveDailyPaisa),
    discountPercent: vehicle ? String(vehicle.discountBps / 100) : '0',
    features: vehicle?.features.join(', ') ?? '',
    status: vehicle?.status ?? 'INACTIVE',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offerError, setOfferError] = useState<string | null>(null);

  const lookupError = suppliers.error ?? types.error ?? cities.error;
  if (lookupError) return <ErrorBox error={lookupError} title="The form could not be prepared" onRetry={() => [suppliers, types, cities].forEach((q) => q.reload())} />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const v = f.v;
    const offered = v.withDriver || v.selfDrive;
    setOfferError(offered ? null : 'A vehicle must be offered with a driver, for self-drive, or both');
    const ok = f.validate({
      supplierId: required('Supplier'),
      vehicleTypeId: required('Category'),
      name: length(2, 80, 'Name'),
      plateNumber: pattern(PLATE_RE, 'Plate number must be 4 to 20 letters, digits, spaces or dashes'),
      seats: integer(1, 60, 'Seats'),
      year: integer(1990, 2100, 'Year'),
      color: length(0, 30, 'Colour'),
      baseCityId: required('Base city'),
      selfDriveRate: v.selfDrive ? money(1, 'The daily self-drive rate') : optional(money(1, 'The daily self-drive rate')),
      discountPercent: all(decimal(0, 90, 'Discount'), pattern(/^\d+(\.\d{1,2})?$/, 'Discount can have at most two decimal places')),
      features: (text) => {
        const list = featuresOf(text);
        if (list.length > 20) return 'At most 20 features';
        return list.some((x) => x.length > 40) ? 'Each feature must be at most 40 characters' : null;
      },
    });
    if (!ok || !offered) return;

    const next = {
      supplierId: v.supplierId,
      vehicleTypeId: v.vehicleTypeId,
      name: v.name.trim(),
      plateNumber: v.plateNumber.trim(),
      engine: v.engine,
      gear: v.gear,
      seats: Number(v.seats),
      year: Number(v.year),
      color: v.color.trim(),
      baseCityId: v.baseCityId,
      withDriver: v.withDriver,
      selfDrive: v.selfDrive,
      selfDriveDailyPaisa: v.selfDriveRate.trim() ? toPaisa(v.selfDriveRate) : null,
      discountBps: Math.round(Number(v.discountPercent) * 100),
      features: featuresOf(v.features),
    };

    setBusy(true);
    setError(null);
    try {
      if (!vehicle) {
        const { selfDriveDailyPaisa, discountBps, color, ...rest } = next;
        const body = {
          ...rest,
          ...(color ? { color } : {}),
          // Prices are sent only when there is one to set; a role without pricing rights can then still create the vehicle.
          ...(selfDriveDailyPaisa != null ? { selfDriveDailyPaisa } : {}),
          ...(discountBps > 0 ? { discountBps } : {}),
        };
        onSaved(await api<AdminVehicle>('/admin/vehicles', { method: 'POST', body }));
      } else {
        const before: Record<string, unknown> = { ...vehicle, color: vehicle.color ?? '' };
        const patch: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(next)) {
          if (JSON.stringify(before[key]) !== JSON.stringify(value)) patch[key] = value;
        }
        // An emptied colour is sent as null, which removes the stored value.
        if (patch.color === '') patch.color = null;
        if (v.status !== vehicle.status && (v.status === 'ACTIVE' || v.status === 'INACTIVE')) patch.status = v.status;
        if (Object.keys(patch).length === 0) {
          setError('Nothing has changed.');
          setBusy(false);
          return;
        }
        onSaved(await api<AdminVehicle>(`/admin/vehicles/${vehicle.id}`, { method: 'PATCH', body: patch }));
      }
    } catch (err) {
      setError(adminError(err));
    }
    setBusy(false);
  };

  const typeOptions = types.data ?? [];
  const cityOptions = cities.data ?? [];
  const supplierOptions = suppliers.data ?? [];
  const loading = !types.data || !cities.data || !suppliers.data;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4" data-testid="vehicle-form" aria-busy={loading}>
      <Grid>
        <TextField label="Name" {...f.text('name')} required maxLength={80} placeholder="e.g. Toyota Hiace" data-testid="vehicle-name" />
        <TextField label="Plate number" {...f.text('plateNumber')} required maxLength={20} data-testid="vehicle-plate" />
        <Select label="Supplier" {...f.pick('supplierId')} options={supplierOptions.map((s) => ({ value: s.id, label: `${s.name}${s.isActive ? '' : ' (inactive)'}` }))} loading={loading} placeholder={loading ? 'Loading…' : 'Choose a supplier'} data-testid="vehicle-supplier" />
        <Select
          label="Category"
          {...f.pick('vehicleTypeId')}
          options={[
            ...(vehicle && !typeOptions.some((t) => t.id === vehicle.vehicleTypeId) ? [{ value: vehicle.vehicleTypeId, label: `${vehicle.vehicleType.name} (inactive)` }] : []),
            ...typeOptions.map((t) => ({ value: t.id, label: `${t.name} (${t.seatMin}–${t.seatMax} seats)` })),
          ]}
          loading={loading}
          placeholder={loading ? 'Loading…' : 'Choose a category'}
          data-testid="vehicle-type"
        />
        <Select label="Engine" {...f.pick('engine')} options={Object.entries(ENGINE_LABEL).map(([value, label]) => ({ value, label }))} data-testid="vehicle-engine" />
        <Select label="Gearbox" {...f.pick('gear')} options={[{ value: 'MANUAL', label: 'Manual' }, { value: 'AUTOMATIC', label: 'Automatic' }]} data-testid="vehicle-gear" />
        <NumberField label="Seats" {...f.text('seats')} required hint="1 to 60" data-testid="vehicle-seats" />
        <NumberField label="Year" {...f.text('year')} required hint="1990 to 2100" data-testid="vehicle-year" />
        <TextField label="Colour" {...f.text('color')} maxLength={30} data-testid="vehicle-color" />
        <Select
          label="Base city"
          {...f.pick('baseCityId')}
          options={[...(vehicle && !cityOptions.some((c) => c.id === vehicle.baseCityId) ? [{ value: vehicle.baseCityId, label: 'Current city (inactive)' }] : []), ...cityOptions.map((c) => ({ value: c.id, label: c.name }))]}
          loading={loading}
          placeholder={loading ? 'Loading…' : 'Choose a city'}
          data-testid="vehicle-city"
        />
      </Grid>

      <fieldset className="rounded-card border border-line/60 p-4">
        <legend className="px-1 text-sm font-bold">How it is offered</legend>
        <div className="flex flex-col gap-3">
          <Checkbox label="With a driver" {...f.check('withDriver')} data-testid="vehicle-with-driver" />
          <Checkbox label="Self-drive" {...f.check('selfDrive')} data-testid="vehicle-self-drive" />
          {offerError && (
            <p role="alert" className="text-xs font-medium text-danger">
              {offerError}
            </p>
          )}
          <Grid>
            <MoneyField
              label="Self-drive daily rate"
              {...f.text('selfDriveRate')}
              disabled={!pricing}
              hint={pricing ? 'Needed when the vehicle is offered for self-drive.' : 'Only roles with pricing rights can change rates.'}
              data-testid="vehicle-self-drive-rate"
            />
            <NumberField label="Discount (%)" {...f.text('discountPercent')} decimal disabled={!pricing} hint={pricing ? '0 to 90. Applied to every fare for this vehicle.' : 'Only roles with pricing rights can change discounts.'} data-testid="vehicle-discount" />
          </Grid>
        </div>
      </fieldset>

      <TextField label="Features" {...f.text('features')} hint="Separated by commas, e.g. Air conditioning, Bluetooth. At most 20." data-testid="vehicle-features" />

      {vehicle ? (
        <Select
            label="Listing"
            {...f.pick('status')}
            options={[...(vehicle.status !== 'ACTIVE' && vehicle.status !== 'INACTIVE' ? [{ value: vehicle.status, label: `${vehicle.status} (current)` }] : []), { value: 'ACTIVE', label: 'Active' }, { value: 'INACTIVE', label: 'Inactive' }]}
            hint="Active vehicles can be booked. Inactive takes the vehicle off sale."
            data-testid="vehicle-status"
          />
      ) : (
        <Alert tone="info">New vehicles start inactive. Add photos, then activate the vehicle to list it for booking.</Alert>
      )}

      {error && <Alert testId="vehicle-form-error">{error}</Alert>}
      <div>
        <Button type="submit" loading={busy} disabled={loading} data-testid="vehicle-save">
          {vehicle ? 'Save changes' : 'Create vehicle'}
        </Button>
      </div>
    </form>
  );
}
