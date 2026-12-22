'use client';

import { useParams, useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ConfirmDialog, ErrorBox, Grid, PageHeader, Panel, useFields } from '@/components/admin/kit';
import { ActiveBadge, AmountsEditor, ImageUpload, PRICE_FIELDS, useAllCities, useAllVehicleTypes } from '@/components/admin/parts';
import { Require, useAdmin } from '@/components/admin/session';
import type { AdminTourPackage, ItineraryItem } from '@/components/admin/types';
import { adminError, integer, length, pattern, required } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/field';
import { Alert, PageLoading } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useQuery } from '@/lib/hooks';

interface Line {
  key: number;
  day: string;
  title: string;
  detail: string;
}

function Editor({ pkg, onSaved }: { pkg: AdminTourPackage; onSaved: (p: AdminTourPackage) => void }) {
  const cities = useAllCities();
  const f = useFields({ cityId: pkg.cityId, title: pkg.title, slug: pkg.slug, nights: String(pkg.nights), days: String(pkg.days), summary: pkg.summary, isPopular: pkg.isPopular });
  const [lines, setLines] = useState<Line[]>(() => (pkg.itinerary ?? []).map((i, key) => ({ key, day: String(i.day), title: i.title, detail: i.detail })));
  const [nextKey, setNextKey] = useState(lines.length);
  const [lineError, setLineError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const addLine = () => {
    const used = new Set(lines.map((l) => Number(l.day)));
    let day = 1;
    while (used.has(day)) day++;
    setLines((ls) => [...ls, { key: nextKey, day: String(day), title: '', detail: '' }]);
    setNextKey((k) => k + 1);
  };

  const checkLines = (days: number): string | null => {
    if (lines.length > 60) return 'At most 60 itinerary entries';
    const seen = new Set<number>();
    for (const l of lines) {
      if (!/^\d+$/.test(l.day.trim()) || Number(l.day) < 1 || Number(l.day) > 60) return 'Each itinerary day must be a whole number from 1 to 60';
      const day = Number(l.day);
      if (seen.has(day)) return `Day ${day} appears more than once`;
      seen.add(day);
      if (day > days) return `Day ${day} is beyond the length of the package`;
      if (!l.title.trim() || l.title.trim().length > 120) return `Day ${day} needs a title of at most 120 characters`;
      if (l.detail.trim().length > 2000) return `The detail for day ${day} is longer than 2000 characters`;
    }
    return null;
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = f.validate({
      cityId: required('City'),
      title: length(3, 120, 'Title'),
      slug: pattern(/^[a-z0-9-]{2,60}$/, 'The address must be 2 to 60 lower-case letters, digits or dashes'),
      nights: integer(0, 60, 'Nights'),
      days: integer(1, 60, 'Days'),
      summary: length(1, 500, 'Summary'),
    });
    const problem = ok ? checkLines(Number(f.v.days)) : null;
    setLineError(problem);
    if (!ok || problem) return;
    setBusy(true);
    setError(null);
    try {
      const itinerary: ItineraryItem[] = lines.map((l) => ({ day: Number(l.day), title: l.title.trim(), detail: l.detail.trim() }));
      onSaved(
        await api<AdminTourPackage>(`/admin/tour-packages/${pkg.id}`, {
          method: 'PATCH',
          body: { cityId: f.v.cityId, title: f.v.title.trim(), slug: f.v.slug.trim(), nights: Number(f.v.nights), days: Number(f.v.days), summary: f.v.summary.trim(), isPopular: f.v.isPopular, itinerary },
        }),
      );
    } catch (err) {
      setError(adminError(err));
    }
    setBusy(false);
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4" data-testid="package-form">
      <Grid>
        <Input label="Title" {...f.text('title')} required maxLength={120} data-testid="package-title" />
        <Select label="City" {...f.text('cityId')} data-testid="package-city">
          {(cities.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Input label="Days" {...f.text('days')} required inputMode="numeric" hint="1 to 60" data-testid="package-days" />
        <Input label="Nights" {...f.text('nights')} required inputMode="numeric" hint="0 to 60" data-testid="package-nights" />
        <Input label="Web address" {...f.text('slug')} required maxLength={60} data-testid="package-slug" />
      </Grid>
      <Textarea label="Summary" {...f.text('summary')} maxLength={500} data-testid="package-summary" />
      <Checkbox label="Show among popular packages" {...f.check('isPopular')} data-testid="package-popular" />

      <fieldset className="rounded-card border border-line/60 p-4">
        <legend className="px-1 text-sm font-bold">Itinerary</legend>
        {lines.length === 0 && <p className="text-sm text-secondary">No days yet.</p>}
        <ol className="flex flex-col gap-4">
          {lines.map((l, i) => (
            <li key={l.key} className="grid grid-cols-1 gap-3 border-b border-line/40 pb-4 last:border-0 sm:grid-cols-[6rem_minmax(0,1fr)]" data-testid="itinerary-row">
              <Input label="Day" value={l.day} onChange={(e) => change(l.key, { day: e.target.value })} inputMode="numeric" data-testid="itinerary-day" />
              <div className="flex min-w-0 flex-col gap-3">
                <Input label={`Title for entry ${i + 1}`} value={l.title} onChange={(e) => change(l.key, { title: e.target.value })} maxLength={120} data-testid="itinerary-title" />
                <Textarea label={`Detail for entry ${i + 1}`} value={l.detail} onChange={(e) => change(l.key, { detail: e.target.value })} maxLength={2000} data-testid="itinerary-detail" />
                <div>
                  <Button size="sm" variant="ghost" className="text-danger" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} data-testid="itinerary-remove">
                    Remove entry {i + 1}
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ol>
        <Button size="sm" variant="outline" className="mt-3" onClick={addLine} disabled={lines.length >= 60} data-testid="itinerary-add">
          Add a day
        </Button>
        {lineError && (
          <p role="alert" className="mt-2 text-xs font-medium text-danger" data-testid="itinerary-error">
            {lineError}
          </p>
        )}
      </fieldset>

      {error && <Alert testId="package-form-error">{error}</Alert>}
      <div>
        <Button type="submit" loading={busy} data-testid="package-save">
          Save changes
        </Button>
      </div>
    </form>
  );
}

function Detail({ id }: { id: string }) {
  const { can } = useAdmin();
  const router = useRouter();
  const toast = useToast();
  const q = useQuery(`admin:package:${id}`, (signal) => api<AdminTourPackage>(`/admin/tour-packages/${id}`, { signal }));
  const types = useAllVehicleTypes();
  const [confirm, setConfirm] = useState<'toggle' | 'delete' | null>(null);
  const p = q.data;
  if (q.error) return <ErrorBox error={q.error} onRetry={q.reload} title="This package could not be loaded" />;
  if (!p) return <PageLoading label="Loading package…" />;
  const set = new Map(p.prices.map((x) => [x.vehicleTypeId, x.pricePaisa]));

  return (
    <div className="flex flex-col gap-5" data-testid="package-detail">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-lg font-extrabold">{p.title}</span>
        <ActiveBadge active={p.isActive} on="Published" off="Hidden" />
        <Button size="sm" variant={p.isActive ? 'outline' : 'primary'} onClick={() => setConfirm('toggle')} data-testid={p.isActive ? 'package-deactivate' : 'package-activate'}>
          {p.isActive ? 'Hide' : 'Publish'}
        </Button>
        <Button size="sm" variant="ghost" className="text-danger" onClick={() => setConfirm('delete')} data-testid="package-delete">
          Delete
        </Button>
      </div>

      <Panel title="Details and itinerary">
        <Editor
          key={JSON.stringify([p.title, p.slug, p.cityId, p.days, p.nights, p.summary, p.isPopular, p.itinerary])}
          pkg={p}
          onSaved={(next) => {
            q.mutate(next);
            toast('Package saved.', 'success');
          }}
        />
      </Panel>

      <Panel title="Image" testId="package-image" actions={<ImageUpload label={p.image ? 'Replace image' : 'Upload image'} path={`/admin/tour-packages/${p.id}/image`} onDone={q.reload} testId="package-image-upload" />}>
        {p.image ? <img src={p.image} alt={p.title} className="aspect-[16/9] w-full max-w-md rounded-btn bg-field object-cover" /> : <p className="text-sm text-secondary">No image yet. JPEG, PNG or WebP, up to 5 MB.</p>}
      </Panel>

      <Panel title="Prices by vehicle category" testId="package-prices">
        {types.error ? (
          <ErrorBox error={types.error} onRetry={types.reload} />
        ) : !types.data ? (
          <PageLoading />
        ) : (
          <AmountsEditor
            testId="package-price"
            fields={PRICE_FIELDS}
            canEdit={can('pricing.manage')}
            rows={types.data.map((t) => ({ id: t.id, label: t.name, values: set.has(t.id) ? { pricePaisa: set.get(t.id)! } : null }))}
            onSave={async (typeId, values) => {
              await api(`/admin/tour-packages/${p.id}/prices/${typeId}`, { method: 'PUT', body: values });
              q.reload();
            }}
            onRemove={async (typeId) => {
              await api(`/admin/tour-packages/${p.id}/prices/${typeId}`, { method: 'DELETE' });
              q.reload();
            }}
          />
        )}
      </Panel>

      {confirm === 'toggle' && (
        <ConfirmDialog
          title={p.isActive ? 'Hide this package?' : 'Publish this package?'}
          confirmLabel={p.isActive ? 'Hide' : 'Publish'}
          danger={p.isActive}
          testId="package-toggle"
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            q.mutate(await api<AdminTourPackage>(`/admin/tour-packages/${p.id}`, { method: 'PATCH', body: { isActive: !p.isActive } }));
            toast(p.isActive ? 'Package hidden.' : 'Package published.', 'success');
          }}
        >
          {p.isActive ? 'Customers will no longer see it.' : 'Customers will be able to find and book it. At least one price must be set.'}
        </ConfirmDialog>
      )}
      {confirm === 'delete' && (
        <ConfirmDialog
          title="Delete this package?"
          confirmLabel="Delete package"
          danger
          testId="package-delete"
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            await api(`/admin/tour-packages/${p.id}`, { method: 'DELETE' });
            toast('Package deleted.', 'success');
            router.push('/admin/catalogue/tour-packages');
          }}
        >
          Only a package that was never booked can be deleted. This cannot be undone.
        </ConfirmDialog>
      )}
    </div>
  );
}

export default function TourPackagePage() {
  const { id } = useParams<{ id: string }>();
  return (
    <>
      <PageHeader title="Tour package" back={{ href: '/admin/catalogue/tour-packages', label: 'All packages' }} />
      <Require permission="catalog.manage">
        <Detail id={id} />
      </Require>
    </>
  );
}
