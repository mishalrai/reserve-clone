import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';

/**
 * A deliberately small Markdown renderer for content pages: headings, paragraphs, lists,
 * bold, italic and links. It builds React elements only, so nothing from the content source
 * is ever inserted as HTML.
 */

const safeHref = (href: string): string | null => (/^(https?:\/\/|mailto:|tel:)/i.test(href) || (href.startsWith('/') && !href.startsWith('//')) ? href : null);

function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = `${keyBase}-${i++}`;
    if (m[1] !== undefined) out.push(<strong key={key}>{m[1]}</strong>);
    else if (m[2] !== undefined) out.push(<em key={key}>{m[2]}</em>);
    else {
      const href = safeHref(m[4] ?? '');
      if (!href) out.push(m[3]);
      else if (href.startsWith('/'))
        out.push(
          <Link key={key} href={href} className="font-semibold text-primary underline">
            {m[3]}
          </Link>,
        );
      else
        out.push(
          <a key={key} href={href} rel="noopener noreferrer" className="font-semibold text-primary underline">
            {m[3]}
          </a>,
        );
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ source }: { source: string }) {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let k = 0;

  const flushPara = () => {
    if (!para.length) return;
    const key = `p${k++}`;
    blocks.push(
      <p key={key} className="mt-3 text-[15px] leading-7 text-ink/90">
        {inline(para.join(' '), key)}
      </p>,
    );
    para = [];
  };
  const flushList = () => {
    if (!list) return;
    const key = `l${k++}`;
    const items = list.items.map((item, i) => <li key={`${key}-${i}`}>{inline(item, `${key}-${i}`)}</li>);
    blocks.push(
      list.ordered ? (
        <ol key={key} className="mt-3 list-decimal space-y-1.5 pl-6 text-[15px] leading-7 text-ink/90">
          {items}
        </ol>
      ) : (
        <ul key={key} className="mt-3 list-disc space-y-1.5 pl-6 text-[15px] leading-7 text-ink/90">
          {items}
        </ul>
      ),
    );
    list = null;
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (!line.trim()) {
      flushPara();
      flushList();
    } else if (heading) {
      flushPara();
      flushList();
      const key = `h${k++}`;
      const level = heading[1]!.length;
      // The page title is the only h1; content headings start at h2.
      blocks.push(
        level <= 2 ? (
          <h2 key={key} className="mt-8 text-xl font-bold">
            {inline(heading[2]!, key)}
          </h2>
        ) : (
          <h3 key={key} className="mt-6 text-base font-bold">
            {inline(heading[2]!, key)}
          </h3>
        ),
      );
    } else if (bullet || numbered) {
      flushPara();
      const ordered = Boolean(numbered);
      if (list && list.ordered !== ordered) flushList();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? numbered)![1]!);
    } else {
      flushList();
      para.push(line.trim());
    }
  }
  flushPara();
  flushList();
  return <Fragment>{blocks}</Fragment>;
}
