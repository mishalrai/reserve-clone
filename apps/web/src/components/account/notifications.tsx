'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useAuth } from '@/components/auth/auth-provider';
import { Button } from '@/components/ui/button';
import { Alert, EmptyState, Pagination, Skeleton } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useNow, useQuery } from '@/lib/hooks';
import { formatDateTime, relativeTime } from '@/lib/time';
import type { NotificationItem, NotificationList } from '@/lib/types';

const PAGE_SIZE = 15;

export function Notifications() {
  const { refreshUnread } = useAuth();
  const toast = useToast();
  const now = useNow();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const query = useQuery(`notifications:${unreadOnly}:${page}`, (signal) => api<NotificationList>('/notifications', { signal, query: { unread: unreadOnly ? true : undefined, page, pageSize: PAGE_SIZE } }));
  const data = query.data;

  const markRead = async (n: NotificationItem) => {
    if (n.readAt) return;
    setBusy(n.id);
    try {
      await api(`/notifications/${n.id}/read`, { method: 'POST' });
      query.reload();
      refreshUnread();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const markAll = async () => {
    setBusy('all');
    try {
      await api('/notifications/read-all', { method: 'POST' });
      query.reload();
      refreshUnread();
      toast('All notifications marked as read.', 'success');
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const tab = (value: boolean, label: string, testId: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={unreadOnly === value}
      onClick={() => {
        setUnreadOnly(value);
        setPage(1);
      }}
      data-testid={testId}
      className={cn('rounded-tab px-4 py-2.5 text-sm font-bold', unreadOnly === value ? 'bg-primary text-white' : 'bg-surface text-secondary hover:bg-tint')}
    >
      {label}
    </button>
  );

  return (
    <section aria-labelledby="notifications-title">
      <h1 id="notifications-title" className="text-2xl font-extrabold">
        Notifications
      </h1>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Which notifications to show" className="flex gap-2">
          {tab(false, 'All notifications', 'notifications-all')}
          {tab(true, `Unread (${data?.unread ?? 0})`, 'notifications-unread')}
        </div>
        <Button variant="outline" size="sm" onClick={markAll} loading={busy === 'all'} disabled={!data?.unread} data-testid="notifications-read-all">
          Mark all as read
        </Button>
      </div>

      <div className="mt-4" aria-busy={query.loading}>
        {query.error ? (
          <div>
            <Alert title="Notifications could not be loaded">{errorMessage(query.error)}</Alert>
            <Button className="mt-4" variant="outline" onClick={query.reload}>
              Try again
            </Button>
          </div>
        ) : !data ? (
          <div className="flex flex-col gap-3" aria-hidden="true">
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
        ) : data.items.length === 0 ? (
          <EmptyState icon="bell" title={unreadOnly ? 'You are all caught up' : 'No notifications yet'}>
            {unreadOnly ? 'There is nothing unread.' : 'Booking confirmations and updates will appear here.'}
          </EmptyState>
        ) : (
          <>
            <ul className="flex flex-col gap-2" data-testid="notifications-list">
              {data.items.map((n) => (
                <li key={n.id} className={cn('flex flex-wrap items-start justify-between gap-3 rounded-card bg-surface p-4 shadow-card', !n.readAt && 'border-l-4 border-primary')} data-testid="notification-row" data-read={n.readAt ? 'true' : 'false'}>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold">
                      {!n.readAt && <span className="sr-only">Unread: </span>}
                      {n.title}
                    </p>
                    <p className="mt-0.5 break-words text-sm text-secondary">{n.body}</p>
                    <p className="mt-1 text-xs text-secondary">
                      <time dateTime={n.createdAt} title={formatDateTime(n.createdAt)}>
                        {now ? relativeTime(n.createdAt, now) : formatDateTime(n.createdAt)}
                      </time>
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {n.data?.bookingId && /^[A-Za-z0-9_-]{1,40}$/.test(n.data.bookingId) && (
                      <Link href={`/account/bookings/${n.data.bookingId}`} onClick={() => void markRead(n)} className="inline-flex min-h-9 items-center rounded-btn px-3 text-xs font-semibold text-primary hover:bg-tint/50" data-testid="notification-open">
                        View booking
                      </Link>
                    )}
                    {!n.readAt && (
                      <Button variant="outline" size="sm" loading={busy === n.id} onClick={() => markRead(n)} data-testid="notification-read">
                        Mark as read
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </>
        )}
      </div>
    </section>
  );
}
