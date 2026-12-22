'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FormDialog, Grid, PagedTable, PageHeader, SearchBox, Toolbar, useFields, usePaged, FILTER, withAll } from '@/components/admin/kit';
import { ActiveBadge, useAllCities } from '@/components/admin/parts';
import { Require } from '@/components/admin/session';
import type { AdminTourPackage } from '@/components/admin/types';
import { integer, length, optional, pattern, required } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Checkbox, NumberField, Select, TextArea, TextField } from '@/components/ui/controls';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { formatMoney } from '@/lib/money';

function CreateDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const cities = useAllCities();
  const f = useFields({ cityId: '', title: '', slug: '', nights: '', days: '', summary: '', isPopular: false });
  const submit = async () => {
    const ok = f.validate({
      cityId: required('City'),
      title: length(3, 120, 'Title'),
      slug: optional(pattern(/^[a-z0-9-]{2,60}$/, 'The address must be 2 to 60 lower-case letters, digits or dashes')),
      nights: integer(0, 60, 'Nights'),
      days: integer(1, 60, 'Days'),
      summary: length(1, 500, 'Summary'),
    });
    if (!ok) return false;
    const created = await api<AdminTourPackage>('/admin/tour-packages', {
      method: 'POST',
      body: { cityId: f.v.cityId, title: f.v.title.trim(), ...(f.v.slug.trim() ? { slug: f.v.slug.trim() } : {}), nights: Number(f.v.nights), days: Number(f.v.days), summary: f.v.summary.trim(), isPopular: f.v.isPopular },
    });
    toast('Package created. Add prices, then publish it.', 'success');
    router.push(`/admin/catalogue/tour-packages/${created.id}`);
  };
  return (
    <FormDialog title="Add a tour package" submitLabel="Create package" onSubmit={submit} onClose={onClose} testId="package">
      <Grid>
        <Select label="City" {...f.pick('cityId')} options={(cities.data ?? []).map((c) => ({ value: c.id, label: c.name }))} placeholder="Choose a city" data-testid="package-city" />
        <TextField label="Title" {...f.text('title')} required maxLength={120} data-testid="package-title" />
        <NumberField label="Days" {...f.text('days')} required hint="1 to 60" data-testid="package-days" />
        <NumberField label="Nights" {...f.text('nights')} required hint="0 to 60" data-testid="package-nights" />
        <TextField label="Web address (optional)" {...f.text('slug')} hint="Made from the title when left empty" maxLength={60} data-testid="package-slug" />
      </Grid>
      <TextArea label="Summary" {...f.text('summary')} maxLength={500} data-testid="package-summary" />
      <Checkbox label="Show among popular packages" {...f.check('isPopular')} data-testid="package-popular" />
    </FormDialog>
  );
}

function Packages() {
  const cities = useAllCities();
  const [search, setSearch] = useState('');
  const [cityId, setCityId] = useState('');
  const [isActive, setIsActive] = useState('');
  const query = usePaged<AdminTourPackage>('/admin/tour-packages', { search, cityId, isActive });
  const [creating, setCreating] = useState(false);
  const cityName = new Map((cities.data ?? []).map((c) => [c.id, c.name]));
  return (
    <>
      <PageHeader title="Tour packages">
        <Button size="sm" onClick={() => setCreating(true)} data-testid="package-create">
          Add package
        </Button>
      </PageHeader>
      <Toolbar>
        <SearchBox label="Search" placeholder="Title or web address" onSearch={setSearch} testId="packages-search" />
        <Select label="City" value={cityId} onChange={setCityId} options={withAll((cities.data ?? []).map((c) => ({ value: c.id, label: c.name })))} wrapClassName={FILTER} data-testid="packages-city" />
        <Select label="Status" value={isActive} onChange={setIsActive} options={withAll([{ value: 'true', label: 'Published' }, { value: 'false', label: 'Hidden' }])} wrapClassName={FILTER} data-testid="packages-active" />
      </Toolbar>
      <PagedTable<AdminTourPackage>
        query={query}
        caption="Tour packages"
        testId="packages-table"
        rowKey={(p) => p.id}
        empty="No packages match."
        columns={[
          {
            header: 'Package',
            cell: (p) => (
              <Link href={`/admin/catalogue/tour-packages/${p.id}`} className="font-bold text-primary hover:underline" data-testid="package-link">
                {p.title}
              </Link>
            ),
          },
          { header: 'City', cell: (p) => cityName.get(p.cityId) ?? '—' },
          { header: 'Length', cell: (p) => `${p.days} days, ${p.nights} nights` },
          { header: 'From', align: 'right', cell: (p) => (p.prices.length ? formatMoney(Math.min(...p.prices.map((x) => x.pricePaisa))) : '—') },
          { header: 'Popular', cell: (p) => (p.isPopular ? 'Yes' : 'No') },
          { header: 'Status', cell: (p) => <ActiveBadge active={p.isActive} on="Published" off="Hidden" /> },
        ]}
      />
      {creating && <CreateDialog onClose={() => setCreating(false)} />}
    </>
  );
}

export default function TourPackagesPage() {
  return (
    <Require permission="catalog.manage">
      <Packages />
    </Require>
  );
}
