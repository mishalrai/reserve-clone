'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Select } from '@/components/ui/field';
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
        <Input label="Name" {...f.text('name')} required maxLength={80} placeholder="e.g. Toyota Hiace" data-testid="vehicle-name" />
        <Input label="Plate number" {...f.text('plateNumber')} required maxLength={20} data-testid="vehicle-plate" />
        <Select label="Supplier" {...f.text('supplierId')} placeholder={loading ? 'Loading…' : 'Choose a supplier'} data-testid="vehicle-supplier">
          {supplierOptions.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.isActive ? '' : ' (inactive)'}
            </option>
          ))}
        </Select>
        <Select label="Category" {...f.text('vehicleTypeId')} placeholder={loading ? 'Loading…' : 'Choose a category'} data-testid="vehicle-type">
          {vehicle && !typeOptions.some((t) => t.id === vehicle.vehicleTypeId) && <option value={vehicle.vehicleTypeId}>{vehicle.vehicleType.name} (inactive)</option>}
          {typeOptions.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} ({t.seatMin}–{t.seatMax} seats)
            </option>
          ))}
        </Select>
        <Select label="Engine" {...f.text('engine')} data-testid="vehicle-engine">
          {Object.entries(ENGINE_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        <Select label="Gearbox" {...f.text('gear')} data-testid="vehicle-gear">
          <option value="MANUAL">Manual</option>
          <option value="AUTOMATIC">Automatic</option>
        </Select>
        <Input label="Seats" {...f.text('seats')} required inputMode="numeric" hint="1 to 60" data-testid="vehicle-seats" />
        <Input label="Year" {...f.text('year')} required inputMode="numeric" hint="1990 to 2100" data-testid="vehicle-year" />
        <Input label="Colour" {...f.text('color')} maxLength={30} data-testid="vehicle-color" />
        <Select label="Base city" {...f.text('baseCityId')} placeholder={loading ? 'Loading…' : 'Choose a city'} data-testid="vehicle-city">
          {vehicle && !cityOptions.some((c) => c.id === vehicle.baseCityId) && <option value={vehicle.baseCityId}>Current city (inactive)</option>}
          {cityOptions.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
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
            <Input
              label="Self-drive daily rate (Rs.)"
              {...f.text('selfDriveRate')}
              inputMode="decimal"
              disabled={!pricing}
              hint={pricing ? 'Needed when the vehicle is offered for self-drive.' : 'Only roles with pricing rights can change rates.'}
              data-testid="vehicle-self-drive-rate"
            />
            <Input label="Discount (%)" {...f.text('discountPercent')} inputMode="decimal" disabled={!pricing} hint={pricing ? '0 to 90. Applied to every fare for this vehicle.' : 'Only roles with pricing rights can change discounts.'} data-testid="vehicle-discount" />
          </Grid>
        </div>
      </fieldset>

      <Input label="Features" {...f.text('features')} hint="Separated by commas, e.g. Air conditioning, Bluetooth. At most 20." data-testid="vehicle-features" />

      {vehicle ? (
        <Select label="Listing" {...f.text('status')} hint="Active vehicles can be booked. Inactive takes the vehicle off sale." data-testid="vehicle-status">
          {vehicle.status !== 'ACTIVE' && vehicle.status !== 'INACTIVE' && <option value={vehicle.status}>{vehicle.status} (current)</option>}
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
        </Select>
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
