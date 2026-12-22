'use client';

import Link from 'next/link';
import { DataTable, ErrorBox, Mono, PageHeader, Panel } from '@/components/admin/kit';
import { Require, ROLE_LABEL, useAdmin } from '@/components/admin/session';
import { Skeleton } from '@/components/ui/misc';
import { api } from '@/lib/api';
import { useQuery } from '@/lib/hooks';
import { formatMoney } from '@/lib/money';
import { formatDateTime } from '@/lib/time';

interface Counts {
  total: number;
  byStatus: Record<string, number>;
}
interface Totals {
  creditedPaisa: number;
  refundedPaisa: number;
  netPaisa: number;
}
interface AuditRow {
  id: string;
  actorId: string | null;
  actorRole: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  createdAt: string;
}
interface Summary {
  asOf: string;
  bookings: { today: Counts; thisWeek: Counts };
  pendingConfirmations: number;
  pendingRefunds: number;
  refundsAwaitingSettlement: number;
  pendingDocumentReviews: number;
  activeVehicles: number;
  revenue?: { today: Totals; thisMonth: Totals };
  recentAudit?: AuditRow[];
}

function Stat({ label, value, href, hint, testId }: { label: string; value: string | number; href?: string | null; hint?: string; testId: string }) {
  const body = (
    <>
      <p className="text-xs font-semibold uppercase tracking-wide text-secondary">{label}</p>
      <p className="mt-1 text-2xl font-extrabold tabular-nums" data-testid={`${testId}-value`}>
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-secondary">{hint}</p>}
      {href && <p className="mt-2 text-xs font-semibold text-primary">Open →</p>}
    </>
  );
  const cls = 'block min-w-0 rounded-card bg-surface p-4 shadow-card';
  return href ? (
    <Link href={href} className={`${cls} transition-shadow hover:shadow-pop`} data-testid={testId}>
      {body}
    </Link>
  ) : (
    <div className={cls} data-testid={testId}>
      {body}
    </div>
  );
}

function Dashboard() {
  const { can } = useAdmin();
  const q = useQuery('admin:dashboard', (signal) => api<Summary>('/admin/dashboard', { signal }));
  const d = q.data;
  if (q.error) return <ErrorBox error={q.error} onRetry={q.reload} title="The dashboard could not be loaded" testId="dashboard-error" />;
  if (!d) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" role="status" aria-label="Loading dashboard" data-testid="dashboard-loading">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6" data-testid="dashboard">
      <p className="text-xs text-secondary">As of {formatDateTime(d.asOf)} (Kathmandu time)</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Bookings today" value={d.bookings.today.total} href={can('bookings.view') ? '/admin/bookings' : null} testId="dash-bookings-today" />
        <Stat label="Bookings this week" value={d.bookings.thisWeek.total} testId="dash-bookings-week" />
        <Stat label="Active vehicles" value={d.activeVehicles} href={can('vehicles.view') ? '/admin/fleet/vehicles?status=ACTIVE' : null} testId="dash-active-vehicles" />
        {d.revenue && <Stat label="Net revenue today" value={formatMoney(d.revenue.today.netPaisa)} hint={`This month ${formatMoney(d.revenue.thisMonth.netPaisa)}`} href={can('reports.view') ? '/admin/reports' : null} testId="dash-revenue" />}
      </div>
      <div>
        <h2 className="mb-3 text-base font-bold">Waiting for someone</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Bookings to confirm" value={d.pendingConfirmations} href={can('bookings.view') ? '/admin/bookings?status=PENDING_CONFIRMATION' : null} testId="dash-pending-confirmations" />
          <Stat label="Refunds to decide" value={d.pendingRefunds} href={can('refunds.view') ? '/admin/finance/refunds?status=REQUESTED' : null} testId="dash-pending-refunds" />
          <Stat label="Refunds to settle" value={d.refundsAwaitingSettlement} href={can('refunds.view') ? '/admin/finance/refunds?status=APPROVED' : null} testId="dash-refunds-settle" />
          <Stat label="Documents to review" value={d.pendingDocumentReviews} href={can('verification.review') ? '/admin/verification' : null} testId="dash-pending-documents" />
        </div>
      </div>
      {d.revenue && (
        <Panel title="Revenue" testId="dash-revenue-panel">
          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
            {(
              [
                ['Today', d.revenue.today],
                ['This month', d.revenue.thisMonth],
              ] as const
            ).map(([label, t]) => (
              <div key={label}>
                <dt className="font-bold">{label}</dt>
                <dd className="mt-1 text-secondary">
                  Received {formatMoney(t.creditedPaisa)} · Refunded {formatMoney(t.refundedPaisa)} · <span className="font-bold text-ink">Net {formatMoney(t.netPaisa)}</span>
                </dd>
              </div>
            ))}
          </dl>
        </Panel>
      )}
      {d.recentAudit && (
        <div data-testid="dash-audit">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-base font-bold">Recent activity</h2>
            {can('audit.view') && (
              <Link href="/admin/audit" className="text-sm font-semibold text-primary hover:underline">
                Full audit log
              </Link>
            )}
          </div>
          <DataTable<AuditRow>
            caption="Recent audit entries"
            testId="dash-audit-table"
            rows={d.recentAudit}
            rowKey={(r) => r.id}
            empty="Nothing has been recorded yet."
            columns={[
              { header: 'When', cell: (r) => formatDateTime(r.createdAt), className: 'whitespace-nowrap' },
              { header: 'Action', cell: (r) => <Mono>{r.action}</Mono> },
              { header: 'By', cell: (r) => (r.actorRole ? (ROLE_LABEL[r.actorRole] ?? r.actorRole) : 'System') },
              { header: 'Target', cell: (r) => (r.targetType ? `${r.targetType}${r.targetId ? ` ${r.targetId}` : ''}` : '—'), className: 'break-all' },
            ]}
          />
        </div>
      )}
    </div>
  );
}

export default function DashboardPage() {
  return (
    <>
      <PageHeader title="Dashboard" />
      <Require permission="dashboard.view">
        <Dashboard />
      </Require>
    </>
  );
}
