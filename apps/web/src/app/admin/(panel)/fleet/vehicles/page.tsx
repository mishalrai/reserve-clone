'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { PagedTable, PageHeader, SearchBox, Toolbar, usePaged, FILTER, withAll } from '@/components/admin/kit';
import { useSuppliers, useVehicleTypes } from '@/components/admin/parts';
import { Require, useAdmin } from '@/components/admin/session';
import type { AdminVehicle, VehicleStatus } from '@/components/admin/types';
import { titleCase, vehicleTone } from '@/components/admin/util';
import { Select } from '@/components/ui/controls';
import { LinkButton } from '@/components/ui/button';
import { Badge } from '@/components/ui/misc';
import { formatMoney } from '@/lib/money';

const STATUSES: VehicleStatus[] = ['ACTIVE', 'INACTIVE', 'DRAFT', 'PENDING_REVIEW', 'REJECTED'];

function Vehicles() {
  const params = useSearchParams();
  const initial = params.get('status') ?? '';
  const [status, setStatus] = useState(STATUSES.includes(initial as VehicleStatus) ? initial : '');
  const [search, setSearch] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [vehicleTypeId, setVehicleTypeId] = useState('');
  const suppliers = useSuppliers();
  const types = useVehicleTypes();
  const query = usePaged<AdminVehicle>('/admin/vehicles', { search, status, supplierId, vehicleTypeId });

  return (
    <>
      <Toolbar>
        <SearchBox label="Search" placeholder="Name or plate number" onSearch={setSearch} testId="vehicles-search" />
        <Select label="Status" value={status} onChange={setStatus} options={withAll(STATUSES.map((s) => ({ value: s, label: titleCase(s) })))} wrapClassName={FILTER} data-testid="vehicles-status" />
        <Select label="Supplier" value={supplierId} onChange={setSupplierId} options={withAll((suppliers.data ?? []).map((s) => ({ value: s.id, label: s.name })))} wrapClassName={FILTER} data-testid="vehicles-supplier" />
        <Select label="Category" value={vehicleTypeId} onChange={setVehicleTypeId} options={withAll((types.data ?? []).map((t) => ({ value: t.id, label: t.name })))} wrapClassName={FILTER} data-testid="vehicles-type" />
      </Toolbar>
      <PagedTable<AdminVehicle>
        query={query}
        caption="Vehicles"
        testId="vehicles-table"
        rowKey={(v) => v.id}
        empty="No vehicles match these filters."
        minWidth={820}
        columns={[
          {
            header: 'Vehicle',
            cell: (v) => (
              <Link href={`/admin/fleet/vehicles/${v.id}`} className="font-bold text-primary hover:underline" data-testid="vehicle-link">
                {v.name}
              </Link>
            ),
          },
          { header: 'Plate', cell: (v) => v.plateNumber, className: 'whitespace-nowrap' },
          { header: 'Status', cell: (v) => <Badge tone={vehicleTone(v.status)}>{titleCase(v.status)}</Badge> },
          { header: 'Category', cell: (v) => v.vehicleType.name },
          { header: 'Supplier', cell: (v) => v.supplier.name },
          { header: 'Seats', align: 'right', cell: (v) => v.seats },
          { header: 'Offered', cell: (v) => [v.withDriver && 'With driver', v.selfDrive && 'Self-drive'].filter(Boolean).join(', ') || '—' },
          { header: 'Self-drive / day', align: 'right', cell: (v) => (v.selfDriveDailyPaisa ? formatMoney(v.selfDriveDailyPaisa) : '—') },
          { header: 'Discount', align: 'right', cell: (v) => (v.discountBps ? `${v.discountBps / 100}%` : '—') },
          { header: 'Photos', align: 'right', cell: (v) => v.images.length },
        ]}
      />
    </>
  );
}

function Header() {
  const { can } = useAdmin();
  return (
    <PageHeader title="Vehicles">
      {can('vehicles.manage') && (
        <LinkButton href="/admin/fleet/vehicles/new" size="sm" data-testid="vehicle-create">
          Add vehicle
        </LinkButton>
      )}
    </PageHeader>
  );
}

export default function VehiclesPage() {
  return (
    <>
      <Header />
      <Require permission="vehicles.view">
        <Vehicles />
      </Require>
    </>
  );
}
