'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useAuth } from '@/components/auth/auth-provider';
import { ACCOUNT_LINKS } from '@/components/layout/header';
import { Icon } from '@/components/ui/icons';
import { PageLoading } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/cn';

/** Account pages are for signed-in customers; everyone else is sent to sign in and back. */
export function AccountShell({ children }: { children: ReactNode }) {
  const { status, user, unread, leftByChoice, signOut } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();

  useEffect(() => {
    if (status !== 'anon') return;
    // Signing out goes home; arriving signed out (or losing the session) goes to sign in and back.
    router.replace(leftByChoice ? '/' : `/sign-in?next=${encodeURIComponent(pathname)}`);
  }, [status, leftByChoice, pathname, router]);

  if (status !== 'authed' || !user) {
    return (
      <div className="mx-auto max-w-[1280px] px-4 py-16" data-testid="account-guard">
        <PageLoading label={status === 'anon' ? (leftByChoice ? 'Signing you out…' : 'Taking you to sign in…') : 'Loading your account…'} />
      </div>
    );
  }

  const logout = async () => {
    try {
      await signOut();
      toast('You are signed out.', 'success');
    } catch {
      toast('We could not reach the server to finish signing you out. This page is signed out, and we will finish as soon as you are back online. If this is a shared device, check your connection and reload before leaving.', 'error');
    }
  };

  return (
    <div className="mx-auto grid max-w-[1280px] grid-cols-[minmax(0,1fr)] gap-6 px-4 py-8 md:px-8 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="min-w-0 self-start rounded-card bg-surface p-2 shadow-card lg:sticky lg:top-20 lg:p-3">
        <p className="hidden truncate px-3 pb-2 pt-1 text-sm font-bold lg:block">{user.fullName}</p>
        <nav aria-label="Account" className="no-scrollbar relative flex gap-1 overflow-x-auto lg:flex-col">
          {ACCOUNT_LINKS.map((l) => {
            const active = pathname === l.href || pathname.startsWith(`${l.href}/`);
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? 'page' : undefined}
                data-testid={`account-nav-${l.href.split('/').pop()}`}
                className={cn('flex min-h-11 shrink-0 items-center gap-3 rounded-btn px-3 text-sm font-semibold', active ? 'bg-primary text-white' : 'text-secondary hover:bg-page hover:text-ink')}
              >
                <Icon name={l.icon} size={18} />
                {l.label}
                {l.href.endsWith('notifications') && unread > 0 && (
                  <span className={cn('rounded-pill px-1.5 text-xs font-bold', active ? 'bg-white text-primary' : 'bg-hot text-white')}>{unread > 99 ? '99+' : unread}</span>
                )}
              </Link>
            );
          })}
          <button type="button" onClick={logout} className="flex min-h-11 shrink-0 items-center gap-3 rounded-btn px-3 text-left text-sm font-semibold text-danger hover:bg-page" data-testid="account-logout">
            <Icon name="logout" size={18} />
            Log out
          </button>
        </nav>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
