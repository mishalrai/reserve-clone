'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Actions, ConfirmDialog, Dialog, FormDialog, Grid, Mono, PagedTable, PageHeader, RowAction, SearchBox, Toolbar, useFields, usePaged, FILTER, withAll } from '@/components/admin/kit';
import { ActiveBadge } from '@/components/admin/parts';
import { Require, useAdmin } from '@/components/admin/session';
import type { Promo } from '@/components/admin/types';
import { integer, isoToKtmLocal, ktmLocalToIso, length, money, optional, pattern, rupeesText, toPaisa } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Checkbox, CheckboxGroup, DateTimePicker, MoneyField, NumberField, Select, TextField } from '@/components/ui/controls';
import { Badge } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { STATUS_LABEL } from '@/lib/booking';
import { useMinute } from '@/lib/hooks';
import { formatMoney } from '@/lib/money';
import { SERVICE_LABEL } from '@/lib/search';
import { formatDateTime } from '@/lib/time';
import type { BookingStatus, ServiceType } from '@/lib/types';

const SERVICES = Object.keys(SERVICE_LABEL) as ServiceType[];
const valueText = (p: Promo) => (p.type === 'PERCENT' ? `${p.value}%${p.maxDiscountPaisa ? ` (up to ${formatMoney(p.maxDiscountPaisa)})` : ''}` : formatMoney(p.value));

function PromoDialog({ promo, onSaved, onClose }: { promo: Promo | null; onSaved: () => void; onClose: () => void }) {
  const f = useFields({
    code: promo?.code ?? '',
    description: promo?.description ?? '',
    type: promo?.type ?? 'PERCENT',
    value: promo ? (promo.type === 'PERCENT' ? String(promo.value) : rupeesText(promo.value)) : '',
    maxDiscount: rupeesText(promo?.maxDiscountPaisa),
    minAmount: rupeesText(promo?.minAmountPaisa ?? 0),
    startsAt: isoToKtmLocal(promo?.startsAt),
    endsAt: isoToKtmLocal(promo?.endsAt),
    usageLimit: promo?.usageLimit != null ? String(promo.usageLimit) : '',
    perUserLimit: String(promo?.perUserLimit ?? 1),
    isActive: promo?.isActive ?? true,
  });
  const [services, setServices] = useState<string[]>(promo?.serviceTypes ?? []);
  const percent = f.v.type === 'PERCENT';
  const used = (promo?.usedCount ?? 0) > 0 || (promo?.redemptionCount ?? 0) > 0;

  const submit = async () => {
    const startsAt = ktmLocalToIso(f.v.startsAt);
    const endsAt = ktmLocalToIso(f.v.endsAt);
    const ok = f.validate({
      code: pattern(/^[A-Za-z0-9][A-Za-z0-9_-]{2,29}$/, 'The code must be 3 to 30 letters, digits, dashes or underscores'),
      description: length(1, 200, 'Description'),
      value: percent ? integer(1, 100, 'The percentage') : money(1, 'The discount'),
      maxDiscount: percent ? optional(money(1, 'The largest discount')) : null,
      minAmount: money(0, 'The minimum booking amount'),
      startsAt: () => (startsAt ? null : 'Choose when the code starts'),
      endsAt: () => (!endsAt ? 'Choose when the code ends' : startsAt && endsAt <= startsAt ? 'The code must end after it starts' : !promo && new Date(endsAt) <= new Date() ? 'The code would already have ended' : null),
      usageLimit: optional((v) => integer(1, 10_000_000, 'The usage limit')(v) ?? (promo && Number(v) < promo.usedCount ? `The code has already been used ${promo.usedCount} times` : null)),
      perUserLimit: integer(1, 1000, 'The limit per customer'),
    });
    if (!ok) return false;
    const body = {
      code: f.v.code.trim().toUpperCase(),
      description: f.v.description.trim(),
      type: f.v.type,
      value: percent ? Number(f.v.value) : toPaisa(f.v.value)!,
      maxDiscountPaisa: percent && f.v.maxDiscount.trim() ? toPaisa(f.v.maxDiscount) : null,
      minAmountPaisa: toPaisa(f.v.minAmount)!,
      startsAt,
      endsAt,
      usageLimit: f.v.usageLimit.trim() ? Number(f.v.usageLimit) : null,
      perUserLimit: Number(f.v.perUserLimit),
      serviceTypes: services,
    };
    if (promo) await api(`/admin/promotions/${promo.id}`, { method: 'PATCH', body: { ...body, isActive: f.v.isActive } });
    else await api('/admin/promotions', { method: 'POST', body });
    onSaved();
  };

  return (
    <FormDialog title={promo ? `Edit ${promo.code}` : 'Add a promo code'} submitLabel={promo ? 'Save changes' : 'Create code'} onSubmit={submit} onClose={onClose} size="lg" testId="promo">
      <Grid>
        <TextField label="Code" {...f.text('code')} required maxLength={30} disabled={used} hint={used ? 'The code and type cannot change once it has been used.' : 'Stored in upper case'} data-testid="promo-code" />
        <TextField label="Description" {...f.text('description')} required maxLength={200} data-testid="promo-description" />
        <Select label="Type" {...f.pick('type')} options={[{ value: 'PERCENT', label: 'Percentage off' }, { value: 'FIXED', label: 'Fixed amount off' }]} disabled={used} data-testid="promo-type" />
        {percent ? <NumberField label="Percentage (1 to 100)" {...f.text('value')} required suffix="%" data-testid="promo-value" /> : <MoneyField label="Discount" {...f.text('value')} required data-testid="promo-value" />}
        {percent && <MoneyField label="Largest discount (optional)" {...f.text('maxDiscount')} data-testid="promo-max-discount" />}
        <MoneyField label="Minimum booking amount" {...f.text('minAmount')} data-testid="promo-min-amount" />
        <DateTimePicker label="Starts (Kathmandu time)" {...f.dateTime('startsAt')} required data-testid="promo-starts" />
        <DateTimePicker label="Ends (Kathmandu time)" {...f.dateTime('endsAt')} required data-testid="promo-ends" />
        <NumberField label="Total uses allowed (optional)" {...f.text('usageLimit')} hint="Empty means no limit" data-testid="promo-usage-limit" />
        <NumberField label="Uses per customer" {...f.text('perUserLimit')} hint="1 to 1000" data-testid="promo-per-user" />
      </Grid>
      <CheckboxGroup label="Services it applies to (none ticked means every service)" inline value={services} onChange={setServices} options={SERVICES.map((s) => ({ value: s, label: SERVICE_LABEL[s], testId: `promo-service-${s}` }))} />
      {promo && <Checkbox label="Active (can be redeemed)" {...f.check('isActive')} data-testid="promo-active" />}
    </FormDialog>
  );
}

interface Redemption {
  id: string;
  userId: string;
  bookingId: string;
  createdAt: string;
  booking: { id: string; reference: string; status: BookingStatus; promoDiscountPaisa: number; totalPaisa: number } | null;
}

function RedemptionsDialog({ promo, onClose }: { promo: Promo; onClose: () => void }) {
  const { can } = useAdmin();
  const query = usePaged<Redemption>(`/admin/promotions/${promo.id}/redemptions`, {}, { pageSize: 10 });
  return (
    <Dialog onClose={onClose} title={`Redemptions of ${promo.code}`} size="lg" testId="promo-redemptions-dialog">
      <PagedTable<Redemption>
        query={query}
        caption="Redemptions"
        testId="promo-redemptions"
        rowKey={(r) => r.id}
        empty="Nobody has used this code yet."
        minWidth={520}
        columns={[
          { header: 'When', cell: (r) => formatDateTime(r.createdAt), className: 'whitespace-nowrap' },
          {
            header: 'Booking',
            cell: (r) =>
              r.booking ? (
                can('bookings.view') ? (
                  <Link href={`/admin/bookings/${r.booking.id}`} className="font-semibold text-primary hover:underline">
                    {r.booking.reference}
                  </Link>
                ) : (
                  r.booking.reference
                )
              ) : (
                '—'
              ),
          },
          { header: 'Booking status', cell: (r) => (r.booking ? (STATUS_LABEL[r.booking.status] ?? r.booking.status) : '—') },
          { header: 'Customer', cell: (r) => (can('users.view') ? <Link href={`/admin/users/${r.userId}`} className="text-primary hover:underline"><Mono>{r.userId}</Mono></Link> : <Mono>{r.userId}</Mono>) },
          { header: 'Discount', align: 'right', cell: (r) => (r.booking ? formatMoney(r.booking.promoDiscountPaisa) : '—') },
        ]}
      />
    </Dialog>
  );
}

function Promotions() {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [isActive, setIsActive] = useState('');
  const query = usePaged<Promo>('/admin/promotions', { search, isActive });
  const [editing, setEditing] = useState<Promo | 'new' | null>(null);
  const [redemptions, setRedemptions] = useState<Promo | null>(null);
  const [deactivating, setDeactivating] = useState<Promo | null>(null);
  const now = useMinute();
  return (
    <>
      <PageHeader title="Promotions">
        <Button size="sm" onClick={() => setEditing('new')} data-testid="promo-create">
          Add promo code
        </Button>
      </PageHeader>
      <Toolbar>
        <SearchBox label="Search" placeholder="Code or description" onSearch={setSearch} testId="promos-search" />
        <Select label="Status" value={isActive} onChange={setIsActive} options={withAll([{ value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive' }])} wrapClassName={FILTER} data-testid="promos-active" />
      </Toolbar>
      <PagedTable<Promo>
        query={query}
        caption="Promo codes"
        testId="promos-table"
        rowKey={(p) => p.id}
        empty="No promo codes match."
        minWidth={860}
        columns={[
          {
            header: 'Code',
            cell: (p) => (
              <>
                <span className="block font-bold">{p.code}</span>
                <span className="text-xs text-secondary">{p.description}</span>
              </>
            ),
          },
          { header: 'Discount', cell: valueText },
          {
            header: 'Valid',
            cell: (p) => (
              <>
                <span className="block whitespace-nowrap">{formatDateTime(p.startsAt)}</span>
                <span className="block whitespace-nowrap text-xs text-secondary">to {formatDateTime(p.endsAt)}</span>
              </>
            ),
          },
          { header: 'Used', align: 'right', cell: (p) => `${p.usedCount}${p.usageLimit != null ? ` / ${p.usageLimit}` : ''}` },
          { header: 'Redemptions', align: 'right', cell: (p) => p.redemptionCount },
          {
            header: 'Status',
            cell: (p) => (
              <span className="flex flex-wrap gap-1">
                <ActiveBadge active={p.isActive} />
                {new Date(p.endsAt).getTime() <= now && <Badge>Ended</Badge>}
                {new Date(p.startsAt).getTime() > now && <Badge tone="blue">Not started</Badge>}
              </span>
            ),
          },
          {
            header: 'Actions',
            align: 'right',
            cell: (p) => (
              <Actions>
                <RowAction onClick={() => setRedemptions(p)} testId="promo-redemptions-open">
                  Redemptions
                </RowAction>
                <RowAction onClick={() => setEditing(p)} testId="promo-edit">
                  Edit
                </RowAction>
                {p.isActive && (
                  <RowAction danger onClick={() => setDeactivating(p)} testId="promo-deactivate">
                    Deactivate
                  </RowAction>
                )}
              </Actions>
            ),
          },
        ]}
      />
      {editing && (
        <PromoDialog
          promo={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            toast('Promo code saved.', 'success');
            query.reload();
          }}
        />
      )}
      {redemptions && <RedemptionsDialog promo={redemptions} onClose={() => setRedemptions(null)} />}
      {deactivating && (
        <ConfirmDialog
          title={`Deactivate ${deactivating.code}?`}
          confirmLabel="Deactivate"
          danger
          testId="promo-deactivate"
          onClose={() => setDeactivating(null)}
          onConfirm={async () => {
            await api(`/admin/promotions/${deactivating.id}/deactivate`, { method: 'POST' });
            toast('Promo code deactivated.', 'success');
            query.reload();
          }}
        >
          Customers will no longer be able to redeem it. Bookings that already used it keep their discount.
        </ConfirmDialog>
      )}
    </>
  );
}

export default function PromotionsPage() {
  return (
    <Require permission="promotions.manage">
      <Promotions />
    </Require>
  );
}
