import type { Metadata } from 'next';
import { ContentPage } from '@/components/content/content-page';
import { Icon } from '@/components/ui/icons';
import { SUPPORT_EMAIL, SUPPORT_PHONE, telHref } from '@/lib/config';

export const metadata: Metadata = { title: 'Contact us' };
export const dynamic = 'force-dynamic';

export default function Page() {
  return (
    <ContentPage slug="contact">
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <a href={telHref(SUPPORT_PHONE)} className="flex items-center gap-4 rounded-card bg-surface p-5 shadow-card hover:shadow-pop" data-testid="contact-phone">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-tint text-primary">
            <Icon name="phone" size={24} />
          </span>
          <span className="min-w-0">
            <span className="block text-sm text-secondary">Call us</span>
            <span className="block truncate text-lg font-bold text-primary">{SUPPORT_PHONE}</span>
          </span>
        </a>
        <a href={`mailto:${SUPPORT_EMAIL}`} className="flex items-center gap-4 rounded-card bg-surface p-5 shadow-card hover:shadow-pop" data-testid="contact-email">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-tint text-primary">
            <Icon name="mail" size={24} />
          </span>
          <span className="min-w-0">
            <span className="block text-sm text-secondary">Email us</span>
            <span className="block truncate text-lg font-bold text-primary">{SUPPORT_EMAIL}</span>
          </span>
        </a>
      </div>
    </ContentPage>
  );
}
