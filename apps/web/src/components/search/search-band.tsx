'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { SearchCard, type SearchPreset, type SearchSummaryText } from './search-card';
import { VehicleArt } from './vehicle-art';
import { Icon } from '@/components/ui/icons';
import { cn } from '@/lib/cn';
import { useHydrated } from '@/lib/hooks';

export type SearchField = 'where' | 'when' | 'what' | 'submit';
type Field = SearchField;

/** Asks the search band on the page to open (it may be folded into the compact bar). `detail` names the field to start in. */
export const OPEN_SEARCH = 'mgo:open-search';
export const openSearch = (field: SearchField = 'where'): void => {
  window.dispatchEvent(new CustomEvent(OPEN_SEARCH, { detail: field }));
};

/**
 * Where to put the cursor when a part of the compact bar is pressed: the first of these that is
 * on the form and can be used. "Where" goes to the destination, since the pickup is usually set.
 */
const TARGET: Record<Exclude<Field, 'submit'>, string[]> = {
  where: ['[data-testid="search-to"]:not(:disabled)', '[data-testid="search-from"]', '[data-testid="search-city"]'],
  when: ['[data-testid="search-pickup-at"]', '[data-testid="search-pickup-date"]'],
  what: ['[data-testid="search-vehicle-type"]'],
};

/** Height of the site header, and of the Search button that hangs below the form. */
const HEADER_PX = 64;
const OVERHANG_PX = 28;
/** How long the form takes to unfold or fold when opened from the compact bar (`--search-time` in globals.css). */
const MOVE_MS = 420;

const subscribe = (cb: () => void) => {
  window.addEventListener('scroll', cb, { passive: true });
  window.addEventListener('resize', cb);
  return () => {
    window.removeEventListener('scroll', cb);
    window.removeEventListener('resize', cb);
  };
};
/**
 * True once the form's place on the page has scrolled up out of sight under the header. Until
 * then the form is simply part of the page and moves with it.
 */
const hasPassed = (): boolean => {
  const place = document.getElementById('search-place');
  return place !== null && place.getBoundingClientRect().bottom + OVERHANG_PX <= HEADER_PX;
};
const notPassed = () => false;

const START: SearchSummaryText = { tab: 'trips', where: 'Where to?', when: 'Any date', what: 'Any vehicle' };

/**
 * The search form as a band under the header (home page and results page), behaving like the
 * search on large travel sites:
 *
 * - The whole form is part of the page. Scrolling moves it up and away like anything else; it
 *   leaves no gap behind.
 * - Once it has gone out of sight, a compact bar appears in its stead: in the middle of the
 *   header on wide screens, in a slim strip under it on phones.
 * - Pressing a part of the compact bar brings the whole form down over a dimmed page, with that
 *   part ready to use. Escape, a press on the dimmed page, or scrolling back up to the form's own
 *   place puts it away again.
 *
 * The form is one instance throughout, so what has been filled in is never lost.
 */
export function SearchBand({
  preset,
  formKey,
  heading,
}: {
  preset?: SearchPreset;
  /** Changing this starts the form afresh from `preset` (a new preset, or a new search in the URL). */
  formKey: string | number;
  /** The page's main heading, for pages that have no other (read by screen readers and search engines only). */
  heading?: string;
}) {
  const hydrated = useHydrated();
  const passed = useSyncExternalStore(subscribe, hasPassed, notPassed);
  /** Brought down over the page from the compact bar: `closing` while it folds away again. */
  const [lifted, setLifted] = useState<'no' | 'open' | 'closing'>('no');
  /** The room the form takes on the page, kept while the form itself is lifted out over it. */
  const [room, setRoom] = useState<number | null>(null);
  const [summary, setSummary] = useState<SearchSummaryText>(START);
  const band = useRef<HTMLDivElement>(null);
  const timer = useRef<number | null>(null);

  const overlaid = passed && lifted !== 'no';
  const compact = passed && lifted !== 'open';

  const close = useCallback(() => {
    setLifted((now) => (now === 'open' ? 'closing' : now));
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setLifted((now) => (now === 'closing' ? 'no' : now)), MOVE_MS);
  }, []);

  const open = useCallback((field: Field, gentle = false) => {
    const root = band.current;
    if (!root) return;
    const use = () => {
      // Asked for by another part of the page, not by a press on the bar: if the customer has
      // already started using the form, leave them where they are.
      if (gentle && root.contains(document.activeElement)) return;
      if (field === 'submit') {
        root.querySelector('form')?.requestSubmit();
        return;
      }
      const el = TARGET[field].map((sel) => root.querySelector<HTMLElement>(sel)).find(Boolean);
      el?.focus({ preventScroll: true });
      // Pickers and selects open on a press; the place box opens on focus.
      if (field !== 'where') el?.click();
    };
    if (!hasPassed()) {
      // The form is on screen (or nearly): bring it fully into view where it stands.
      document.getElementById('search-place')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.setTimeout(use, 250);
      return;
    }
    if (timer.current) window.clearTimeout(timer.current);
    setRoom(root.offsetHeight);
    setLifted('open');
    // Wait for the form to finish unfolding before moving into it: lists and pickers open below it.
    window.setTimeout(use, MOVE_MS + 20);
  }, []);

  useEffect(() => {
    const onScroll = () => {
      // Scrolled back up to the form's own place: it is simply there again.
      if (!hasPassed()) setLifted('no');
    };
    const onOpen = (e: Event) => open(((e as CustomEvent<Field>).detail as Field | undefined) ?? 'when', true);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener(OPEN_SEARCH, onOpen);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener(OPEN_SEARCH, onOpen);
    };
  }, [open]);

  useEffect(() => {
    if (!overlaid || lifted !== 'open') return;
    // An open date picker or list takes Escape first and stops it; this only sees the next one.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [overlaid, lifted, close]);

  // Lets the header move its own links out of the way of the compact bar.
  useEffect(() => {
    if (!compact) return;
    document.body.dataset.compactSearch = 'true';
    return () => {
      delete document.body.dataset.compactSearch;
    };
  }, [compact]);

  const segment = 'flex min-w-0 items-center gap-2 px-3 text-sm hover:bg-page focus-visible:bg-page';
  const divider = <span aria-hidden="true" className="my-2.5 w-px shrink-0 bg-line" />;
  const bar = (
    <div role="search" aria-label="Search vehicles" className="flex h-11 w-full min-w-0 items-stretch overflow-hidden rounded-btn border border-line bg-surface shadow-card" data-testid="compact-search">
      <button type="button" onClick={() => open('where')} className={cn(segment, 'flex-1 font-bold')} data-testid="compact-where">
        <span aria-hidden="true" className="w-8 shrink-0">
          <VehicleArt />
        </span>
        <span className="truncate">{summary.where}</span>
      </button>
      {divider}
      <button type="button" onClick={() => open('when')} className={cn(segment, 'shrink-0 font-semibold text-secondary')} data-testid="compact-when">
        <span className="max-w-[11rem] truncate">{summary.when}</span>
      </button>
      <span aria-hidden="true" className="my-2.5 hidden w-px shrink-0 bg-line 2xl:block" />
      <button type="button" onClick={() => open('what')} className={cn(segment, 'hidden shrink-0 font-semibold text-secondary 2xl:flex')} data-testid="compact-what">
        <span className="max-w-[9rem] truncate">{summary.what}</span>
      </button>
      <span className="flex shrink-0 items-center pr-1.5">
        <button type="button" onClick={() => open('submit')} aria-label="Search vehicles" className="flex size-8 items-center justify-center rounded-btn bg-primary text-white hover:bg-primary-dark" data-testid="compact-submit">
          <Icon name="search" size={16} />
        </button>
      </span>
    </div>
  );

  const slot = hydrated ? document.getElementById('header-slot') : null;

  return (
    <>
      <section
        id="search-place"
        aria-labelledby={heading ? 'hero-title' : undefined}
        aria-label={heading ? undefined : 'Search'}
        // While the form is lifted out over the page, its place keeps its height so nothing below moves.
        style={overlaid && room ? { minHeight: room } : undefined}
        className="relative z-20"
        data-testid="search-band"
        data-state={overlaid && lifted === 'open' ? 'open' : compact ? 'compact' : 'full'}
      >
        {heading && (
          <h1 id="hero-title" className="sr-only">
            {heading}
          </h1>
        )}

        {/* The whole form, in a white band. Out of sight it cannot be tabbed into. */}
        <div
          ref={band}
          inert={passed && lifted !== 'open'}
          data-lifted={overlaid ? lifted : undefined}
          className={cn('search-band border-b border-line/60 bg-surface shadow-card', overlaid && 'fixed inset-x-0 top-16 z-20')}
        >
          <div id="search" className="mx-auto max-w-[1440px] px-4 md:px-8 xl:px-gutter">
            <SearchCard key={formKey} preset={preset} flat onSummary={setSummary} onSubmitted={close} />
          </div>
        </div>
      </section>

      {/* Phones and tablets: the compact bar in a slim strip under the header. */}
      <div inert={!compact} data-hidden={!compact} data-testid="compact-strip" className={cn('search-compact search-strip fixed inset-x-0 top-16 z-20 border-b border-line/60 bg-surface px-4 py-2 shadow-card lg:hidden', !compact && 'pointer-events-none')}>
        {bar}
      </div>

      {/* Wide screens: the compact bar in the middle of the header. */}
      {slot &&
        createPortal(
          <div inert={!compact} data-hidden={!compact} className={cn('search-compact w-full max-w-[25rem] px-2 2xl:max-w-[34rem]', compact && 'pointer-events-auto')}>
            {bar}
          </div>,
          slot,
        )}

      {/* The page behind a lifted form: dimmed, and a press on it puts the form away. */}
      <div aria-hidden="true" onClick={close} data-hidden={!(overlaid && lifted === 'open')} className={cn('search-dim fixed inset-0 z-[15] bg-ink/25', !(overlaid && lifted === 'open') && 'pointer-events-none')} data-testid="search-overlay" />
    </>
  );
}
