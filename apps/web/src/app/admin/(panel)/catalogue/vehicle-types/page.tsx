'use client';

import { useState } from 'react';
import { Actions, ConfirmDialog, FormDialog, Grid, PagedTable, PageHeader, RowAction, useFields, usePaged } from '@/components/admin/kit';
import { ActiveBadge } from '@/components/admin/parts';
import { Require, useAdmin } from '@/components/admin/session';
import type { AdminVehicleType } from '@/components/admin/types';
import { integer, length, money, rupeesText, toPaisa } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/field';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { formatMoney } from '@/lib/money';

function TypeDialog({ type, onSaved, onClose }: { type: AdminVehicleType | null; onSaved: () => void; onClose: () => void }) {
  const { can } = useAdmin();
  const pricing = can('pricing.manage');
  const f = useFields({
    name: type?.name ?? '',
    seatMin: type ? String(type.seatMin) : '',
    seatMax: type ? String(type.seatMax) : '',
    daily: rupeesText(type?.dailyWithDriverPaisa),
    sortOrder: type ? String(type.sortOrder) : '0',
  });
  const submit = async () => {
    const ok = f.validate({
      name: length(2, 60, 'Name'),
      seatMin: integer(1, 80, 'Fewest seats'),
      seatMax: (v) => integer(1, 80, 'Most seats')(v) ?? (Number(v) < Number(f.v.seatMin) ? 'Most seats cannot be below fewest seats' : null),
      daily: money(1, 'The daily rate'),
      sortOrder: integer(0, 1000, 'Sort order'),
    });
    if (!ok) return false;
    const daily = toPaisa(f.v.daily)!;
    const body = {
      name: f.v.name.trim(),
      seatMin: Number(f.v.seatMin),
      seatMax: Number(f.v.seatMax),
      sortOrder: Number(f.v.sortOrder),
      ...(!type || daily !== type.dailyWithDriverPaisa ? { dailyWithDriverPaisa: daily } : {}),
    };
    await api(type ? `/admin/vehicle-types/${type.id}` : '/admin/vehicle-types', { method: type ? 'PATCH' : 'POST', body });
    onSaved();
  };
  return (
    <FormDialog title={type ? `Edit ${type.name}` : 'Add a vehicle category'} submitLabel={type ? 'Save changes' : 'Add category'} onSubmit={submit} onClose={onClose} testId="vehicle-type">
      <Grid>
        <Input label="Name" {...f.text('name')} required maxLength={60} data-testid="vehicle-type-name" />
        <Input label="Daily rate with driver (Rs.)" {...f.text('daily')} required inputMode="decimal" disabled={!pricing} hint={pricing ? undefined : 'Only roles with pricing rights can change rates.'} data-testid="vehicle-type-daily" />
        <Input label="Fewest seats" {...f.text('seatMin')} required inputMode="numeric" hint="1 to 80" data-testid="vehicle-type-seat-min" />
        <Input label="Most seats" {...f.text('seatMax')} required inputMode="numeric" hint="1 to 80" data-testid="vehicle-type-seat-max" />
        <Input label="Sort order" {...f.text('sortOrder')} inputMode="numeric" hint="0 to 1000; lower comes first" data-testid="vehicle-type-sort" />
      </Grid>
    </FormDialog>
  );
}

function VehicleTypes() {
  const { can } = useAdmin();
  const toast = useToast();
  const query = usePaged<AdminVehicleType>('/admin/vehicle-types', {}, { pageSize: 50 });
  const [editing, setEditing] = useState<AdminVehicleType | 'new' | null>(null);
  const [toggling, setToggling] = useState<AdminVehicleType | null>(null);
  return (
    <>
      <PageHeader title="Vehicle categories" description="Categories carry the route fares and the daily rate with a driver.">
        {can('pricing.manage') && (
          <Button size="sm" onClick={() => setEditing('new')} data-testid="vehicle-type-create">
            Add category
          </Button>
        )}
      </PageHeader>
      <PagedTable<AdminVehicleType>
        query={query}
        caption="Vehicle categories"
        testId="vehicle-types-table"
        rowKey={(t) => t.id}
        empty="No categories yet."
        columns={[
          { header: 'Category', cell: (t) => <span className="font-semibold">{t.name}</span> },
          { header: 'Seats', cell: (t) => `${t.seatMin}–${t.seatMax}` },
          { header: 'Daily with driver', align: 'right', cell: (t) => formatMoney(t.dailyWithDriverPaisa) },
          { header: 'Vehicles', align: 'right', cell: (t) => t._count?.vehicles ?? '—' },
          { header: 'Order', align: 'right', cell: (t) => t.sortOrder },
          { header: 'Status', cell: (t) => <ActiveBadge active={t.isActive} /> },
          {
            header: 'Actions',
            align: 'right',
            cell: (t) => (
              <Actions>
                <RowAction onClick={() => setEditing(t)} testId="vehicle-type-edit">
                  Edit
                </RowAction>
                <RowAction danger={t.isActive} onClick={() => setToggling(t)} testId="vehicle-type-toggle">
                  {t.isActive ? 'Deactivate' : 'Activate'}
                </RowAction>
              </Actions>
            ),
          },
        ]}
      />
      {editing && (
        <TypeDialog
          type={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            toast('Category saved.', 'success');
            query.reload();
          }}
        />
      )}
      {toggling && (
        <ConfirmDialog
          title={`${toggling.isActive ? 'Deactivate' : 'Activate'} ${toggling.name}?`}
          confirmLabel={toggling.isActive ? 'Deactivate' : 'Activate'}
          danger={toggling.isActive}
          testId="vehicle-type-toggle"
          onClose={() => setToggling(null)}
          onConfirm={async () => {
            await api(`/admin/vehicle-types/${toggling.id}`, { method: 'PATCH', body: { isActive: !toggling.isActive } });
            toast('Category updated.', 'success');
            query.reload();
          }}
        >
          {toggling.isActive ? 'The category is no longer offered to customers.' : 'The category is offered to customers again.'}
        </ConfirmDialog>
      )}
    </>
  );
}

export default function VehicleTypesPage() {
  return (
    <Require permission="catalog.manage">
      <VehicleTypes />
    </Require>
  );
}
