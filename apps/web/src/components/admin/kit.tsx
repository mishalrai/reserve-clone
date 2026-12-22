'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog as BaseDialog } from '@/components/ui/dialog';
import { fieldBox } from '@/components/ui/field';
import { Icon } from '@/components/ui/icons';
import { Alert, Pagination, Skeleton } from '@/components/ui/misc';
import { api, errorCode } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useQuery, type Query } from '@/lib/hooks';
import type { Paged } from '@/lib/types';
import { adminError, requestIdOf, type Rule } from './util';

// ───────────── page furniture ─────────────

export function PageHeader({ title, description, children, back }: { title: string; description?: ReactNode; children?: ReactNode; back?: { href: string; label: string } }) {
  const router = useRouter();
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {back && (
          <button type="button" onClick={() => router.push(back.href)} className="mb-1 inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline" data-testid="admin-back">
            <Icon name="chevronLeft" size={14} /> {back.label}
          </button>
        )}
        <h1 className="break-words text-2xl font-extrabold" data-testid="admin-page-title">
          {title}
        </h1>
        {description && <p className="mt-1 text-sm text-secondary">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Panel({ title, children, actions, className, testId }: { title?: string; children: ReactNode; actions?: ReactNode; className?: string; testId?: string }) {
  return (
    <section className={cn('min-w-0 rounded-card bg-surface p-4 shadow-card sm:p-5', className)} data-testid={testId}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-base font-bold">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** A failed load, with the API's reason. A lapsed second factor sends the person back to sign in. */
export function ErrorBox({ error, onRetry, title = 'This could not be loaded', testId }: { error: unknown; onRetry?: () => void; title?: string; testId?: string }) {
  const router = useRouter();
  const lapsed = errorCode(error) === 'MFA_REQUIRED';
  useEffect(() => {
    if (lapsed) router.replace('/admin/sign-in');
  }, [lapsed, router]);
  return (
    <div data-testid={testId ?? 'admin-error'}>
      <Alert title={title}>
        {adminError(error)}
        {requestIdOf(error) && (
          <span className="mt-1 block text-xs">
            Request id: <code data-testid="error-request-id">{requestIdOf(error)}</code>
          </span>
        )}
      </Alert>
      {onRetry && (
        <Button className="mt-3" variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

/** Filters above a table. */
export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="mb-4 flex flex-wrap items-end gap-3 [&>*]:min-w-0">{children}</div>;
}

/** A compact labelled select for filters. */
export function FilterSelect({
  label,
  value,
  onChange,
  options,
  all = 'All',
  testId,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  all?: string | null;
  testId?: string;
}) {
  const id = useId();
  return (
    <div className="w-full sm:w-44">
      <label htmlFor={id} className="mb-1 block text-xs font-semibold text-secondary">
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={cn(fieldBox, 'py-2')} data-testid={testId}>
        {all !== null && <option value="">{all}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function FilterInput({ label, value, onChange, type = 'date', testId, max, min }: { label: string; value: string; onChange: (value: string) => void; type?: 'date' | 'text'; testId?: string; max?: string; min?: string }) {
  const id = useId();
  return (
    <div className="w-full sm:w-44">
      <label htmlFor={id} className="mb-1 block text-xs font-semibold text-secondary">
        {label}
      </label>
      <input id={id} type={type} value={value} max={max} min={min} onChange={(e) => onChange(e.target.value)} className={cn(fieldBox, 'py-2')} data-testid={testId} />
    </div>
  );
}

/** Search that runs on Enter or the button, not on every keystroke. */
export function SearchBox({ label = 'Search', placeholder, onSearch, testId, maxLength = 60 }: { label?: string; placeholder?: string; onSearch: (term: string) => void; testId?: string; maxLength?: number }) {
  const id = useId();
  const [term, setTerm] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSearch(term.trim());
  };
  return (
    <form onSubmit={submit} role="search" className="w-full sm:w-72">
      <label htmlFor={id} className="mb-1 block text-xs font-semibold text-secondary">
        {label}
      </label>
      <div className="flex gap-2">
        <input id={id} type="search" value={term} maxLength={maxLength} placeholder={placeholder} onChange={(e) => setTerm(e.target.value)} className={cn(fieldBox, 'min-w-0 py-2')} data-testid={testId} />
        <Button type="submit" size="sm" variant="outline" aria-label={`Run ${label.toLowerCase()}`} data-testid={testId ? `${testId}-go` : undefined}>
          <Icon name="search" size={16} />
        </Button>
      </div>
    </form>
  );
}

// ───────────── tables ─────────────

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  align?: 'right';
  className?: string;
}

/** A table with its three other states: loading, failed, and nothing to show. */
export function DataTable<T>({
  caption,
  columns,
  rows,
  error,
  onRetry,
  rowKey,
  empty = 'Nothing to show.',
  testId = 'admin-table',
  busy,
  minWidth = 640,
}: {
  caption: string;
  columns: Column<T>[];
  rows: T[] | undefined;
  error?: unknown;
  onRetry?: () => void;
  rowKey: (row: T) => string;
  empty?: ReactNode;
  testId?: string;
  busy?: boolean;
  minWidth?: number;
}) {
  if (error) return <ErrorBox error={error} onRetry={onRetry} title={`${caption} could not be loaded`} testId={`${testId}-error`} />;
  if (!rows) {
    return (
      <div className="flex flex-col gap-2" role="status" aria-label={`Loading ${caption.toLowerCase()}`} data-testid={`${testId}-loading`}>
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
      </div>
    );
  }
  if (rows.length === 0) {
    return (
      <div className="rounded-card bg-surface px-5 py-10 text-center text-sm text-secondary shadow-card" data-testid={`${testId}-empty`}>
        {empty}
      </div>
    );
  }
  return (
    <div className={cn('max-w-full overflow-x-auto rounded-card bg-surface shadow-card', busy && 'opacity-60')} role="region" aria-label={caption} tabIndex={0} aria-busy={busy || undefined}>
      <table className="w-full border-collapse text-left text-sm" style={{ minWidth }} data-testid={testId}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line/70 text-xs uppercase tracking-wide text-secondary">
            {columns.map((c) => (
              <th key={c.header} scope="col" className={cn('px-3 py-2.5 font-semibold', c.align === 'right' && 'text-right')}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className="border-b border-line/40 last:border-0 hover:bg-page/70" data-testid={`${testId}-row`} data-row-id={rowKey(row)}>
              {columns.map((c) => (
                <td key={c.header} className={cn('px-3 py-2.5 align-top', c.align === 'right' && 'text-right tabular-nums', c.className)}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface PagedQuery<T> extends Query<Paged<T>> {
  page: number;
  setPage: (page: number) => void;
}

type Params = Record<string, string | number | boolean | null | undefined>;

/** A paginated list from the API. Changing a filter goes back to the first page. */
export function usePaged<T>(path: string, params: Params = {}, opts: { pageSize?: number; enabled?: boolean } = {}): PagedQuery<T> {
  const pageSize = opts.pageSize ?? 20;
  const filterKey = `${path}?${JSON.stringify(params)}`;
  const [at, setAt] = useState({ filterKey, page: 1 });
  const page = at.filterKey === filterKey ? at.page : 1;
  const query = useQuery<Paged<T>>(opts.enabled === false ? null : `${filterKey}#${page}/${pageSize}`, (signal) => api<Paged<T>>(path, { signal, query: { ...params, page, pageSize } }));
  return { ...query, page, setPage: (p: number) => setAt({ filterKey, page: p }) };
}

export function PagedTable<T>({ query, ...table }: { query: PagedQuery<T> } & Omit<Parameters<typeof DataTable<T>>[0], 'rows' | 'error' | 'onRetry' | 'busy'>) {
  const data = query.data;
  return (
    <>
      <DataTable<T> {...table} rows={data?.items} error={query.error} onRetry={query.reload} busy={query.loading && !!data} />
      {data && !query.error && (
        <>
          <p className="mt-2 text-xs text-secondary" data-testid={`${table.testId ?? 'admin-table'}-total`}>
            {data.total} in total
          </p>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={query.setPage} />
        </>
      )}
    </>
  );
}

/** Small text buttons inside table rows. */
export function RowAction({ children, onClick, danger, testId, disabled }: { children: ReactNode; onClick: () => void; danger?: boolean; testId?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className={cn('inline-flex min-h-8 items-center rounded-btn px-2 text-xs font-semibold hover:bg-field disabled:opacity-50', danger ? 'text-danger' : 'text-primary')}
    >
      {children}
    </button>
  );
}

export const Actions = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap justify-end gap-1">{children}</div>;

// ───────────── dialogs ─────────────

/**
 * The shared dialog, mounted only while open, that hands focus back to the control that opened
 * it when it goes away (the shared one is removed from the page before it can do so itself).
 */
export function Dialog(props: Omit<Parameters<typeof BaseDialog>[0], 'open'>) {
  const [opener] = useState<Element | null>(() => (typeof document === 'undefined' ? null : document.activeElement));
  useEffect(
    () => () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    },
    [opener],
  );
  return <BaseDialog open {...props} />;
}

/** A confirmation step for anything that changes or removes something. API refusals are shown as sent. */
export function ConfirmDialog({
  title,
  children,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger,
  onConfirm,
  onClose,
  testId = 'confirm',
}: {
  title: string;
  children?: ReactNode;
  confirmLabel?: string;
  /** What the way out is called; "Keep it" reads better when the action itself is a cancellation. */
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => Promise<unknown>;
  onClose: () => void;
  testId?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Focus starts on Cancel, so Enter never confirms by accident.
    footerRef.current?.querySelector('button')?.focus();
  }, []);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (e) {
      setError(adminError(e));
      setBusy(false);
    }
  };
  return (
    <Dialog
      onClose={busy ? () => {} : onClose}
      title={title}
      size="sm"
      testId={`${testId}-dialog`}
      footer={
        <div ref={footerRef} className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy} data-testid={`${testId}-cancel`}>
            {cancelLabel}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={run} loading={busy} data-testid={`${testId}-yes`}>
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="text-sm text-ink">{children}</div>
      {error && (
        <Alert className="mt-4" testId="action-error">
          {error}
        </Alert>
      )}
    </Dialog>
  );
}

/**
 * A dialog holding one form. `onSubmit` returns false when the fields did not pass the client
 * checks (the dialog stays open); a thrown API error is shown above the buttons.
 */
export function FormDialog({
  title,
  children,
  submitLabel = 'Save',
  cancelLabel = 'Cancel',
  danger,
  onSubmit,
  onClose,
  size = 'md',
  testId = 'form',
}: {
  title: string;
  children: ReactNode;
  submitLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onSubmit: () => Promise<boolean | void>;
  onClose: () => void;
  size?: 'sm' | 'md' | 'lg';
  testId?: string;
}) {
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('input:not([type=hidden]):not(:disabled), select:not(:disabled), textarea:not(:disabled)')?.focus();
  }, []);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const ok = await onSubmit();
      if (ok === false) {
        setBusy(false);
        formRef.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus();
        return;
      }
      onClose();
    } catch (err) {
      setError(adminError(err));
      setBusy(false);
    }
  };
  return (
    <Dialog
      onClose={busy ? () => {} : onClose}
      title={title}
      size={size}
      testId={`${testId}-dialog`}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy} data-testid={`${testId}-cancel`}>
            {cancelLabel}
          </Button>
          <Button type="submit" form={formId} variant={danger ? 'danger' : 'primary'} loading={busy} data-testid={`${testId}-submit`}>
            {submitLabel}
          </Button>
        </div>
      }
    >
      <form id={formId} ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {children}
        {error && <Alert testId="action-error">{error}</Alert>}
      </form>
    </Dialog>
  );
}

// ───────────── forms ─────────────

type Values = Record<string, string | boolean>;

/** Field state with per-field rules that mirror the API's DTOs. */
export function useFields<T extends Values>(initial: T) {
  const [v, setV] = useState<T>(initial);
  const [errs, setErrs] = useState<Partial<Record<keyof T, string>>>({});
  const set = <K extends keyof T>(key: K, value: T[K]) => {
    setV((prev) => ({ ...prev, [key]: value }));
    setErrs((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };
  /** Props for a text-like control. */
  const text = <K extends keyof T>(key: K) => ({
    value: v[key] as string,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => set(key, e.target.value as T[K]),
    error: errs[key] ?? null,
  });
  /** Props for a checkbox. */
  const check = <K extends keyof T>(key: K) => ({
    checked: v[key] as boolean,
    onChange: (e: ChangeEvent<HTMLInputElement>) => set(key, e.target.checked as T[K]),
  });
  /** Runs the rules; returns true when every field passes. */
  const validate = (rules: Partial<Record<keyof T, Rule | false | null | undefined>>): boolean => {
    const next: Partial<Record<keyof T, string>> = {};
    for (const key of Object.keys(rules) as (keyof T)[]) {
      const rule = rules[key];
      if (!rule) continue;
      const problem = rule(String(v[key] ?? ''));
      if (problem) next[key] = problem;
    }
    setErrs(next);
    return Object.keys(next).length === 0;
  };
  return { v, set, text, check, errs, setErrs, validate, setAll: setV };
}

/** Two-column grid for form fields that collapses on small screens. */
export const Grid = ({ children, cols = 2 }: { children: ReactNode; cols?: 2 | 3 }) => (
  <div className={cn('grid grid-cols-1 gap-4', cols === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>{children}</div>
);

export const Mono = ({ children }: { children: ReactNode }) => <span className="break-all font-mono text-xs">{children}</span>;
