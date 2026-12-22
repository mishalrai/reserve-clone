'use client';

import { useState } from 'react';
import { Actions, ConfirmDialog, FormDialog, Grid, PagedTable, PageHeader, RowAction, SearchBox, Toolbar, useFields, usePaged, FILTER, withAll } from '@/components/admin/kit';
import { ActiveBadge, useAllCities } from '@/components/admin/parts';
import { Require, useAdmin } from '@/components/admin/session';
import type { AdminLocation } from '@/components/admin/types';
import { decimal, length, money, optional, required, rupeesText, titleCase, toPaisa } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Checkbox, MoneyField, NumberField, Select, TextField } from '@/components/ui/controls';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { formatMoney } from '@/lib/money';

const TYPES = ['CITY', 'AIRPORT', 'HOTEL', 'LANDMARK'] as const;

function LocationDialog({ location, onSaved, onClose }: { location: AdminLocation | null; onSaved: () => void; onClose: () => void }) {
  const { can } = useAdmin();
  const pricing = can('pricing.manage');
  const cities = useAllCities();
  const f = useFields({
    name: location?.name ?? '',
    district: location?.district ?? '',
    type: location?.type ?? 'CITY',
    cityId: location?.cityId ?? '',
    lat: location?.lat != null ? String(location.lat) : '',
    lng: location?.lng != null ? String(location.lng) : '',
    pickupCharge: rupeesText(location?.pickupChargePaisa ?? 0),
    isPopular: location?.isPopular ?? false,
    isActive: location?.isActive ?? true,
  });
  const isCity = f.v.type === 'CITY';
  const submit = async () => {
    const ok = f.validate({
      name: length(2, 80, 'Name'),
      district: length(2, 60, 'District'),
      cityId: isCity ? null : required('City'),
      lat: optional(decimal(-90, 90, 'Latitude')),
      lng: optional(decimal(-180, 180, 'Longitude')),
      pickupCharge: money(0, 'The pickup charge'),
    });
    if (!ok) return false;
    const charge = toPaisa(f.v.pickupCharge)!;
    const chargeChanged = charge !== (location?.pickupChargePaisa ?? 0);
    const base = {
      name: f.v.name.trim(),
      district: f.v.district.trim(),
      isPopular: f.v.isPopular,
      // The charge is a price: it is sent only when it changes, so other roles can still edit the rest.
      ...(chargeChanged ? { pickupChargePaisa: charge } : {}),
    };
    if (location) {
      await api(`/admin/locations/${location.id}`, {
        method: 'PATCH',
        body: {
          ...base,
          ...(!isCity && f.v.cityId !== location.cityId ? { cityId: f.v.cityId } : {}),
          lat: f.v.lat.trim() ? Number(f.v.lat) : null,
          lng: f.v.lng.trim() ? Number(f.v.lng) : null,
          isActive: f.v.isActive,
        },
      });
    } else {
      await api('/admin/locations', {
        method: 'POST',
        body: { ...base, type: f.v.type, ...(isCity ? {} : { cityId: f.v.cityId }), ...(f.v.lat.trim() ? { lat: Number(f.v.lat) } : {}), ...(f.v.lng.trim() ? { lng: Number(f.v.lng) } : {}) },
      });
    }
    onSaved();
  };
  return (
    <FormDialog title={location ? `Edit ${location.name}` : 'Add a location'} submitLabel={location ? 'Save changes' : 'Add location'} onSubmit={submit} onClose={onClose} testId="location">
      <Grid>
        <TextField label="Name" {...f.text('name')} required maxLength={80} data-testid="location-name" />
        <TextField label="District" {...f.text('district')} required maxLength={60} data-testid="location-district" />
        <Select label="Type" {...f.pick('type')} options={TYPES.map((t) => ({ value: t, label: titleCase(t) }))} disabled={!!location} hint={location ? 'The type cannot change after creation.' : undefined} data-testid="location-type" />
        {!isCity && (
          <Select label="Belongs to city" {...f.pick('cityId')} options={(cities.data ?? []).map((c) => ({ value: c.id, label: c.name }))} placeholder="Choose a city" data-testid="location-city" />
        )}
        <NumberField label="Latitude" {...f.text('lat')} decimal hint="-90 to 90, optional" data-testid="location-lat" />
        <NumberField label="Longitude" {...f.text('lng')} decimal hint="-180 to 180, optional" data-testid="location-lng" />
        <MoneyField label="Pickup charge" {...f.text('pickupCharge')} disabled={!pricing} hint={pricing ? 'Added to a fare when the trip starts or ends here.' : 'Only roles with pricing rights can change charges.'} data-testid="location-charge" />
      </Grid>
      <Checkbox label="Show among popular places" {...f.check('isPopular')} data-testid="location-popular" />
      {location && <Checkbox label="Active (offered to customers)" {...f.check('isActive')} data-testid="location-active" />}
    </FormDialog>
  );
}

function Locations() {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [isActive, setIsActive] = useState('');
  const query = usePaged<AdminLocation>('/admin/locations', { search, type, isActive });
  const [editing, setEditing] = useState<AdminLocation | 'new' | null>(null);
  const [deactivating, setDeactivating] = useState<AdminLocation | null>(null);

  return (
    <>
      <PageHeader title="Locations" description="Cities, and the airports, hotels and landmarks inside them.">
        <Button size="sm" onClick={() => setEditing('new')} data-testid="location-create">
          Add location
        </Button>
      </PageHeader>
      <Toolbar>
        <SearchBox label="Search" placeholder="Name or district" onSearch={setSearch} testId="locations-search" />
        <Select label="Type" value={type} onChange={setType} options={withAll(TYPES.map((t) => ({ value: t, label: titleCase(t) })))} wrapClassName={FILTER} data-testid="locations-type" />
        <Select label="Status" value={isActive} onChange={setIsActive} options={withAll([{ value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive' }])} wrapClassName={FILTER} data-testid="locations-active" />
      </Toolbar>
      <PagedTable<AdminLocation>
        query={query}
        caption="Locations"
        testId="locations-table"
        rowKey={(l) => l.id}
        empty="No locations match."
        columns={[
          { header: 'Name', cell: (l) => <span className="font-semibold">{l.name}</span> },
          { header: 'Type', cell: (l) => titleCase(l.type) },
          { header: 'City', cell: (l) => l.city?.name ?? '—' },
          { header: 'District', cell: (l) => l.district },
          { header: 'Pickup charge', align: 'right', cell: (l) => (l.pickupChargePaisa ? formatMoney(l.pickupChargePaisa) : '—') },
          { header: 'Popular', cell: (l) => (l.isPopular ? 'Yes' : 'No') },
          { header: 'Status', cell: (l) => <ActiveBadge active={l.isActive} /> },
          {
            header: 'Actions',
            align: 'right',
            cell: (l) => (
              <Actions>
                <RowAction onClick={() => setEditing(l)} testId="location-edit">
                  Edit
                </RowAction>
                {l.isActive && (
                  <RowAction danger onClick={() => setDeactivating(l)} testId="location-deactivate">
                    Deactivate
                  </RowAction>
                )}
              </Actions>
            ),
          },
        ]}
      />
      {editing && (
        <LocationDialog
          location={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            toast('Location saved.', 'success');
            query.reload();
          }}
        />
      )}
      {deactivating && (
        <ConfirmDialog
          title={`Deactivate ${deactivating.name}?`}
          confirmLabel="Deactivate"
          danger
          testId="location-deactivate"
          onClose={() => setDeactivating(null)}
          onConfirm={async () => {
            await api(`/admin/locations/${deactivating.id}/deactivate`, { method: 'POST' });
            toast('Location deactivated.', 'success');
            query.reload();
          }}
        >
          Customers will no longer be able to choose it. Existing bookings keep it.
        </ConfirmDialog>
      )}
    </>
  );
}

export default function LocationsPage() {
  return (
    <Require permission="catalog.manage">
      <Locations />
    </Require>
  );
}
