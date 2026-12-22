'use client';

import { useState, type FormEvent } from 'react';
import { DataTable, FilterInput, PageHeader, Panel, type Column } from '@/components/admin/kit';
import { Require } from '@/components/admin/session';
import { adminError, dayToIso, saveBlob, titleCase, today } from '@/components/admin/util';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/misc';
import { api, fetchFile } from '@/lib/api';
import { METHOD_LABEL, STATUS_LABEL } from '@/lib/booking';
import { cn } from '@/lib/cn';
import { useQuery } from '@/lib/hooks';
import { formatMoney } from '@/lib/money';
import { DAY } from '@/lib/time';
import type { BookingStatus, PaymentMethod } from '@/lib/types';

const REPORTS = [
  { key: 'bookings', label: 'Bookings by day' },
  { key: 'revenue', label: 'Revenue' },
  { key: 'top-routes', label: 'Top routes' },
  { key: 'vehicle-utilisation', label: 'Vehicle utilisation' },
] as const;
type ReportKey = (typeof REPORTS)[number]['key'];

interface Totals {
  creditedPaisa: number;
  refundedPaisa: number;
  netPaisa: number;
}
interface BookingRow {
  day: string;
  status: string;
  count: number;
  totalPaisa: number;
}
interface RevenueRow extends Totals {
  day: string;
  method: string;
  payments: number;
  refunds: number;
}
interface RouteRow {
  fromCityId: string;
  toCityId: string;
  from: string;
  to: string;
  bookings: number;
  totalPaisa: number;
}
interface UtilRow {
  vehicleId: string;
  name: string;
  plateNumber: string;
  bookedHours: number;
  blockedHours: number;
  utilisation: number;
}
interface ReportData {
  rows?: (BookingRow | RevenueRow | RouteRow)[];
  items?: UtilRow[];
  total?: Totals;
  periodHours?: number;
}

const methodLabel = (m: string) => METHOD_LABEL[m as PaymentMethod] ?? titleCase(m);

const bookingCols: Column<BookingRow>[] = [
  { header: 'Day', cell: (r) => r.day, className: 'whitespace-nowrap' },
  { header: 'Status', cell: (r) => STATUS_LABEL[r.status as BookingStatus] ?? r.status },
  { header: 'Bookings', align: 'right', cell: (r) => r.count },
  { header: 'Total value', align: 'right', cell: (r) => formatMoney(r.totalPaisa) },
];
const revenueCols: Column<RevenueRow>[] = [
  { header: 'Day', cell: (r) => r.day, className: 'whitespace-nowrap' },
  { header: 'Method', cell: (r) => methodLabel(r.method) },
  { header: 'Payments', align: 'right', cell: (r) => r.payments },
  { header: 'Received', align: 'right', cell: (r) => formatMoney(r.creditedPaisa) },
  { header: 'Refunds', align: 'right', cell: (r) => r.refunds },
  { header: 'Refunded', align: 'right', cell: (r) => formatMoney(r.refundedPaisa) },
  { header: 'Net', align: 'right', cell: (r) => formatMoney(r.netPaisa) },
];
const routeCols: Column<RouteRow>[] = [
  { header: 'From', cell: (r) => r.from },
  { header: 'To', cell: (r) => r.to },
  { header: 'Bookings', align: 'right', cell: (r) => r.bookings },
  { header: 'Total value', align: 'right', cell: (r) => formatMoney(r.totalPaisa) },
];
const utilCols: Column<UtilRow>[] = [
  { header: 'Vehicle', cell: (r) => r.name },
  { header: 'Plate', cell: (r) => r.plateNumber, className: 'whitespace-nowrap' },
  { header: 'Booked hours', align: 'right', cell: (r) => r.bookedHours },
  { header: 'Blocked hours', align: 'right', cell: (r) => r.blockedHours },
  { header: 'Utilisation', align: 'right', cell: (r) => `${(r.utilisation * 100).toFixed(1)}%` },
];

function rangeProblem(from: string, to: string): string | null {
  const start = dayToIso(from);
  const end = dayToIso(to, 1);
  if (!start || !end) return 'Choose both dates';
  if (end <= start) return 'The range must end on or after the day it starts';
  if ((new Date(end).getTime() - new Date(start).getTime()) / DAY > 366) return 'The range can cover at most 366 days';
  return null;
}

function Reports() {
  const [report, setReport] = useState<ReportKey>('bookings');
  const [from, setFrom] = useState(today(-29));
  const [to, setTo] = useState(today());
  const [problem, setProblem] = useState<string | null>(null);
  const [run, setRun] = useState<{ report: ReportKey; from: string; to: string; n: number } | null>(null);
  const [csvBusy, setCsvBusy] = useState(false);
  const [csvError, setCsvError] = useState<string | null>(null);
  const q = useQuery(run ? `admin:report:${run.report}:${run.from}:${run.to}:${run.n}` : null, (signal) => api<ReportData>(`/admin/reports/${run!.report}`, { signal, query: { from: run!.from, to: run!.to } }));

  const check = (): boolean => {
    const p = rangeProblem(from, to);
    setProblem(p);
    return !p;
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (check()) setRun((r) => ({ report, from, to, n: (r?.n ?? 0) + 1 }));
  };
  const download = async () => {
    if (!check()) return;
    setCsvBusy(true);
    setCsvError(null);
    try {
      // The bearer token travels in the Authorization header; the file is saved from memory.
      const blob = await fetchFile(`/api/v1/admin/reports/${report}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&format=csv`);
      saveBlob(blob, `${report}_${from}_${to}.csv`);
    } catch (e) {
      setCsvError(adminError(e));
    }
    setCsvBusy(false);
  };

  const d = q.data;
  const caption = REPORTS.find((r) => r.key === run?.report)?.label ?? 'Report';
  const empty = 'Nothing happened in this period.';

  return (
    <>
      <Panel className="mb-5">
        <form onSubmit={submit} noValidate className="flex flex-col gap-4" data-testid="report-form">
          <div role="radiogroup" aria-label="Report" className="flex flex-wrap gap-2">
            {REPORTS.map((r) => (
              <button
                key={r.key}
                type="button"
                role="radio"
                aria-checked={report === r.key}
                onClick={() => setReport(r.key)}
                data-testid={`report-pick-${r.key}`}
                className={cn('min-h-10 rounded-pill border px-4 text-sm font-semibold', report === r.key ? 'border-primary bg-primary text-white' : 'border-line bg-surface text-secondary hover:text-ink')}
              >
                {r.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <FilterInput label="From" value={from} onChange={setFrom} testId="report-from" />
            <FilterInput label="To" value={to} onChange={setTo} testId="report-to" />
            <Button type="submit" size="sm" loading={q.loading} data-testid="report-run">
              Run report
            </Button>
            <Button size="sm" variant="outline" onClick={download} loading={csvBusy} data-testid="report-csv">
              Download CSV
            </Button>
          </div>
          <p className="text-xs text-secondary">Kathmandu calendar days, both included, at most 366 days.</p>
          {problem && <Alert testId="report-range-error">{problem}</Alert>}
          {csvError && <Alert testId="report-csv-error">The download failed. {csvError}</Alert>}
        </form>
      </Panel>

      {!run ? (
        <p className="rounded-card bg-surface px-5 py-10 text-center text-sm text-secondary shadow-card" data-testid="report-idle">
          Choose a report and a date range, then run it.
        </p>
      ) : (
        <div data-testid="report-result" data-report={run.report} aria-busy={q.loading}>
          <h2 className="mb-3 text-base font-bold">
            {caption}, {run.from} to {run.to}
          </h2>
          {run.report === 'revenue' && d?.total && (
            <p className="mb-3 text-sm" data-testid="report-total">
              Received {formatMoney(d.total.creditedPaisa)} · Refunded {formatMoney(d.total.refundedPaisa)} · <strong>Net {formatMoney(d.total.netPaisa)}</strong>
            </p>
          )}
          {run.report === 'vehicle-utilisation' && d?.periodHours != null && <p className="mb-3 text-sm text-secondary">The period is {d.periodHours} hours long.</p>}
          {run.report === 'bookings' && <DataTable<BookingRow> caption={caption} testId="report-table" columns={bookingCols} rows={q.loading ? undefined : (d?.rows as BookingRow[] | undefined)} error={q.error} onRetry={q.reload} rowKey={(r) => `${r.day}|${r.status}`} empty={empty} minWidth={480} />}
          {run.report === 'revenue' && <DataTable<RevenueRow> caption={caption} testId="report-table" columns={revenueCols} rows={q.loading ? undefined : (d?.rows as RevenueRow[] | undefined)} error={q.error} onRetry={q.reload} rowKey={(r) => `${r.day}|${r.method}`} empty={empty} minWidth={720} />}
          {run.report === 'top-routes' && <DataTable<RouteRow> caption={caption} testId="report-table" columns={routeCols} rows={q.loading ? undefined : (d?.rows as RouteRow[] | undefined)} error={q.error} onRetry={q.reload} rowKey={(r) => `${r.fromCityId}|${r.toCityId}`} empty={empty} minWidth={480} />}
          {run.report === 'vehicle-utilisation' && <DataTable<UtilRow> caption={caption} testId="report-table" columns={utilCols} rows={q.loading ? undefined : d?.items} error={q.error} onRetry={q.reload} rowKey={(r) => r.vehicleId} empty="There are no vehicles." minWidth={560} />}
        </div>
      )}
    </>
  );
}

export default function ReportsPage() {
  return (
    <>
      <PageHeader title="Reports" />
      <Require permission="reports.view">
        <Reports />
      </Require>
    </>
  );
}
