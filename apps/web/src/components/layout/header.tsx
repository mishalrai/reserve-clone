'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { useAuth, signOutProblem } from '@/components/auth/auth-provider';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Icon, type IconName } from '@/components/ui/icons';
import { useToast } from '@/components/ui/toast';
import { useSettings } from '@/components/settings-provider';
import { telHref } from '@/lib/config';
import { useDismiss } from '@/lib/hooks';
import { Logo } from './logo';

export const ACCOUNT_LINKS: { href: string; label: string; icon: IconName }[] = [
  { href: '/account/notifications', label: 'Notifications', icon: 'bell' },
  { href: '/account/profile', label: 'My profile', icon: 'user' },
  { href: '/account/bookings', label: 'My bookings', icon: 'car' },
  { href: '/account/security', label: 'Password & security', icon: 'lock' },
];

const SITE_LINKS = [
  { href: '/hot-deals', label: 'Hot deals' },
  { href: '/how-it-works', label: 'How it works' },
  { href: '/faq', label: 'FAQ' },
  { href: '/contact', label: 'Contact' },
];

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'U';

export function Header() {
  const { status, user, unread, openAuth, signOut } = useAuth();
  const { supportPhone } = useSettings();
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const [menu, setMenu] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useDismiss(menuRef, menu, () => setMenu(false));

  const logout = async () => {
    setMenu(false);
    setDrawer(false);
    try {
      await signOut();
      toast('You are signed out.', 'success');
    } catch (e) {
      toast(signOutProblem(e), 'error');
    }
    if (pathname.startsWith('/checkout')) router.push('/');
  };

  return (
    <header className="sticky top-0 z-30 border-b border-line/50 bg-surface">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-btn focus:bg-primary focus:px-3 focus:py-2 focus:text-white">
        Skip to content
      </a>
      {/* Where a page may place something in the middle of the header (the home page's compact search). */}
      <div id="header-slot" className="pointer-events-none absolute inset-x-0 top-0 hidden h-16 items-center justify-center lg:flex" />
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 md:px-8 xl:px-gutter">
        <div className="flex items-center gap-8">
          <Logo />
          <nav aria-label="Main" data-header-nav="" className="hidden items-center gap-6 lg:flex">
            {SITE_LINKS.map((l) => (
              <Link key={l.href} href={l.href} className="rounded-btn text-sm font-semibold text-secondary hover:text-primary" aria-current={pathname === l.href ? 'page' : undefined}>
                {l.label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-2 md:gap-3">
          <a
            href={telHref(supportPhone)}
            className="hidden items-center gap-2 rounded-pill bg-tint px-4 py-2 text-sm font-bold text-primary-dark sm:inline-flex"
            data-testid="support-phone"
          >
            <Icon name="phone" size={16} />
            {supportPhone}
          </a>

          {status === 'loading' && <span className="h-10 w-24 animate-pulse rounded-btn bg-field" aria-hidden="true" />}

          {status === 'anon' && (
            <div className="hidden items-center gap-2 md:flex">
              <Button variant="ghost" onClick={() => openAuth('signin')} data-testid="header-signin">
                Sign in
              </Button>
              <Button onClick={() => openAuth('register')} data-testid="header-register">
                Register
              </Button>
            </div>
          )}

          {status === 'authed' && user && (
            <>
              <Link
                href="/account/notifications"
                className="relative flex size-11 items-center justify-center rounded-btn text-secondary hover:bg-field hover:text-primary"
                aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
                data-testid="header-bell"
              >
                <Icon name="bell" size={22} />
                {unread > 0 && (
                  <span className="absolute right-1 top-1 flex min-w-[18px] items-center justify-center rounded-pill bg-hot px-1 text-[11px] font-bold leading-[18px] text-white" data-testid="unread-count">
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </Link>
              <div ref={menuRef} className="relative hidden md:block">
                <button
                  type="button"
                  onClick={() => setMenu((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={menu}
                  // The spoken name starts with what is shown, so voice-control users can say what they see.
                  aria-label={`${initials(user.fullName)}, account menu for ${user.fullName}`}
                  className="flex size-11 items-center justify-center rounded-btn bg-primary text-sm font-bold text-white"
                  data-testid="account-menu"
                >
                  {initials(user.fullName)}
                </button>
                {menu && (
                  <div role="menu" aria-label="Account" className="absolute right-0 top-full z-40 mt-2 w-60 rounded-card border border-line/60 bg-surface py-2 shadow-pop">
                    <p className="truncate px-4 pb-2 text-xs text-secondary">{user.email}</p>
                    {ACCOUNT_LINKS.map((l) => (
                      <Link key={l.href} href={l.href} role="menuitem" onClick={() => setMenu(false)} className="flex items-center gap-3 px-4 py-2.5 text-sm font-semibold hover:bg-page">
                        <Icon name={l.icon} size={18} className="text-secondary" />
                        {l.label}
                      </Link>
                    ))}
                    <button type="button" role="menuitem" onClick={logout} className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-semibold text-danger hover:bg-page" data-testid="logout">
                      <Icon name="logout" size={18} />
                      Log out
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          <button
            type="button"
            onClick={() => setDrawer(true)}
            className="flex size-11 items-center justify-center rounded-btn text-ink hover:bg-field lg:hidden"
            aria-label="Open menu"
            data-testid="menu-toggle"
          >
            <Icon name="menu" size={24} />
          </button>
        </div>
      </div>

      <Dialog open={drawer} onClose={() => setDrawer(false)} title="Menu" variant="drawer" testId="mobile-menu">
        <nav aria-label="Mobile" className="flex flex-col gap-1">
          {status === 'authed' && user && (
            <>
              <p className="truncate pb-1 text-sm font-bold">{user.fullName}</p>
              {ACCOUNT_LINKS.map((l) => (
                <Link key={l.href} href={l.href} onClick={() => setDrawer(false)} className="flex min-h-11 items-center gap-3 rounded-btn px-2 text-sm font-semibold hover:bg-page">
                  <Icon name={l.icon} size={18} className="text-secondary" />
                  {l.label}
                </Link>
              ))}
              <hr className="my-2 border-line/60" />
            </>
          )}
          {SITE_LINKS.map((l) => (
            <Link key={l.href} href={l.href} onClick={() => setDrawer(false)} className="flex min-h-11 items-center rounded-btn px-2 text-sm font-semibold hover:bg-page">
              {l.label}
            </Link>
          ))}
          <a href={telHref(supportPhone)} className="flex min-h-11 items-center gap-3 rounded-btn px-2 text-sm font-bold text-primary">
            <Icon name="phone" size={18} />
            {supportPhone}
          </a>
          <hr className="my-2 border-line/60" />
          {status === 'anon' && (
            <div className="flex flex-col gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setDrawer(false);
                  openAuth('signin');
                }}
                data-testid="drawer-signin"
              >
                Sign in
              </Button>
              <Button
                onClick={() => {
                  setDrawer(false);
                  openAuth('register');
                }}
                data-testid="drawer-register"
              >
                Register
              </Button>
            </div>
          )}
          {status === 'authed' && (
            <button type="button" onClick={logout} className="flex min-h-11 items-center gap-3 rounded-btn px-2 text-left text-sm font-semibold text-danger hover:bg-page">
              <Icon name="logout" size={18} />
              Log out
            </button>
          )}
        </nav>
      </Dialog>
    </header>
  );
}
