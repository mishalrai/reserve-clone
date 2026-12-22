import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: { default: 'Admin', template: '%s · Sawari admin' }, robots: { index: false, follow: false } };

/**
 * The admin area has its own chrome. The customer header and footer from the root layout are
 * taken out of rendering (and so out of the tab order and the accessibility tree) while an
 * admin page is mounted.
 */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <style>{'body > header, body > footer { display: none !important; }'}</style>
      <div className="min-h-dvh bg-page" data-testid="admin-root">
        {children}
      </div>
    </>
  );
}
