'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { signOutProblem, useAuth } from '@/components/auth/auth-provider';
import { Button, LinkButton } from '@/components/ui/button';
import { Icon } from '@/components/ui/icons';
import { PageLoading } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/cn';
import { Dialog } from './kit';
import { NAV } from './nav';
import { AdminSessionProvider, isStaffRole, ROLE_LABEL, type AdminMe } from './session';

/** Shown to signed-in customers who open an admin address. Nothing admin is requested for them. */
export function NotAvailable() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-4 text-center" data-testid="admin-not-available">
      <h1 className="text-2xl font-extrabold">Not available</h1>
      <p className="text-sm text-secondary">This area is for Sawari staff. Your account does not have access to it.</p>
      <LinkButton href="/">Back to the site</LinkButton>
    </div>
  );
}

function NavLinks({ me, pathname, onNavigate }: { me: AdminMe; pathname: string; onNavigate?: () => void }) {
  const granted = new Set(me.permissions ?? []);
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => granted.has(i.permission)) })).filter((g) => g.items.length > 0);
  return (
    <nav aria-label="Admin sections" className="flex flex-col gap-4" data-testid="admin-nav">
      {groups.map((g) => (
        <div key={g.label ?? 'top'}>
          {g.label && <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-secondary">{g.label}</p>}
          <ul className="flex flex-col gap-0.5">
            {g.items.map((i) => {
              const active = i.href === '/admin' ? pathname === '/admin' : pathname === i.href || pathname.startsWith(`${i.href}/`);
              return (
                <li key={i.key}>
                  <Link
                    href={i.href}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    data-testid={`admin-nav-${i.key}`}
                    className={cn('flex min-h-10 items-center gap-3 rounded-btn px-3 text-sm font-semibold', active ? 'bg-primary text-white' : 'text-secondary hover:bg-page hover:text-ink')}
                  >
                    <Icon name={i.icon} size={18} />
                    {i.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/**
 * Guard and chrome for every admin page except sign-in. Admin pages mount only for a staff
 * session whose second factor has been verified; everyone else is sent to sign in.
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const { status, user, signOut } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const [drawer, setDrawer] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const me = user as AdminMe | null;
  const staff = isStaffRole(me?.role);
  const ready = status === 'authed' && !!me && staff && me.mfaVerified;
  const mustSignIn = status === 'anon' || (status === 'authed' && staff && !me?.mfaVerified);

  useEffect(() => {
    if (!mustSignIn) return;
    const next = pathname && pathname !== '/admin' ? `?next=${encodeURIComponent(pathname)}` : '';
    router.replace(`/admin/sign-in${next}`);
  }, [mustSignIn, pathname, router]);

  if (status === 'authed' && me && !staff) return <NotAvailable />;
  if (!ready || !me) {
    return (
      <div className="flex min-h-dvh items-center justify-center" data-testid="admin-guard">
        <PageLoading label={mustSignIn ? 'Taking you to sign in…' : 'Checking your session…'} />
      </div>
    );
  }

  const logout = async () => {
    setLeaving(true);
    try {
      await signOut();
      toast('You are signed out.', 'success');
    } catch (e) {
      toast(signOutProblem(e), 'error');
    }
  };

  return (
    <AdminSessionProvider me={me}>
      <a href="#admin-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-btn focus:bg-primary focus:px-3 focus:py-2 focus:text-white">
        Skip to content
      </a>
      <div className="flex min-h-dvh">
        <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 overflow-y-auto border-r border-line/50 bg-surface px-3 py-4 lg:block" data-testid="admin-sidebar">
          <Link href="/admin" className="mb-5 flex items-center gap-2 px-3 text-lg font-extrabold text-primary">
            Sawari <span className="rounded-pill bg-tint px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-primary-dark">Admin</span>
          </Link>
          <NavLinks me={me} pathname={pathname} />
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-line/50 bg-surface px-4 py-2.5 sm:px-6" data-testid="admin-topbar">
            <button
              type="button"
              className="flex size-10 shrink-0 items-center justify-center rounded-btn text-secondary hover:bg-field lg:hidden"
              onClick={() => setDrawer(true)}
              aria-label="Open navigation"
              aria-expanded={drawer}
              data-testid="admin-menu"
            >
              <Icon name="menu" />
            </button>
            <span className="text-base font-extrabold text-primary lg:hidden">Sawari Admin</span>
            <div className="ml-auto flex min-w-0 items-center gap-3">
              <div className="min-w-0 text-right leading-tight">
                <p className="truncate text-sm font-bold" data-testid="admin-user-name">
                  {me.fullName}
                </p>
                <p className="truncate text-xs text-secondary" data-testid="admin-user-role">
                  {ROLE_LABEL[me.role] ?? me.role}
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={logout} loading={leaving} data-testid="admin-sign-out">
                <Icon name="logout" size={16} />
                <span className="hidden sm:inline">Sign out</span>
                <span className="sr-only sm:hidden">Sign out</span>
              </Button>
            </div>
          </header>
          <div id="admin-main" tabIndex={-1} className="min-w-0 flex-1 px-4 py-6 outline-none sm:px-6" data-testid="admin-content">
            <div className="mx-auto min-w-0 max-w-[1280px]">
              <Suspense fallback={<PageLoading />}>{children}</Suspense>
            </div>
          </div>
        </div>
      </div>
      {drawer && (
        <Dialog onClose={() => setDrawer(false)} title="Sawari Admin" variant="drawer" testId="admin-drawer">
          <NavLinks me={me} pathname={pathname} onNavigate={() => setDrawer(false)} />
        </Dialog>
      )}
    </AdminSessionProvider>
  );
}
