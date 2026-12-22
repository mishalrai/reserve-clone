'use client';

import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { fieldBox } from '@/components/ui/field';
import { Alert } from '@/components/ui/misc';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useQuery } from '@/lib/hooks';
import type { LocationRef, Paged, VehicleType } from '@/lib/types';
import type { AdminLocation, AdminVehicleType, Supplier } from './types';
import { adminError, money, rupeesText, toPaisa } from './util';

// ───────────── lookups ─────────────

/** Active cities from the public catalogue; every staff role may read these. */
export function useCities() {
  return useQuery('lookup:cities', (signal) => api<Paged<LocationRef>>('/locations', { signal, query: { type: 'CITY', pageSize: 100 } }).then((r) => r.items));
}

export function useVehicleTypes() {
  return useQuery('lookup:vehicle-types', (signal) => api<VehicleType[]>('/vehicle-types', { signal }));
}

export function useSuppliers() {
  return useQuery('lookup:suppliers', (signal) => api<Supplier[]>('/admin/suppliers', { signal }));
}

/** Every city and category, inactive ones included (needs catalog.manage). */
export function useAllCities() {
  return useQuery('lookup:all-cities', (signal) => api<Paged<AdminLocation>>('/admin/locations', { signal, query: { type: 'CITY', pageSize: 100 } }).then((r) => r.items));
}

export function useAllVehicleTypes() {
  return useQuery('lookup:all-vehicle-types', (signal) => api<Paged<AdminVehicleType>>('/admin/vehicle-types', { signal, query: { pageSize: 100 } }).then((r) => r.items));
}

// ───────────── uploads ─────────────

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024;

/** Picks one image and sends it as multipart `file`. The same limits as the API are checked first. */
export function ImageUpload({ label, path, onDone, testId, disabled }: { label: string; path: string; onDone: () => void; testId: string; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!IMAGE_TYPES.includes(file.type)) return setError('Only JPEG, PNG or WebP images are accepted');
    if (file.size > MAX_BYTES) return setError('File is larger than 5 MB');
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      await api(path, { method: 'POST', form });
      onDone();
    } catch (e) {
      setError(adminError(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  return (
    <div>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input id={id} ref={input} type="file" accept={IMAGE_TYPES.join(',')} className="sr-only" tabIndex={-1} onChange={(e) => void send(e.target.files?.[0])} data-testid={`${testId}-input`} disabled={disabled || busy} />
      <Button variant="outline" size="sm" loading={busy} disabled={disabled} onClick={() => input.current?.click()} data-testid={testId}>
        {label}
      </Button>
      {error && (
        <Alert className="mt-2" testId={`${testId}-error`}>
          {error}
        </Alert>
      )}
    </div>
  );
}

// ───────────── price grids ─────────────

export interface AmountField {
  key: string;
  label: string;
  /** Smallest accepted value in paisa (0 allows a zero amount). */
  minPaisa: number;
}

export interface AmountRow {
  id: string;
  label: string;
  values: Record<string, number> | null;
}

function AmountLine({ row, fields, canEdit, onSave, onRemove, testId }: { row: AmountRow; fields: AmountField[]; canEdit: boolean; onSave: (id: string, values: Record<string, number>) => Promise<unknown>; onRemove: (id: string) => Promise<unknown>; testId: string }) {
  const baseId = useId();
  const [text, setText] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.key, rupeesText(row.values?.[f.key])])));
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const save = async () => {
    setSaved(false);
    for (const f of fields) {
      const problem = money(f.minPaisa, f.label)(text[f.key] ?? '');
      if (problem) return setError(problem);
    }
    setBusy('save');
    setError(null);
    try {
      await onSave(row.id, Object.fromEntries(fields.map((f) => [f.key, toPaisa(text[f.key] ?? '')!])));
      setSaved(true);
    } catch (e) {
      setError(adminError(e));
    }
    setBusy(null);
  };
  const remove = async () => {
    setBusy('remove');
    setError(null);
    setSaved(false);
    try {
      await onRemove(row.id);
      setText(Object.fromEntries(fields.map((f) => [f.key, ''])));
    } catch (e) {
      setError(adminError(e));
    }
    setBusy(null);
  };

  return (
    <li className="border-b border-line/40 py-3 last:border-0" data-testid={`${testId}-row`} data-row-id={row.id}>
      <div className="flex flex-wrap items-end gap-3">
        <p className="w-full text-sm font-semibold sm:w-40">
          {row.label}
          {!row.values && <span className="block text-xs font-normal text-secondary">Not set</span>}
        </p>
        {fields.map((f) => (
          <div key={f.key} className="w-28 min-w-0 flex-1 sm:flex-none">
            <label htmlFor={`${baseId}-${f.key}`} className="mb-1 block text-xs font-semibold text-secondary">
              {f.label} (Rs.)
            </label>
            <input
              id={`${baseId}-${f.key}`}
              value={text[f.key] ?? ''}
              inputMode="decimal"
              disabled={!canEdit}
              onChange={(e) => {
                setSaved(false);
                setText((t) => ({ ...t, [f.key]: e.target.value }));
              }}
              className={cn(fieldBox, 'py-2')}
              data-testid={`${testId}-${f.key}`}
            />
          </div>
        ))}
        {canEdit && (
          <div className="flex gap-2">
            <Button size="sm" onClick={save} loading={busy === 'save'} disabled={busy !== null} data-testid={`${testId}-save`}>
              Save
            </Button>
            {row.values && (
              <Button size="sm" variant="ghost" className="text-danger" onClick={remove} loading={busy === 'remove'} disabled={busy !== null} data-testid={`${testId}-remove`}>
                Remove
              </Button>
            )}
          </div>
        )}
        {saved && (
          <span role="status" className="text-xs font-semibold text-success">
            Saved
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs font-medium text-danger" data-testid={`${testId}-error`}>
          {error}
        </p>
      )}
    </li>
  );
}

/**
 * One line of amounts per row (a vehicle category, or a route): route fares, hourly prices,
 * package prices and per-vehicle fare overrides all use it.
 */
export function AmountsEditor({
  rows,
  fields,
  canEdit,
  onSave,
  onRemove,
  testId,
  empty = 'Nothing to price yet.',
}: {
  rows: AmountRow[];
  fields: AmountField[];
  canEdit: boolean;
  onSave: (id: string, values: Record<string, number>) => Promise<unknown>;
  onRemove: (id: string) => Promise<unknown>;
  testId: string;
  empty?: string;
}) {
  if (rows.length === 0) return <p className="text-sm text-secondary">{empty}</p>;
  return (
    <>
      {!canEdit && (
        <Alert tone="info" className="mb-2">
          Your role can see prices but not change them.
        </Alert>
      )}
      <ul data-testid={testId}>
        {rows.map((r) => (
          <AmountLine key={`${r.id}:${r.values ? 'set' : 'unset'}`} row={r} fields={fields} canEdit={canEdit} onSave={onSave} onRemove={onRemove} testId={testId} />
        ))}
      </ul>
    </>
  );
}

export const FARE_FIELDS: AmountField[] = [
  { key: 'oneWayPaisa', label: 'One way', minPaisa: 1 },
  { key: 'roundTripPaisa', label: 'Round trip', minPaisa: 1 },
  { key: 'extraDayPaisa', label: 'Extra day', minPaisa: 0 },
];
export const PRICE_FIELDS: AmountField[] = [{ key: 'pricePaisa', label: 'Price', minPaisa: 1 }];

export function ActiveBadge({ active, on = 'Active', off = 'Inactive' }: { active: boolean; on?: string; off?: string }) {
  return (
    <span className={cn('inline-flex rounded-pill px-2.5 py-0.5 text-xs font-semibold', active ? 'bg-success-tint text-success' : 'bg-field text-secondary')}>{active ? on : off}</span>
  );
}
