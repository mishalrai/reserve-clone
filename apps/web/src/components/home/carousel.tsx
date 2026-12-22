'use client';

import { Children, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '@/components/ui/icons';

/** A row of cards that scrolls sideways: four across on wide screens, with round arrow buttons. */
export function Carousel({ label, children }: { label: string; children: ReactNode }) {
  const track = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });

  const measure = useCallback(() => {
    const el = track.current;
    if (!el) return;
    setEdges({ start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
  }, []);

  const count = Children.count(children);
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const frame = requestAnimationFrame(measure);
    el.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  }, [measure, count]);

  const move = (dir: 1 | -1) => {
    const el = track.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.9, behavior: 'smooth' });
  };
  const arrow = 'absolute top-1/2 z-10 hidden size-11 -translate-y-1/2 items-center justify-center rounded-full bg-surface text-primary shadow-pop hover:bg-tint disabled:hidden sm:flex';

  return (
    <div className="relative min-w-0" role="group" aria-roledescription="carousel" aria-label={label}>
      <button type="button" className={`${arrow} -left-3`} onClick={() => move(-1)} disabled={edges.start} aria-label="Previous" data-testid="carousel-prev">
        <Icon name="chevronLeft" />
      </button>
      <ul ref={track} tabIndex={0} className="no-scrollbar relative -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-4 pt-1 md:mx-0 md:px-0">
        {Children.map(children, (child) => (
          <li className="w-[82%] shrink-0 snap-start sm:w-[calc((100%-1rem)/2)] lg:w-[calc((100%-2rem)/3)] xl:w-[calc((100%-3rem)/4)]">{child}</li>
        ))}
      </ul>
      <button type="button" className={`${arrow} -right-3`} onClick={() => move(1)} disabled={edges.end} aria-label="Next" data-testid="carousel-next">
        <Icon name="chevronRight" />
      </button>
    </div>
  );
}
