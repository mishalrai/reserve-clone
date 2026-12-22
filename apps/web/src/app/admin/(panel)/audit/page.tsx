'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Mono, PagedTable, PageHeader, usePaged, FILTER_WIDE, FILTER } from '@/components/admin/kit';
import { Require, ROLE_LABEL, useAdmin } from '@/components/admin/session';
import type { AuditEntry } from '@/components/admin/types';
import { dayToIso } from '@/components/admin/util';
import { DateRangePicker, TextField } from '@/components/ui/controls';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/misc';
import { formatDateTime } from '@/lib/time';

interface Filters {
  action: string;
  targetType: string;
  targetId: string;
  actorId: string;
  from: string;
  to: string;
}
const EMPTY: Filters = { action: '', targetType: '', targetId: '', actorId: '', from: '', to: '' };

function Audit() {
  const { can } = useAdmin();
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [problem, setProblem] = useState<string | null>(null);
  const query = usePaged<AuditEntry>('/admin/audit-logs', { action: applied.action, targetType: applied.targetType, targetId: applied.targetId, actorId: applied.actorId, from: dayToIso(applied.from), to: dayToIso(applied.to, 1) }, { pageSize: 25 });
  const set = (key: keyof Filters) => (value: string) => setDraft((d) => ({ ...d, [key]: value }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next = { ...draft, action: draft.action.trim(), targetType: draft.targetType.trim(), targetId: draft.targetId.trim(), actorId: draft.actorId.trim() };
    // The same shapes the API accepts, so a typo is explained here rather than as a 400.
    const p =
      next.action && !/^[a-z0-9_.]{1,60}$/.test(next.action)
        ? 'Action can only contain lower-case letters, digits, dots and underscores, e.g. booking. or user.suspended'
        : next.targetType && !/^[A-Za-z]{1,40}$/.test(next.targetType)
          ? 'Target type is a single word, e.g. Booking'
          : next.targetId.length > 80 || next.actorId.length > 40
            ? 'That id is too long'
            : next.from && next.to && next.to < next.from
              ? 'The range must end on or after the day it starts'
              : null;
    setProblem(p);
    if (!p) setApplied(next);
  };

  return (
    <>
      <form onSubmit={submit} noValidate className="mb-4 flex flex-wrap items-end gap-3" data-testid="audit-filters">
        <TextField label="Action starts with" value={draft.action} onChange={(e) => set('action')(e.target.value)} wrapClassName={FILTER} data-testid="audit-action" />
        <TextField label="Target type" value={draft.targetType} onChange={(e) => set('targetType')(e.target.value)} wrapClassName={FILTER} data-testid="audit-target-type" />
        <TextField label="Target id" value={draft.targetId} onChange={(e) => set('targetId')(e.target.value)} wrapClassName={FILTER} data-testid="audit-target-id" />
        <TextField label="Actor id" value={draft.actorId} onChange={(e) => set('actorId')(e.target.value)} wrapClassName={FILTER} data-testid="audit-actor" />
        <DateRangePicker label="Dates" value={{ from: draft.from, to: draft.to }} onChange={(r) => setDraft((d) => ({ ...d, ...r }))} fromTestId="audit-from" toTestId="audit-to" wrapClassName={FILTER_WIDE} />
        <Button type="submit" size="sm" data-testid="audit-apply">
          Apply
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setDraft(EMPTY);
            setApplied(EMPTY);
            setProblem(null);
          }}
          data-testid="audit-clear"
        >
          Clear
        </Button>
      </form>
      {problem && (
        <Alert className="mb-4" testId="audit-filter-error">
          {problem}
        </Alert>
      )}
      <PagedTable<AuditEntry>
        query={query}
        caption="Audit log"
        testId="audit-table"
        rowKey={(a) => a.id}
        empty="No entries match these filters."
        minWidth={860}
        columns={[
          { header: 'When', cell: (a) => formatDateTime(a.createdAt), className: 'whitespace-nowrap' },
          { header: 'Action', cell: (a) => <Mono>{a.action}</Mono> },
          {
            header: 'By',
            cell: (a) =>
              a.actorId ? (
                <>
                  <span className="block">{a.actorRole ? (ROLE_LABEL[a.actorRole] ?? a.actorRole) : 'User'}</span>
                  {can('users.view') ? (
                    <Link href={`/admin/users/${a.actorId}`} className="text-primary hover:underline">
                      <Mono>{a.actorId}</Mono>
                    </Link>
                  ) : (
                    <Mono>{a.actorId}</Mono>
                  )}
                </>
              ) : (
                'System'
              ),
          },
          {
            header: 'Target',
            cell: (a) =>
              a.targetType ? (
                <>
                  <span className="block">{a.targetType}</span>
                  {a.targetId && <Mono>{a.targetId}</Mono>}
                </>
              ) : (
                '—'
              ),
          },
          { header: 'IP', cell: (a) => a.ip ?? '—' },
          {
            header: 'Details',
            cell: (a) =>
              a.meta && typeof a.meta === 'object' && Object.keys(a.meta).length > 0 ? (
                <details>
                  <summary className="text-xs font-semibold text-primary">Show</summary>
                  <pre className="mt-1 max-w-xs whitespace-pre-wrap break-all rounded-card bg-field p-2 text-xs">{JSON.stringify(a.meta, null, 2)}</pre>
                </details>
              ) : (
                '—'
              ),
          },
        ]}
      />
    </>
  );
}

export default function AuditPage() {
  return (
    <>
      <PageHeader title="Audit log" description="A read-only record of who did what. Entries cannot be edited or removed." />
      <Require permission="audit.view">
        <Audit />
      </Require>
    </>
  );
}
