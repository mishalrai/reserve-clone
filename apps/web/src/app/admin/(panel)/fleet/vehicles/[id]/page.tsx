'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ConfirmDialog, DataTable, ErrorBox, Grid, PageHeader, Panel, RowAction, useFields, FILTER_WIDE } from '@/components/admin/kit';
import { AmountsEditor, FARE_FIELDS, ImageUpload } from '@/components/admin/parts';
import { Require, useAdmin } from '@/components/admin/session';
import type { AdminRoute, AdminVehicle, Allocation } from '@/components/admin/types';
import { adminError, dayToIso, ktmLocalToIso, length, titleCase, today, vehicleTone } from '@/components/admin/util';
import { VehicleDocuments } from '@/components/admin/vehicle-docs';
import { VehicleForm } from '@/components/admin/vehicle-form';
import { Button } from '@/components/ui/button';
import { DateRangePicker, DateTimePicker, TextField } from '@/components/ui/controls';
import { Alert, Badge, PageLoading } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { STATUS_LABEL } from '@/lib/booking';
import { useQuery } from '@/lib/hooks';
import { DAY, WEEKDAYS, formatDateTime, ktmParts } from '@/lib/time';
import type { Paged } from '@/lib/types';

const MAX_GRID_DAYS = 92;

function Photos({ vehicle, canManage, onChange }: { vehicle: AdminVehicle; canManage: boolean; onChange: () => void }) {
  const [removing, setRemoving] = useState<string | null>(null);
  return (
    <Panel
      title={`Photos (${vehicle.images.length} of 8)`}
      testId="vehicle-photos"
      actions={canManage && <ImageUpload label="Upload photo" path={`/admin/vehicles/${vehicle.id}/images`} onDone={onChange} testId="vehicle-photo-upload" disabled={vehicle.images.length >= 8} />}
    >
      {vehicle.images.length === 0 ? (
        <p className="text-sm text-secondary">No photos yet. JPEG, PNG or WebP, up to 5 MB each.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {vehicle.images.map((img, i) => (
            <li key={img.id} className="min-w-0" data-testid="vehicle-photo">
              {img.url ? <img src={img.url} alt={`${vehicle.name}, photo ${i + 1}`} className="aspect-[4/3] w-full rounded-btn bg-field object-cover" /> : <div className="aspect-[4/3] w-full rounded-btn bg-field" />}
              {canManage && (
                <RowAction danger onClick={() => setRemoving(img.id)} testId="vehicle-photo-remove">
                  Remove photo {i + 1}
                </RowAction>
              )}
            </li>
          ))}
        </ul>
      )}
      {removing && (
        <ConfirmDialog
          title="Remove this photo?"
          confirmLabel="Remove photo"
          danger
          testId="vehicle-photo-remove"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api(`/admin/vehicles/${vehicle.id}/images/${removing}`, { method: 'DELETE' });
            onChange();
          }}
        >
          The photo is deleted for good.
        </ConfirmDialog>
      )}
    </Panel>
  );
}

function FareOverrides({ vehicle, onChange }: { vehicle: AdminVehicle; onChange: (v: AdminVehicle) => void }) {
  const { can } = useAdmin();
  const canPrice = can('pricing.manage');
  const canList = can('catalog.manage');
  const routes = useQuery(canList ? 'admin:routes:all' : null, (signal) => api<Paged<AdminRoute>>('/admin/routes', { signal, query: { pageSize: 100 } }).then((r) => r.items));
  if (routes.error) return <ErrorBox error={routes.error} onRetry={routes.reload} title="Routes could not be loaded" />;
  const overrides = new Map(vehicle.routeFares.map((f) => [f.routeId, f]));
  // Roles that cannot list routes still see the overrides that exist.
  const rows = canList
    ? (routes.data ?? []).map((r) => ({ id: r.id, label: `${r.fromCity.name} → ${r.toCity.name}${r.isActive ? '' : ' (inactive)'}`, values: (overrides.get(r.id) as Record<string, number> | undefined) ?? null }))
    : vehicle.routeFares.map((f) => ({ id: f.routeId, label: `${f.from} → ${f.to}`, values: f as unknown as Record<string, number> }));
  if (canList && !routes.data) return <PageLoading label="Loading routes…" />;
  return (
    <AmountsEditor
      testId="vehicle-fare"
      rows={rows}
      fields={FARE_FIELDS}
      canEdit={canPrice}
      empty="No routes exist yet."
      onSave={async (routeId, values) => onChange(await api<AdminVehicle>(`/admin/vehicles/${vehicle.id}/fares/${routeId}`, { method: 'PUT', body: values }))}
      onRemove={async (routeId) => onChange(await api<AdminVehicle>(`/admin/vehicles/${vehicle.id}/fares/${routeId}`, { method: 'DELETE' }))}
    />
  );
}

function Calendar({ vehicleId, canManage }: { vehicleId: string; canManage: boolean }) {
  const toast = useToast();
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today(30));
  const fromIso = dayToIso(from);
  const toIso = dayToIso(to, 1);
  const valid = !!fromIso && !!toIso && toIso > fromIso;
  const q = useQuery(valid ? `admin:calendar:${vehicleId}:${fromIso}:${toIso}` : null, (signal) => api<Allocation[]>(`/admin/vehicles/${vehicleId}/calendar`, { signal, query: { from: fromIso, to: toIso } }));
  const [removing, setRemoving] = useState<Allocation | null>(null);
  const f = useFields({ startsAt: '', endsAt: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addBlock = async (e: FormEvent) => {
    e.preventDefault();
    const startsAt = ktmLocalToIso(f.v.startsAt);
    const endsAt = ktmLocalToIso(f.v.endsAt);
    const ok = f.validate({
      startsAt: () => (startsAt ? null : 'Choose when the block starts'),
      endsAt: () => (!endsAt ? 'Choose when the block ends' : startsAt && endsAt <= startsAt ? 'The block must end after it starts' : new Date(endsAt) <= new Date() ? 'The block is entirely in the past' : null),
      reason: length(3, 200, 'The reason'),
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/vehicles/${vehicleId}/blocks`, { method: 'POST', body: { startsAt, endsAt, reason: f.v.reason.trim() } });
      f.setAll({ startsAt: '', endsAt: '', reason: '' });
      toast('Block added.', 'success');
      q.reload();
    } catch (err) {
      setError(adminError(err));
    }
    setBusy(false);
  };

  const days: { key: string; date: Date; state: 'free' | 'booked' | 'blocked' }[] = [];
  if (valid && q.data) {
    const start = new Date(fromIso).getTime();
    const count = Math.min(MAX_GRID_DAYS, Math.round((new Date(toIso).getTime() - start) / DAY));
    for (let i = 0; i < count; i++) {
      const dayStart = start + i * DAY;
      const hits = q.data.filter((a) => new Date(a.startsAt).getTime() < dayStart + DAY && new Date(a.endsAt).getTime() > dayStart);
      days.push({ key: String(dayStart), date: new Date(dayStart), state: hits.some((a) => a.kind === 'BLOCK') ? 'blocked' : hits.length ? 'booked' : 'free' });
    }
  }
  const stateClass = { free: 'bg-success-tint text-success', booked: 'bg-info-tint text-primary-dark', blocked: 'bg-danger-tint text-danger' };
  const stateLabel = { free: 'free', booked: 'booked', blocked: 'blocked' };

  return (
    <Panel title="Availability" testId="vehicle-calendar">
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <DateRangePicker label="Dates" value={{ from: from, to: to }} onChange={(r) => { setFrom(r.from); setTo(r.to); }} fromTestId="calendar-from" toTestId="calendar-to" wrapClassName={FILTER_WIDE} size="sm" />
      </div>
      {!valid ? (
        <Alert tone="warn">Choose a range that ends on or after the day it starts.</Alert>
      ) : q.error ? (
        <ErrorBox error={q.error} onRetry={q.reload} title="The calendar could not be loaded" testId="calendar-error" />
      ) : !q.data ? (
        <PageLoading label="Loading calendar…" />
      ) : (
        <>
          <ul className="grid grid-cols-7 gap-1 sm:grid-cols-[repeat(14,minmax(0,1fr))]" aria-label="Day by day availability" data-testid="calendar-grid">
            {days.map((d) => {
              const p = ktmParts(d.date);
              return (
                <li key={d.key} className={cn('rounded-btn px-1 py-1.5 text-center text-xs font-semibold', stateClass[d.state])} data-state={d.state} data-testid="calendar-day">
                  <span className="block text-[10px] font-normal">{WEEKDAYS[p.weekday]}</span>
                  {p.day}/{p.month}
                  <span className="sr-only">, {stateLabel[d.state]}</span>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 flex flex-wrap gap-3 text-xs text-secondary">
            <span><span className="mr-1 inline-block size-2.5 rounded-full bg-success" aria-hidden="true" />Free</span>
            <span><span className="mr-1 inline-block size-2.5 rounded-full bg-primary" aria-hidden="true" />Booked</span>
            <span><span className="mr-1 inline-block size-2.5 rounded-full bg-danger" aria-hidden="true" />Blocked</span>
            {days.length === MAX_GRID_DAYS && <span>The grid shows the first {MAX_GRID_DAYS} days; the list below covers the whole range.</span>}
          </p>
          <div className="mt-4">
            <DataTable<Allocation>
              caption="Bookings and blocks in this period"
              testId="calendar-table"
              rows={q.data}
              rowKey={(a) => a.id}
              empty="Nothing is taking this vehicle out of availability in this period."
              columns={[
                { header: 'Kind', cell: (a) => <Badge tone={a.kind === 'BLOCK' ? 'red' : 'blue'}>{a.kind === 'BLOCK' ? 'Block' : 'Booking'}</Badge> },
                { header: 'From', cell: (a) => formatDateTime(a.startsAt), className: 'whitespace-nowrap' },
                { header: 'Until', cell: (a) => formatDateTime(a.endsAt), className: 'whitespace-nowrap' },
                {
                  header: 'Detail',
                  cell: (a) =>
                    a.booking ? (
                      <Link href={`/admin/bookings/${a.booking.id}`} className="font-semibold text-primary hover:underline">
                        {a.booking.reference} ({STATUS_LABEL[a.booking.status]})
                      </Link>
                    ) : (
                      (a.reason ?? '—')
                    ),
                },
                {
                  header: 'Actions',
                  align: 'right',
                  cell: (a) =>
                    a.kind === 'BLOCK' && canManage ? (
                      <RowAction danger onClick={() => setRemoving(a)} testId="block-remove">
                        Remove block
                      </RowAction>
                    ) : null,
                },
              ]}
            />
          </div>
        </>
      )}

      {canManage && (
        <form onSubmit={addBlock} noValidate className="mt-5 flex flex-col gap-4 border-t border-line/50 pt-4" data-testid="block-form">
          <h3 className="text-sm font-bold">Block the vehicle (maintenance, private use)</h3>
          <Grid cols={3}>
            <DateTimePicker label="Starts (Kathmandu time)" {...f.dateTime('startsAt')} required data-testid="block-start" />
            <DateTimePicker label="Ends (Kathmandu time)" {...f.dateTime('endsAt')} required data-testid="block-end" />
            <TextField label="Reason" {...f.text('reason')} required maxLength={200} data-testid="block-reason" />
          </Grid>
          {error && <Alert testId="block-error">{error}</Alert>}
          <div>
            <Button type="submit" size="sm" loading={busy} data-testid="block-add">
              Add block
            </Button>
          </div>
        </form>
      )}

      {removing && (
        <ConfirmDialog
          title="Remove this block?"
          confirmLabel="Remove block"
          danger
          testId="block-remove"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api(`/admin/vehicles/${vehicleId}/blocks/${removing.id}`, { method: 'DELETE' });
            toast('Block removed.', 'success');
            q.reload();
          }}
        >
          The vehicle becomes bookable again from {formatDateTime(removing.startsAt)} to {formatDateTime(removing.endsAt)}.
        </ConfirmDialog>
      )}
    </Panel>
  );
}

function Detail({ id }: { id: string }) {
  const { can } = useAdmin();
  const toast = useToast();
  const canManage = can('vehicles.manage');
  const q = useQuery(`admin:vehicle:${id}`, (signal) => api<AdminVehicle>(`/admin/vehicles/${id}`, { signal }));
  const [toggling, setToggling] = useState(false);
  const v = q.data;
  if (q.error) return <ErrorBox error={q.error} onRetry={q.reload} title="This vehicle could not be loaded" testId="vehicle-error" />;
  if (!v) return <PageLoading label="Loading vehicle…" />;
  const active = v.status === 'ACTIVE';

  return (
    <div className="flex flex-col gap-5" data-testid="vehicle-detail" data-status={v.status}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-lg font-extrabold">{v.name}</span>
        <span className="text-sm text-secondary">{v.plateNumber}</span>
        <Badge tone={vehicleTone(v.status)}>
          <span data-testid="vehicle-status-badge">{titleCase(v.status)}</span>
        </Badge>
        {canManage && (
          <Button size="sm" variant={active ? 'outline' : 'primary'} onClick={() => setToggling(true)} data-testid={active ? 'vehicle-deactivate' : 'vehicle-activate'}>
            {active ? 'Deactivate' : 'Activate'}
          </Button>
        )}
      </div>

      <Panel title="Details">
        {canManage ? (
          // Remounted after each save so the form starts again from what the server now holds.
          <VehicleForm
            key={JSON.stringify(v)}
            vehicle={v}
            onSaved={(next) => {
              q.mutate(next);
              toast('Vehicle saved.', 'success');
            }}
          />
        ) : (
          <dl className="grid grid-cols-1 gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
            {(
              [
                ['Category', v.vehicleType.name],
                ['Supplier', v.supplier.name],
                ['Engine', titleCase(v.engine)],
                ['Gearbox', titleCase(v.gear)],
                ['Seats', v.seats],
                ['Year', v.year],
                ['Colour', v.color ?? '—'],
                ['Offered', [v.withDriver && 'With driver', v.selfDrive && 'Self-drive'].filter(Boolean).join(', ')],
                ['Features', v.features.join(', ') || '—'],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 border-b border-line/30 py-1.5">
                <dt className="text-secondary">{label}</dt>
                <dd className="text-right font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </Panel>

      <Photos vehicle={v} canManage={canManage} onChange={q.reload} />

      <VehicleDocuments vehicleId={v.id} canManage={canManage} canReview={can('verification.review')} />

      {(can('pricing.manage') || v.routeFares.length > 0) && (
        <Panel title="Fares for this vehicle on a route" testId="vehicle-fares">
          <p className="mb-2 text-sm text-secondary">A fare set here replaces the category fare for this vehicle on that route.</p>
          <FareOverrides vehicle={v} onChange={q.mutate} />
        </Panel>
      )}

      <Calendar vehicleId={v.id} canManage={canManage} />

      {toggling && (
        <ConfirmDialog
          title={active ? 'Take this vehicle off sale?' : 'List this vehicle for booking?'}
          confirmLabel={active ? 'Deactivate' : 'Activate'}
          danger={active}
          testId="vehicle-toggle"
          onClose={() => setToggling(false)}
          onConfirm={async () => {
            q.mutate(await api<AdminVehicle>(`/admin/vehicles/${v.id}`, { method: 'PATCH', body: { status: active ? 'INACTIVE' : 'ACTIVE' } }));
            toast(active ? 'Vehicle deactivated.' : 'Vehicle activated.', 'success');
          }}
        >
          {active ? 'It will no longer appear in search. Existing bookings are not affected.' : 'It will appear in search results wherever a fare applies.'}
        </ConfirmDialog>
      )}
    </div>
  );
}

export default function VehiclePage() {
  const { id } = useParams<{ id: string }>();
  return (
    <>
      <PageHeader title="Vehicle" back={{ href: '/admin/fleet/vehicles', label: 'All vehicles' }} />
      <Require permission="vehicles.view">
        <Detail id={id} />
      </Require>
    </>
  );
}
