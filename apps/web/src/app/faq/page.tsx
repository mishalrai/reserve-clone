import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '@/components/ui/icons';
import { fallbackFaqs } from '@/content/fallback';
import { loadFaqs } from '@/lib/content';
import { loadSettings } from '@/lib/settings.server';

export const metadata: Metadata = { title: 'Frequently asked questions' };
export const dynamic = 'force-dynamic';

export default async function FaqPage() {
  const [remote, settings] = await Promise.all([loadFaqs(), loadSettings()]);
  const faqs = remote ?? fallbackFaqs(settings);
  return (
    <article className="mx-auto max-w-3xl px-4 py-10" data-testid="content-faq" data-source={remote ? 'api' : 'fallback'}>
      <h1 className="text-3xl font-extrabold md:text-4xl">Frequently asked questions</h1>
      <p className="mt-3 text-lg text-secondary">Quick answers about booking, paying and cancelling.</p>
      <div className="mt-6 flex flex-col gap-2">
        {faqs.map((f, i) => (
          <details key={`${i}-${f.question}`} className="group rounded-card bg-surface shadow-card" data-testid="faq-item">
            <summary className="flex min-h-14 list-none items-center justify-between gap-4 rounded-card px-5 py-3 text-base font-bold [&::-webkit-details-marker]:hidden">
              {f.question}
              <Icon name="chevronDown" size={18} className="shrink-0 text-primary transition-transform group-open:rotate-180" />
            </summary>
            <p className="whitespace-pre-line px-5 pb-5 text-[15px] leading-7 text-ink/90">{f.answer}</p>
          </details>
        ))}
      </div>
      <p className="mt-8 text-sm text-secondary">
        Still stuck?{' '}
        <Link href="/contact" className="font-semibold text-primary underline">
          Contact us
        </Link>
        .
      </p>
    </article>
  );
}
