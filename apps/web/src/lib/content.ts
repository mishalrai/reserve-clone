import 'server-only';

const API_ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:4000';

async function getJson(path: string): Promise<unknown> {
  try {
    const res = await fetch(`${API_ORIGIN}/api/v1${path}`, { cache: 'no-store', signal: AbortSignal.timeout(4000), headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export interface ContentPage {
  title: string;
  bodyMd: string;
  updatedAt: string | null;
}

/** A published page from the content service, or null when there is none (or it is unreachable). */
export async function loadPage(slug: string): Promise<ContentPage | null> {
  const j = (await getJson(`/content/pages/${encodeURIComponent(slug)}`)) as Record<string, unknown> | null;
  if (!j || typeof j !== 'object') return null;
  const body = typeof j.bodyMd === 'string' ? j.bodyMd : typeof j.body === 'string' ? j.body : null;
  if (typeof j.title !== 'string' || !body || !body.trim()) return null;
  return { title: j.title, bodyMd: body, updatedAt: typeof j.updatedAt === 'string' ? j.updatedAt : null };
}

/** The API's largest page; the FAQ list is read in pages of this size until there are no more. */
const FAQ_PAGE_SIZE = 100;
/** A stop for the loop, far above any real FAQ list. */
const FAQ_MAX_PAGES = 20;

/**
 * Every published FAQ, in the API's order. Null when there are none or the service cannot be
 * reached, including when it fails part-way: a list with a hole in it would be worse than our
 * built-in answers.
 */
export async function loadFaqs(): Promise<{ question: string; answer: string }[] | null> {
  const all: unknown[] = [];
  for (let page = 1; page <= FAQ_MAX_PAGES; page++) {
    const j = await getJson(`/content/faqs?page=${page}&pageSize=${FAQ_PAGE_SIZE}`);
    if (Array.isArray(j)) {
      all.push(...j);
      break;
    }
    const items = j && typeof j === 'object' && Array.isArray((j as { items?: unknown }).items) ? (j as { items: unknown[] }).items : null;
    if (!items) return null;
    all.push(...items);
    const total = (j as { total?: unknown }).total;
    if (items.length === 0 || typeof total !== 'number' || all.length >= total) break;
  }
  const seen = new Set<string>();
  const faqs = all
    .filter((f): f is { id?: unknown; question: string; answer: string } => !!f && typeof f === 'object' && typeof (f as { question?: unknown }).question === 'string' && typeof (f as { answer?: unknown }).answer === 'string')
    // A row that moved between two page reads is shown once.
    .filter((f) => {
      const key = typeof f.id === 'string' ? f.id : `${f.question}\n${f.answer}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((f) => ({ question: f.question, answer: f.answer }));
  return faqs.length ? faqs : null;
}
