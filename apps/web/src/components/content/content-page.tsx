import type { ReactNode } from 'react';
import { fallbackPages } from '@/content/fallback';
import { loadPage } from '@/lib/content';
import { Markdown } from '@/lib/markdown';
import { loadSettings } from '@/lib/settings.server';
import { formatDate } from '@/lib/time';

/** An information page: the published version if the content service has one, else our built-in copy. */
export async function ContentPage({ slug, children }: { slug: string; children?: ReactNode }) {
  const [remote, settings] = await Promise.all([loadPage(slug), loadSettings()]);
  // Our own copy takes its figures (lead time, hold, refund tiers) from the public settings.
  const fallback = fallbackPages(settings)[slug]!;
  const title = remote?.title ?? fallback.title;
  const updated = remote ? remote.updatedAt : `${fallback.updated}T00:00:00+05:45`;
  return (
    <article className="mx-auto max-w-3xl px-4 py-10" data-testid={`content-${slug}`} data-source={remote ? 'api' : 'fallback'}>
      <header>
        <h1 className="text-3xl font-extrabold md:text-4xl">{title}</h1>
        {!remote && <p className="mt-3 text-lg text-secondary">{fallback.intro}</p>}
        {updated && <p className="mt-2 text-xs text-secondary">Last updated {formatDate(updated)}</p>}
      </header>
      <div className="mt-6 rounded-card bg-surface px-5 pb-8 pt-2 shadow-card md:px-8">
        <Markdown source={remote?.bodyMd ?? fallback.bodyMd} />
      </div>
      {children}
    </article>
  );
}
