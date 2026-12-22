'use client';

import type { ReactNode } from 'react';
import { useSettings } from '@/components/settings-provider';
import { Icon } from '@/components/ui/icons';
import { telHref } from '@/lib/config';

/** The support phone number as a `tel:` link. With children, they are shown and the number follows them. */
export function SupportPhone({ className, testId, children }: { className?: string; testId?: string; children?: ReactNode }) {
  const { supportPhone } = useSettings();
  return (
    <a href={telHref(supportPhone)} className={className} data-testid={testId}>
      {children}
      {supportPhone}
    </a>
  );
}

export function SupportEmail({ className, testId, children }: { className?: string; testId?: string; children?: ReactNode }) {
  const { supportEmail } = useSettings();
  return (
    <a href={`mailto:${supportEmail}`} className={className} data-testid={testId}>
      {children}
      {supportEmail}
    </a>
  );
}

/** "call +977… or email …", for error messages that end by pointing at support. */
export function SupportLine({ className }: { className?: string }) {
  const linkClass = 'font-bold text-primary underline';
  return (
    <span className={className} data-testid="support-line">
      call <SupportPhone className={linkClass} /> or email <SupportEmail className={linkClass} />
    </span>
  );
}

/** The two large cards on the contact page. */
export function ContactCards() {
  const { supportPhone, supportEmail } = useSettings();
  const card = 'flex items-center gap-4 rounded-card bg-surface p-5 shadow-card hover:shadow-pop';
  const item = (href: string, icon: 'phone' | 'mail', label: string, value: string, testId: string) => (
    <a href={href} className={card} data-testid={testId}>
      <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-tint text-primary">
        <Icon name={icon} size={24} />
      </span>
      <span className="min-w-0">
        <span className="block text-sm text-secondary">{label}</span>
        <span className="block truncate text-lg font-bold text-primary">{value}</span>
      </span>
    </a>
  );
  return (
    <div className="mt-6 grid gap-4 sm:grid-cols-2">
      {item(telHref(supportPhone), 'phone', 'Call us', supportPhone, 'contact-phone')}
      {item(`mailto:${supportEmail}`, 'mail', 'Email us', supportEmail, 'contact-email')}
    </div>
  );
}
