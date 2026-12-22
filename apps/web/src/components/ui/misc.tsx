import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Icon, type IconName } from './icons';

export function Spinner({ size = 20, label }: { size?: number; label?: string }) {
  return (
    <span role={label ? 'status' : undefined} className="inline-flex items-center gap-2">
      <svg width={size} height={size} viewBox="0 0 24 24" className="animate-spin" aria-hidden="true">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
        <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
      {label && <span className="text-sm text-secondary">{label}</span>}
    </span>
  );
}

export function PageLoading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex min-h-48 items-center justify-center text-primary" data-testid="loading">
      <Spinner size={28} label={label} />
    </div>
  );
}

export function Card({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('rounded-card bg-surface shadow-card', className)} {...rest}>
      {children}
    </div>
  );
}

type Tone = 'neutral' | 'green' | 'blue' | 'red' | 'amber' | 'primary';
const tones: Record<Tone, string> = {
  neutral: 'bg-field text-secondary',
  green: 'bg-success-tint text-success',
  blue: 'bg-info-tint text-primary-dark',
  red: 'bg-danger-tint text-danger',
  amber: 'bg-warn-tint text-warn',
  primary: 'bg-primary text-white',
};

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-pill px-2.5 py-0.5 text-xs font-semibold', tones[tone], className)}>{children}</span>;
}

/** Inline message box. Errors are announced to assistive technology as they appear. */
export function Alert({
  tone = 'error',
  title,
  children,
  className,
  testId,
}: {
  tone?: 'error' | 'info' | 'success' | 'warn';
  title?: string;
  children?: ReactNode;
  className?: string;
  testId?: string;
}) {
  const style = {
    error: 'bg-danger-tint text-danger border-danger/30',
    info: 'bg-info-tint text-primary-dark border-primary/20',
    success: 'bg-success-tint text-success border-success/30',
    warn: 'bg-warn-tint text-warn border-warn/30',
  }[tone];
  const icon: IconName = tone === 'success' ? 'check' : tone === 'info' ? 'info' : 'alert';
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
      data-testid={testId}
      className={cn('flex gap-3 rounded-card border px-4 py-3 text-sm', style, className)}
    >
      <Icon name={icon} size={18} className="mt-0.5 shrink-0" />
      <div className="min-w-0 break-words">
        {title && <p className="font-bold">{title}</p>}
        {children && <div className={cn(title && 'mt-0.5', 'text-ink')}>{children}</div>}
      </div>
    </div>
  );
}

export function EmptyState({ icon = 'info', title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-card bg-surface px-6 py-12 text-center shadow-card" data-testid="empty-state">
      <span className="flex size-12 items-center justify-center rounded-full bg-tint text-primary">
        <Icon name={icon} size={24} />
      </span>
      <p className="text-lg font-bold">{title}</p>
      {children && <div className="max-w-md text-sm text-secondary">{children}</div>}
      {action}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-card bg-line/40', className)} aria-hidden="true" />;
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const btn = 'inline-flex min-h-10 items-center gap-1 rounded-btn border border-line bg-surface px-3 text-sm font-semibold text-primary disabled:text-muted disabled:opacity-70';
  return (
    <nav className="mt-6 flex items-center justify-center gap-3" aria-label="Pagination" data-testid="pagination">
      <button type="button" className={btn} disabled={page <= 1} onClick={() => onPage(page - 1)} data-testid="page-prev">
        <Icon name="chevronLeft" size={16} /> Previous
      </button>
      <span className="text-sm text-secondary" aria-live="polite">
        Page {page} of {pages}
      </span>
      <button type="button" className={btn} disabled={page >= pages} onClick={() => onPage(page + 1)} data-testid="page-next">
        Next <Icon name="chevronRight" size={16} />
      </button>
    </nav>
  );
}

/** A definition row used in summaries: label left, value right. */
export function Row({ label, children, strong, className }: { label: ReactNode; children: ReactNode; strong?: boolean; className?: string }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-4 py-1.5 text-sm', strong && 'text-base font-bold', className)}>
      <dt className={strong ? '' : 'text-secondary'}>{label}</dt>
      <dd className="text-right font-semibold">{children}</dd>
    </div>
  );
}
