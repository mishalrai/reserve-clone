'use client';

import { useState } from 'react';
import { Actions, ConfirmDialog, FormDialog, Grid, PagedTable, PageHeader, RowAction, SearchBox, Toolbar, useFields, usePaged } from '@/components/admin/kit';
import { ActiveBadge, useSuppliers } from '@/components/admin/parts';
import { Require } from '@/components/admin/session';
import type { Driver } from '@/components/admin/types';
import { dateOnly, length, pattern, phone } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/field';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';

function DriverDialog({ driver, onSaved, onClose }: { driver: Driver | null; onSaved: () => void; onClose: () => void }) {
  const suppliers = useSuppliers();
  const f = useFields({
    fullName: driver?.fullName ?? '',
    phone: driver?.phone ?? '',
    licenseNumber: driver?.licenseNumber ?? '',
    licenseExpiresOn: dateOnly(driver?.licenseExpiresOn),
    supplierId: driver?.supplierId ?? '',
  });
  const submit = async () => {
    const ok = f.validate({
      fullName: length(2, 80, 'Name'),
      phone,
      licenseNumber: pattern(/^[A-Za-z0-9 /-]{3,40}$/, 'Licence number must be 3 to 40 letters, digits, spaces, slashes or dashes'),
    });
    if (!ok) return false;
    const body = {
      fullName: f.v.fullName.trim(),
      phone: f.v.phone.trim(),
      licenseNumber: f.v.licenseNumber.trim(),
      // When editing, an emptied field is sent as null so the stored value is removed; a new driver simply leaves it out.
      ...(f.v.licenseExpiresOn ? { licenseExpiresOn: f.v.licenseExpiresOn } : driver ? { licenseExpiresOn: null } : {}),
      ...(f.v.supplierId ? { supplierId: f.v.supplierId } : driver ? { supplierId: null } : {}),
    };
    await api(driver ? `/admin/drivers/${driver.id}` : '/admin/drivers', { method: driver ? 'PATCH' : 'POST', body });
    onSaved();
  };
  return (
    <FormDialog title={driver ? `Edit ${driver.fullName}` : 'Add a driver'} submitLabel={driver ? 'Save changes' : 'Add driver'} onSubmit={submit} onClose={onClose} testId="driver">
      <Grid>
        <Input label="Full name" {...f.text('fullName')} required maxLength={80} data-testid="driver-name" />
        <Input label="Phone" {...f.text('phone')} required hint="International format, e.g. +9779800000000" data-testid="driver-phone" />
        <Input label="Licence number" {...f.text('licenseNumber')} required maxLength={40} data-testid="driver-licence" />
        <Input label="Licence expires on" type="date" {...f.text('licenseExpiresOn')} data-testid="driver-licence-expiry" />
        <Select label="Supplier" {...f.text('supplierId')} placeholder="No supplier" data-testid="driver-supplier">
          {(suppliers.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </Grid>
    </FormDialog>
  );
}

function Drivers() {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const query = usePaged<Driver>('/admin/drivers', { search });
  const [editing, setEditing] = useState<Driver | 'new' | null>(null);
  const [toggling, setToggling] = useState<Driver | null>(null);

  return (
    <>
      <PageHeader title="Drivers" description="Drivers are records assigned to bookings. They have no login of their own.">
        <Button size="sm" onClick={() => setEditing('new')} data-testid="driver-create">
          Add driver
        </Button>
      </PageHeader>
      <Toolbar>
        <SearchBox label="Search" placeholder="Name, phone or licence number" onSearch={setSearch} testId="drivers-search" />
      </Toolbar>
      <PagedTable<Driver>
        query={query}
        caption="Drivers"
        testId="drivers-table"
        rowKey={(d) => d.id}
        empty="No drivers match."
        columns={[
          { header: 'Driver', cell: (d) => <span className="font-semibold">{d.fullName}</span> },
          { header: 'Phone', cell: (d) => d.phone },
          { header: 'Licence', cell: (d) => d.licenseNumber },
          { header: 'Licence expires', cell: (d) => dateOnly(d.licenseExpiresOn) || '—', className: 'whitespace-nowrap' },
          { header: 'Supplier', cell: (d) => d.supplier?.name ?? '—' },
          { header: 'Status', cell: (d) => <ActiveBadge active={d.status === 'ACTIVE'} /> },
          {
            header: 'Actions',
            align: 'right',
            cell: (d) => (
              <Actions>
                <RowAction onClick={() => setEditing(d)} testId="driver-edit">
                  Edit
                </RowAction>
                <RowAction danger={d.status === 'ACTIVE'} onClick={() => setToggling(d)} testId="driver-toggle">
                  {d.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                </RowAction>
              </Actions>
            ),
          },
        ]}
      />
      {editing && (
        <DriverDialog
          driver={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            toast('Driver saved.', 'success');
            query.reload();
          }}
        />
      )}
      {toggling && (
        <ConfirmDialog
          title={toggling.status === 'ACTIVE' ? `Deactivate ${toggling.fullName}?` : `Activate ${toggling.fullName}?`}
          confirmLabel={toggling.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
          danger={toggling.status === 'ACTIVE'}
          testId="driver-toggle"
          onClose={() => setToggling(null)}
          onConfirm={async () => {
            await api(`/admin/drivers/${toggling.id}`, { method: 'PATCH', body: { status: toggling.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' } });
            toast('Driver updated.', 'success');
            query.reload();
          }}
        >
          {toggling.status === 'ACTIVE' ? 'An inactive driver cannot be assigned to new bookings.' : 'The driver can be assigned to bookings again.'}
        </ConfirmDialog>
      )}
    </>
  );
}

export default function DriversPage() {
  return (
    <Require permission="drivers.manage">
      <Drivers />
    </Require>
  );
}
