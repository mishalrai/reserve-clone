import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { loadPage } from '@/lib/content';
import { Markdown } from '@/lib/markdown';
import { formatDate } from '@/lib/time';

// Pages created in the admin dashboard at an address of their own. The built-in pages
// (about, terms, …) have their own routes, which take precedence over this one.
export const dynamic = 'force-dynamic';

const SLUG = /^[a-z0-9-]{2,60}$/;

const load = (slug: string) => (SLUG.test(slug) ? loadPage(slug) : Promise.resolve(null));

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const page = await load((await params).slug);
  return page ? { title: page.title } : {};
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = await load(slug);
  // Unpublished, unknown, or the content service is unreachable: there is nothing of ours to show.
  if (!page) notFound();
  return (
    <article className="mx-auto max-w-3xl px-4 py-10" data-testid={`content-${slug}`} data-source="api">
      <header>
        <h1 className="text-3xl font-extrabold md:text-4xl">{page.title}</h1>
        {page.updatedAt && <p className="mt-2 text-xs text-secondary">Last updated {formatDate(page.updatedAt)}</p>}
      </header>
      <div className="mt-6 rounded-card bg-surface px-5 pb-8 pt-2 shadow-card md:px-8">
        <Markdown source={page.bodyMd} />
      </div>
    </article>
  );
}
