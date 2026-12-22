'use client';

import { useState } from 'react';
import { Actions, ConfirmDialog, Dialog, FilterSelect, FormDialog, Grid, PagedTable, PageHeader, RowAction, Toolbar, useFields, usePaged } from '@/components/admin/kit';
import { ActiveBadge, AmountsEditor, FARE_FIELDS, useAllCities, useAllVehicleTypes } from '@/components/admin/parts';
import { Require, useAdmin } from '@/components/admin/session';
import type { AdminRoute } from '@/components/admin/types';
import { integer, required } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Select } from '@/components/ui/field';
import { PageLoading } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { formatMoney } from '@/lib/money';

function RouteDialog({ route, onSaved, onClose }: { route: AdminRoute | null; onSaved: () => void; onClose: () => void }) {
  const cities = useAllCities();
  const f = useFields({
    fromCityId: route?.fromCityId ?? '',
    toCityId: route?.toCityId ?? '',
    distanceKm: route ? String(route.distanceKm) : '',
    durationMin: route ? String(route.durationMin) : '',
    bothDirections: true,
    isActive: route?.isActive ?? true,
  });
  const submit = async () => {
    const ok = f.validate({
      fromCityId: route ? null : required('From'),
      toCityId: route ? null : (v) => required('To')(v) ?? (v === f.v.fromCityId ? 'A route must connect two different cities' : null),
      distanceKm: integer(1, 5000, 'Distance'),
      durationMin: integer(1, 10_000, 'Duration'),
    });
    if (!ok) return false;
    const numbers = { distanceKm: Number(f.v.distanceKm), durationMin: Number(f.v.durationMin) };
    if (route) await api(`/admin/routes/${route.id}`, { method: 'PATCH', body: { ...numbers, isActive: f.v.isActive } });
    else await api('/admin/routes', { method: 'POST', body: { fromCityId: f.v.fromCityId, toCityId: f.v.toCityId, ...numbers, bothDirections: f.v.bothDirections } });
    onSaved();
  };
  const options = (cities.data ?? []).map((c) => (
    <option key={c.id} value={c.id}>
      {c.name}
      {c.isActive ? '' : ' (inactive)'}
    </option>
  ));
  return (
    <FormDialog title={route ? `Edit ${route.fromCity.name} → ${route.toCity.name}` : 'Add a route'} submitLabel={route ? 'Save changes' : 'Add route'} onSubmit={submit} onClose={onClose} testId="route">
      <Grid>
        {!route && (
          <>
            <Select label="From city" {...f.text('fromCityId')} placeholder="Choose a city" data-testid="route-from">
              {options}
            </Select>
            <Select label="To city" {...f.text('toCityId')} placeholder="Choose a city" data-testid="route-to">
              {options}
            </Select>
          </>
        )}
        <Input label="Distance (km)" {...f.text('distanceKm')} required inputMode="numeric" hint="1 to 5000" data-testid="route-distance" />
        <Input label="Driving time (minutes)" {...f.text('durationMin')} required inputMode="numeric" hint="1 to 10000" data-testid="route-duration" />
      </Grid>
      {route ? <Checkbox label="Active (offered to customers)" {...f.check('isActive')} data-testid="route-active" /> : <Checkbox label="Also create the return direction" {...f.check('bothDirections')} data-testid="route-both" />}
    </FormDialog>
  );
}

function FaresDialog({ route, onChanged, onClose }: { route: AdminRoute; onChanged: () => void; onClose: () => void }) {
  const { can } = useAdmin();
  const types = useAllVehicleTypes();
  const set = new Map(route.fares.map((x) => [x.vehicleTypeId, x]));
  return (
    <Dialog onClose={onClose} title={`Fares: ${route.fromCity.name} → ${route.toCity.name}`} size="lg" testId="route-fares-dialog">
      {!types.data ? (
        <PageLoading />
      ) : (
        <AmountsEditor
          testId="route-fare"
          fields={FARE_FIELDS}
          canEdit={can('pricing.manage')}
          rows={types.data.map((t) => ({ id: t.id, label: `${t.name}${t.isActive ? '' : ' (inactive)'}`, values: (set.get(t.id) as Record<string, number> | undefined) ?? null }))}
          empty="Add a vehicle category first."
          onSave={async (typeId, values) => {
            await api(`/admin/routes/${route.id}/fares/${typeId}`, { method: 'PUT', body: values });
            onChanged();
          }}
          onRemove={async (typeId) => {
            await api(`/admin/routes/${route.id}/fares/${typeId}`, { method: 'DELETE' });
            onChanged();
          }}
        />
      )}
    </Dialog>
  );
}

function Routes() {
  const toast = useToast();
  const cities = useAllCities();
  const [fromCityId, setFrom] = useState('');
  const [toCityId, setTo] = useState('');
  const [isActive, setIsActive] = useState('');
  const query = usePaged<AdminRoute>('/admin/routes', { fromCityId, toCityId, isActive });
  const [editing, setEditing] = useState<AdminRoute | 'new' | null>(null);
  const [faresFor, setFaresFor] = useState<string | null>(null);
  const [toggling, setToggling] = useState<AdminRoute | null>(null);
  const cityOptions = (cities.data ?? []).map((c) => ({ value: c.id, label: c.name }));
  const faresRoute = faresFor ? query.data?.items.find((r) => r.id === faresFor) : undefined;

  return (
    <>
      <PageHeader title="Routes & fares" description="City-to-city routes and the fare for each vehicle category.">
        <Button size="sm" onClick={() => setEditing('new')} data-testid="route-create">
          Add route
        </Button>
      </PageHeader>
      <Toolbar>
        <FilterSelect label="From" value={fromCityId} onChange={setFrom} options={cityOptions} testId="routes-from" />
        <FilterSelect label="To" value={toCityId} onChange={setTo} options={cityOptions} testId="routes-to" />
        <FilterSelect label="Status" value={isActive} onChange={setIsActive} options={[{ value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive' }]} testId="routes-active" />
      </Toolbar>
      <PagedTable<AdminRoute>
        query={query}
        caption="Routes"
        testId="routes-table"
        rowKey={(r) => r.id}
        empty="No routes match."
        minWidth={760}
        columns={[
          { header: 'Route', cell: (r) => <span className="font-semibold">{r.fromCity.name} → {r.toCity.name}</span> },
          { header: 'Distance', align: 'right', cell: (r) => `${r.distanceKm} km` },
          { header: 'Driving time', align: 'right', cell: (r) => `${Math.floor(r.durationMin / 60)} h ${r.durationMin % 60} min` },
          {
            header: 'Fares (one way)',
            cell: (r) =>
              r.fares.length ? (
                <ul className="text-xs">
                  {r.fares.map((x) => (
                    <li key={x.vehicleTypeId}>
                      {x.vehicleType.name}: {formatMoney(x.oneWayPaisa)}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-xs text-warn">No fares: not bookable</span>
              ),
          },
          { header: 'Status', cell: (r) => <ActiveBadge active={r.isActive} /> },
          {
            header: 'Actions',
            align: 'right',
            cell: (r) => (
              <Actions>
                <RowAction onClick={() => setFaresFor(r.id)} testId="route-fares">
                  Fares
                </RowAction>
                <RowAction onClick={() => setEditing(r)} testId="route-edit">
                  Edit
                </RowAction>
                <RowAction danger={r.isActive} onClick={() => setToggling(r)} testId="route-toggle">
                  {r.isActive ? 'Deactivate' : 'Activate'}
                </RowAction>
              </Actions>
            ),
          },
        ]}
      />
      {editing && (
        <RouteDialog
          route={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            toast('Route saved.', 'success');
            query.reload();
          }}
        />
      )}
      {faresRoute && <FaresDialog route={faresRoute} onChanged={query.reload} onClose={() => setFaresFor(null)} />}
      {toggling && (
        <ConfirmDialog
          title={`${toggling.isActive ? 'Deactivate' : 'Activate'} ${toggling.fromCity.name} → ${toggling.toCity.name}?`}
          confirmLabel={toggling.isActive ? 'Deactivate' : 'Activate'}
          danger={toggling.isActive}
          testId="route-toggle"
          onClose={() => setToggling(null)}
          onConfirm={async () => {
            await api(`/admin/routes/${toggling.id}`, { method: 'PATCH', body: { isActive: !toggling.isActive } });
            toast('Route updated.', 'success');
            query.reload();
          }}
        >
          {toggling.isActive ? 'Customers will no longer find vehicles on this route.' : 'The route is offered to customers again.'}
        </ConfirmDialog>
      )}
    </>
  );
}

export default function RoutesPage() {
  return (
    <Require permission="catalog.manage">
      <Routes />
    </Require>
  );
}
