'use client';

import { useState } from 'react';
import { Actions, ConfirmDialog, Dialog, FilterSelect, FormDialog, Grid, PagedTable, PageHeader, RowAction, Toolbar, useFields, usePaged } from '@/components/admin/kit';
import { ActiveBadge, AmountsEditor, PRICE_FIELDS, useAllCities, useAllVehicleTypes } from '@/components/admin/parts';
import { Require, useAdmin } from '@/components/admin/session';
import type { AdminHourlyPlan } from '@/components/admin/types';
import { integer, length, required } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Select } from '@/components/ui/field';
import { PageLoading } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { formatMoney } from '@/lib/money';

function PlanDialog({ plan, onSaved, onClose }: { plan: AdminHourlyPlan | null; onSaved: () => void; onClose: () => void }) {
  const cities = useAllCities();
  const f = useFields({ cityId: plan?.cityId ?? '', name: plan?.name ?? '', hours: plan ? String(plan.hours) : '', km: plan ? String(plan.km) : '', isActive: plan?.isActive ?? true });
  const submit = async () => {
    if (!f.validate({ cityId: plan ? null : required('City'), name: length(2, 60, 'Name'), hours: integer(1, 24, 'Hours'), km: integer(1, 2000, 'Kilometres') })) return false;
    const base = { name: f.v.name.trim(), hours: Number(f.v.hours), km: Number(f.v.km) };
    if (plan) await api(`/admin/hourly-plans/${plan.id}`, { method: 'PATCH', body: { ...base, isActive: f.v.isActive } });
    else await api('/admin/hourly-plans', { method: 'POST', body: { ...base, cityId: f.v.cityId } });
    onSaved();
  };
  return (
    <FormDialog title={plan ? `Edit ${plan.name}` : 'Add an hourly plan'} submitLabel={plan ? 'Save changes' : 'Add plan'} onSubmit={submit} onClose={onClose} testId="hourly-plan">
      <Grid>
        {!plan && (
          <Select label="City" {...f.text('cityId')} placeholder="Choose a city" data-testid="hourly-plan-city">
            {(cities.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        )}
        <Input label="Name" {...f.text('name')} required maxLength={60} placeholder="e.g. 4 hours / 40 km" data-testid="hourly-plan-name" />
        <Input label="Hours" {...f.text('hours')} required inputMode="numeric" hint="1 to 24" data-testid="hourly-plan-hours" />
        <Input label="Kilometres included" {...f.text('km')} required inputMode="numeric" hint="1 to 2000" data-testid="hourly-plan-km" />
      </Grid>
      {plan && <Checkbox label="Active (offered to customers)" {...f.check('isActive')} data-testid="hourly-plan-active" />}
    </FormDialog>
  );
}

function PricesDialog({ plan, onChanged, onClose }: { plan: AdminHourlyPlan; onChanged: () => void; onClose: () => void }) {
  const { can } = useAdmin();
  const types = useAllVehicleTypes();
  const set = new Map(plan.prices.map((p) => [p.vehicleTypeId, p.pricePaisa]));
  return (
    <Dialog onClose={onClose} title={`Prices: ${plan.name}`} size="md" testId="hourly-prices-dialog">
      {!types.data ? (
        <PageLoading />
      ) : (
        <AmountsEditor
          testId="hourly-price"
          fields={PRICE_FIELDS}
          canEdit={can('pricing.manage')}
          rows={types.data.map((t) => ({ id: t.id, label: t.name, values: set.has(t.id) ? { pricePaisa: set.get(t.id)! } : null }))}
          onSave={async (typeId, values) => {
            await api(`/admin/hourly-plans/${plan.id}/prices/${typeId}`, { method: 'PUT', body: values });
            onChanged();
          }}
          onRemove={async (typeId) => {
            await api(`/admin/hourly-plans/${plan.id}/prices/${typeId}`, { method: 'DELETE' });
            onChanged();
          }}
        />
      )}
    </Dialog>
  );
}

function HourlyPlans() {
  const toast = useToast();
  const cities = useAllCities();
  const [cityId, setCityId] = useState('');
  const query = usePaged<AdminHourlyPlan>('/admin/hourly-plans', { cityId });
  const [editing, setEditing] = useState<AdminHourlyPlan | 'new' | null>(null);
  const [pricesFor, setPricesFor] = useState<string | null>(null);
  const [toggling, setToggling] = useState<AdminHourlyPlan | null>(null);
  const cityName = new Map((cities.data ?? []).map((c) => [c.id, c.name]));
  const pricesPlan = pricesFor ? query.data?.items.find((p) => p.id === pricesFor) : undefined;

  return (
    <>
      <PageHeader title="Hourly plans" description="Hire by the hour within a city, priced per vehicle category.">
        <Button size="sm" onClick={() => setEditing('new')} data-testid="hourly-plan-create">
          Add plan
        </Button>
      </PageHeader>
      <Toolbar>
        <FilterSelect label="City" value={cityId} onChange={setCityId} options={(cities.data ?? []).map((c) => ({ value: c.id, label: c.name }))} testId="hourly-plans-city" />
      </Toolbar>
      <PagedTable<AdminHourlyPlan>
        query={query}
        caption="Hourly plans"
        testId="hourly-plans-table"
        rowKey={(p) => p.id}
        empty="No hourly plans yet."
        columns={[
          { header: 'Plan', cell: (p) => <span className="font-semibold">{p.name}</span> },
          { header: 'City', cell: (p) => cityName.get(p.cityId) ?? '—' },
          { header: 'Hours', align: 'right', cell: (p) => p.hours },
          { header: 'Km', align: 'right', cell: (p) => p.km },
          {
            header: 'Prices',
            cell: (p) =>
              p.prices.length ? (
                <ul className="text-xs">
                  {p.prices.map((x) => (
                    <li key={x.vehicleTypeId}>
                      {x.vehicleType.name}: {formatMoney(x.pricePaisa)}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-xs text-warn">No prices: not bookable</span>
              ),
          },
          { header: 'Status', cell: (p) => <ActiveBadge active={p.isActive} /> },
          {
            header: 'Actions',
            align: 'right',
            cell: (p) => (
              <Actions>
                <RowAction onClick={() => setPricesFor(p.id)} testId="hourly-plan-prices">
                  Prices
                </RowAction>
                <RowAction onClick={() => setEditing(p)} testId="hourly-plan-edit">
                  Edit
                </RowAction>
                <RowAction danger={p.isActive} onClick={() => setToggling(p)} testId="hourly-plan-toggle">
                  {p.isActive ? 'Deactivate' : 'Activate'}
                </RowAction>
              </Actions>
            ),
          },
        ]}
      />
      {editing && (
        <PlanDialog
          plan={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            toast('Plan saved.', 'success');
            query.reload();
          }}
        />
      )}
      {pricesPlan && <PricesDialog plan={pricesPlan} onChanged={query.reload} onClose={() => setPricesFor(null)} />}
      {toggling && (
        <ConfirmDialog
          title={`${toggling.isActive ? 'Deactivate' : 'Activate'} ${toggling.name}?`}
          confirmLabel={toggling.isActive ? 'Deactivate' : 'Activate'}
          danger={toggling.isActive}
          testId="hourly-plan-toggle"
          onClose={() => setToggling(null)}
          onConfirm={async () => {
            await api(`/admin/hourly-plans/${toggling.id}`, { method: 'PATCH', body: { isActive: !toggling.isActive } });
            toast('Plan updated.', 'success');
            query.reload();
          }}
        >
          {toggling.isActive ? 'Customers will no longer be offered this plan.' : 'The plan is offered to customers again.'}
        </ConfirmDialog>
      )}
    </>
  );
}

export default function HourlyPlansPage() {
  return (
    <Require permission="catalog.manage">
      <HourlyPlans />
    </Require>
  );
}
