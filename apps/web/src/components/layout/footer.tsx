import Link from 'next/link';
import { SUPPORT_EMAIL, SUPPORT_PHONE, telHref } from '@/lib/config';
import { Logo } from './logo';

const GROUPS = [
  {
    title: 'Sawari',
    links: [
      { href: '/about', label: 'About us' },
      { href: '/how-it-works', label: 'How it works' },
      { href: '/hot-deals', label: 'Hot deals' },
    ],
  },
  {
    title: 'Help',
    links: [
      { href: '/faq', label: 'FAQs' },
      { href: '/contact', label: 'Contact us' },
      { href: '/account/bookings', label: 'My bookings' },
    ],
  },
  {
    title: 'Legal',
    links: [
      { href: '/terms', label: 'Terms and conditions' },
      { href: '/privacy', label: 'Privacy policy' },
    ],
  },
];

export function Footer() {
  return (
    <footer className="mt-16 bg-surface">
      <div className="mx-auto max-w-[1440px] px-4 pb-8 pt-12 md:px-8 md:pt-20 xl:px-[60px]">
        <div className="grid gap-10 md:grid-cols-[1.4fr_2fr]">
          <div>
            <Logo />
            <p className="mt-4 max-w-sm text-sm text-secondary">Cars, jeeps, vans and buses with trusted local drivers, booked in a few minutes for anywhere in Nepal.</p>
            <p className="mt-4 text-sm">
              <a href={telHref(SUPPORT_PHONE)} className="font-bold text-primary">
                {SUPPORT_PHONE}
              </a>
              <span className="mx-2 text-muted" aria-hidden="true">
                ·
              </span>
              <a href={`mailto:${SUPPORT_EMAIL}`} className="font-semibold text-primary">
                {SUPPORT_EMAIL}
              </a>
            </p>
          </div>
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3">
            {GROUPS.map((g) => (
              <nav key={g.title} aria-label={g.title}>
                <h2 className="text-base font-bold">{g.title}</h2>
                <ul className="mt-4 flex flex-col gap-3">
                  {g.links.map((l) => (
                    <li key={l.href}>
                      <Link href={l.href} className="rounded-btn text-sm text-secondary hover:text-primary" data-testid={`footer-${l.href.slice(1).replace(/\//g, '-')}`}>
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>
        <div className="mt-10 flex flex-col gap-2 border-t border-line/50 pt-6 text-sm text-secondary sm:flex-row sm:items-center sm:justify-between">
          <p>© 2026 Sawari. All rights reserved.</p>
          <p>Prices in Nepalese rupees. Times in Nepal time.</p>
        </div>
      </div>
    </footer>
  );
}
