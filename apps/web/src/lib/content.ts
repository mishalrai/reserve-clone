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

export async function loadFaqs(): Promise<{ question: string; answer: string }[] | null> {
  const j = await getJson('/content/faqs');
  const list = Array.isArray(j) ? j : j && typeof j === 'object' && Array.isArray((j as { items?: unknown }).items) ? (j as { items: unknown[] }).items : null;
  if (!list) return null;
  const faqs = list
    .filter((f): f is { question: string; answer: string } => !!f && typeof f === 'object' && typeof (f as { question?: unknown }).question === 'string' && typeof (f as { answer?: unknown }).answer === 'string')
    .map((f) => ({ question: f.question, answer: f.answer }));
  return faqs.length ? faqs : null;
}
