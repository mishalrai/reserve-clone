'use client';

import { useState } from 'react';
import { ConfirmDialog, FilterSelect, FormDialog, Grid, PagedTable, PageHeader, RowAction, Toolbar, useFields, usePaged } from '@/components/admin/kit';
import { Require, useAdmin } from '@/components/admin/session';
import type { AdminHotDeal, AdminLocation, AdminVehicle } from '@/components/admin/types';
import { ktmLocalToIso, money, required, titleCase, toPaisa } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/field';
import { Badge } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useQuery } from '@/lib/hooks';
import { formatMoney } from '@/lib/money';
import { DAY, formatDateTime } from '@/lib/time';
import type { Paged } from '@/lib/types';

function DealDialog({ onSaved, onClose }: { onSaved: () => void; onClose: () => void }) {
  const vehicles = useQuery('lookup:active-vehicles', (signal) => api<Paged<AdminVehicle>>('/admin/vehicles', { signal, query: { status: 'ACTIVE', pageSize: 100 } }).then((r) => r.items));
  const places = useQuery('lookup:active-locations', (signal) => api<Paged<AdminLocation>>('/admin/locations', { signal, query: { isActive: true, pageSize: 100 } }).then((r) => r.items));
  const f = useFields({ vehicleId: '', fromLocationId: '', toLocationId: '', availableFrom: '', availableUntil: '', price: '' });
  const submit = async () => {
    const from = ktmLocalToIso(f.v.availableFrom);
    const until = ktmLocalToIso(f.v.availableUntil);
    const ok = f.validate({
      vehicleId: required('Vehicle'),
      fromLocationId: required('From'),
      toLocationId: (v) => required('To')(v) ?? (v === f.v.fromLocationId ? 'A deal must run between two different locations' : null),
      availableFrom: () => (!from ? 'Choose when the deal opens' : new Date(from) <= new Date() ? 'The deal must start in the future' : null),
      availableUntil: () => (!until ? 'Choose when the deal closes' : from && until <= from ? 'The deal must end after it starts' : from && new Date(until).getTime() - new Date(from).getTime() > DAY ? 'A deal can be open for at most 24 hours' : null),
      price: money(1, 'The price'),
    });
    if (!ok) return false;
    await api('/admin/hot-deals', { method: 'POST', body: { vehicleId: f.v.vehicleId, fromLocationId: f.v.fromLocationId, toLocationId: f.v.toLocationId, availableFrom: from, availableUntil: until, pricePaisa: toPaisa(f.v.price) } });
    onSaved();
  };
  const placeOptions = (places.data ?? []).map((l) => (
    <option key={l.id} value={l.id}>
      {l.name}
      {l.city ? `, ${l.city.name}` : ''}
    </option>
  ));
  return (
    <FormDialog title="Add a hot deal" submitLabel="Create deal" onSubmit={submit} onClose={onClose} testId="deal">
      <p className="text-sm text-secondary">A one-off, fixed-price trip for a vehicle that would otherwise travel empty.</p>
      <Select label="Vehicle" {...f.text('vehicleId')} placeholder={vehicles.data ? 'Choose an active vehicle' : 'Loading…'} data-testid="deal-vehicle">
        {(vehicles.data ?? []).map((v) => (
          <option key={v.id} value={v.id}>
            {v.name} ({v.plateNumber})
          </option>
        ))}
      </Select>
      <Grid>
        <Select label="From" {...f.text('fromLocationId')} placeholder="Choose a location" data-testid="deal-from">
          {placeOptions}
        </Select>
        <Select label="To" {...f.text('toLocationId')} placeholder="Choose a location" data-testid="deal-to">
          {placeOptions}
        </Select>
        <Input label="Opens (Kathmandu time)" type="datetime-local" {...f.text('availableFrom')} required data-testid="deal-opens" />
        <Input label="Closes (Kathmandu time)" type="datetime-local" {...f.text('availableUntil')} required hint="At most 24 hours after it opens" data-testid="deal-closes" />
        <Input label="Price (Rs.)" {...f.text('price')} required inputMode="decimal" data-testid="deal-price" />
      </Grid>
    </FormDialog>
  );
}

function HotDeals() {
  const { can } = useAdmin();
  const toast = useToast();
  const [status, setStatus] = useState('');
  const query = usePaged<AdminHotDeal>('/admin/hot-deals', { status });
  const [creating, setCreating] = useState(false);
  const [cancelling, setCancelling] = useState<AdminHotDeal | null>(null);
  return (
    <>
      <PageHeader title="Hot deals">
        {can('pricing.manage') && (
          <Button size="sm" onClick={() => setCreating(true)} data-testid="deal-create">
            Add deal
          </Button>
        )}
      </PageHeader>
      <Toolbar>
        <FilterSelect label="Status" value={status} onChange={setStatus} options={['ACTIVE', 'BOOKED', 'CANCELLED'].map((s) => ({ value: s, label: titleCase(s) }))} testId="deals-status" />
      </Toolbar>
      <PagedTable<AdminHotDeal>
        query={query}
        caption="Hot deals"
        testId="deals-table"
        rowKey={(d) => d.id}
        empty="No hot deals."
        minWidth={760}
        columns={[
          { header: 'Route', cell: (d) => <span className="font-semibold">{d.from ?? '—'} → {d.to ?? '—'}</span> },
          { header: 'Vehicle', cell: (d) => `${d.vehicle.name} (${d.vehicle.plateNumber})` },
          { header: 'Opens', cell: (d) => formatDateTime(d.availableFrom), className: 'whitespace-nowrap' },
          { header: 'Closes', cell: (d) => formatDateTime(d.availableUntil), className: 'whitespace-nowrap' },
          { header: 'Price', align: 'right', cell: (d) => formatMoney(d.pricePaisa) },
          { header: 'Status', cell: (d) => <Badge tone={d.status === 'BOOKED' ? 'green' : d.status === 'CANCELLED' ? 'red' : d.isPast ? 'neutral' : 'blue'}>{d.status === 'ACTIVE' && d.isPast ? 'Ended' : titleCase(d.status)}</Badge> },
          {
            header: 'Actions',
            align: 'right',
            cell: (d) =>
              d.status === 'ACTIVE' ? (
                <RowAction danger onClick={() => setCancelling(d)} testId="deal-cancel">
                  Cancel deal
                </RowAction>
              ) : null,
          },
        ]}
      />
      {creating && (
        <DealDialog
          onClose={() => setCreating(false)}
          onSaved={() => {
            toast('Hot deal created.', 'success');
            query.reload();
          }}
        />
      )}
      {cancelling && (
        <ConfirmDialog
          title="Cancel this deal?"
          confirmLabel="Cancel deal"
          cancelLabel="Keep deal"
          danger
          testId="deal-cancel"
          onClose={() => setCancelling(null)}
          onConfirm={async () => {
            await api(`/admin/hot-deals/${cancelling.id}/cancel`, { method: 'POST' });
            toast('Deal cancelled.', 'success');
            query.reload();
          }}
        >
          {cancelling.from} → {cancelling.to} for {formatMoney(cancelling.pricePaisa)} is withdrawn. A deal that has been booked cannot be cancelled.
        </ConfirmDialog>
      )}
    </>
  );
}

export default function HotDealsPage() {
  return (
    <Require permission="catalog.manage">
      <HotDeals />
    </Require>
  );
}
