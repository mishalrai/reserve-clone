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

/** Past this many pixels the page counts as scrolled. */
const THRESHOLD = 8;
/** Height of the site header the form is pinned under, and the Search button that hangs below the form. */
const HEADER_PX = 64;
const OVERHANG_PX = 32;

/** A list, calendar or sheet belonging to the form is open. */
const hasOpenPopover = (root: HTMLElement): boolean => root.querySelector('[data-popover], [role="combobox"][aria-expanded="true"], [aria-haspopup][aria-expanded="true"]') !== null;

type Mode =
  /** The form does not fit on this screen under the header: it stays an ordinary part of the page. */
  | 'plain'
  /** Pinned under the header and shown in full. */
  | 'full'
  /** Scrolled away from the top and not in use: folded into the compact bar. */
  | 'scrolled';

const subscribe = (cb: () => void) => {
  // Besides scrolling, anything that can open or close a list, or move focus in or out of the form.
  const win = ['scroll', 'resize'] as const;
  const doc = ['focusin', 'focusout', 'pointerup', 'keyup'] as const;
  win.forEach((type) => window.addEventListener(type, cb, { passive: true }));
  doc.forEach((type) => document.addEventListener(type, cb));
  return () => {
    win.forEach((type) => window.removeEventListener(type, cb));
    doc.forEach((type) => document.removeEventListener(type, cb));
  };
};

/**
 * The form never folds away from under someone who is using it: not while focus is inside it,
 * and not while one of its lists or pickers is open (reaching the bottom of a calendar can
 * scroll the page a little). It also needs to fit on the screen to be pinned at all.
 */
function readMode(): Mode {
  const root = document.getElementById('search');
  if (!root) return 'full';
  if (root.getBoundingClientRect().height + HEADER_PX + OVERHANG_PX > window.innerHeight) return 'plain';
  if (window.scrollY <= THRESHOLD) return 'full';
  if (root.contains(document.activeElement) || hasOpenPopover(root)) return 'full';
  return 'scrolled';
}
const serverMode = (): Mode => 'full';

/** A little longer than the unfold animation in globals.css (`--search-time`). */
const OPEN_MS = 440;

const START: SearchSummaryText = { tab: 'trips', where: 'Where to?', when: 'Any date', what: 'Any vehicle' };

/**
 * The search form as a band under the header (home page and results page), behaving like the
 * search on large travel sites:
 *
 * - At the top of the page the whole form is shown in a white band under the header.
 *   (On a screen too short to hold it, it stays an ordinary part of the page and never folds.)
 * - As soon as the page is scrolled, the band tucks away and a compact bar takes its place:
 *   in the middle of the header on wide screens, in a slim strip under it on phones.
 * - Pressing a part of the compact bar opens the whole form again, in place, over a dimmed
 *   page, with that part ready to use. Escape or a press on the dimmed page closes it; so does
 *   returning to the top.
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
  const mode = useSyncExternalStore(subscribe, readMode, serverMode);
  const scrolled = mode === 'scrolled';
  const [opened, setOpened] = useState(false);
  /** Set once the page has been scrolled: from then on the form folds and unfolds with movement. */
  const [animated, setAnimated] = useState(false);
  const [summary, setSummary] = useState<SearchSummaryText>(START);
  const band = useRef<HTMLDivElement>(null);

  const compact = scrolled && !opened;
  const overlaid = scrolled && opened;

  const open = useCallback((field: Field, gentle = false) => {
    setOpened(true);
    // Wait for the form to finish unfolding before moving into it: lists and pickers open below it.
    window.setTimeout(() => {
      const root = band.current;
      if (!root) return;
      // Asked for by another part of the page, not by a press on the bar: if the customer has
      // already started using the form, leave them where they are.
      if (gentle && root.contains(document.activeElement)) return;
      if (field === 'submit') {
        root.querySelector('form')?.requestSubmit();
        return;
      }
      const el = TARGET[field].map((sel) => root.querySelector<HTMLElement>(sel)).find(Boolean);
      el?.focus();
      // Pickers and selects open on a press; the place box opens on focus.
      if (field !== 'where') el?.click();
    }, OPEN_MS);
  }, []);

  useEffect(() => {
    const onScroll = () => {
      // Back at the top the form is simply there; forget that it was opened by hand.
      if (window.scrollY <= THRESHOLD) setOpened(false);
      else setAnimated(true);
    };
    const onOpen = (e: Event) => open(((e as CustomEvent<Field>).detail as Field | undefined) ?? 'when', true);
    // Scrolling the page by hand with nothing open means the customer has moved on: let go of
    // the field, so the form can fold away. (Scrolling done by the browser to show a control
    // does not come through here, so it never takes the form away.)
    const onGesture = (e: Event) => {
      const root = band.current;
      const active = document.activeElement;
      if (!root || !(active instanceof HTMLElement) || !root.contains(active) || hasOpenPopover(root)) return;
      if (e.target instanceof Node && root.contains(e.target)) return;
      active.blur();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('wheel', onGesture, { passive: true });
    window.addEventListener('touchmove', onGesture, { passive: true });
    window.addEventListener(OPEN_SEARCH, onOpen);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('wheel', onGesture);
      window.removeEventListener('touchmove', onGesture);
      window.removeEventListener(OPEN_SEARCH, onOpen);
    };
  }, [open]);

  useEffect(() => {
    if (!overlaid) return;
    // An open date picker or list takes Escape first and stops it; this only sees the next one.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpened(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [overlaid]);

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
        aria-labelledby={heading ? 'hero-title' : undefined}
        aria-label={heading ? undefined : 'Search'}
        className={cn('z-20', mode === 'plain' ? 'relative' : 'sticky top-16', compact && 'pointer-events-none')}
        data-testid="search-band"
        data-state={compact ? 'compact' : overlaid ? 'open' : 'full'}
      >
        {heading && (
          <h1 id="hero-title" className="sr-only">
            {heading}
          </h1>
        )}

        {/* The whole form, in a white band joined to the header. */}
        <div ref={band} inert={compact} data-hidden={compact} data-anim={animated} className="search-band border-b border-line/60 bg-surface shadow-card">
          <div id="search" className="mx-auto max-w-[1440px] px-4 md:px-8 xl:px-gutter">
            <SearchCard key={formKey} preset={preset} flat onSummary={setSummary} onSubmitted={() => setOpened(false)} />
          </div>
        </div>

        {/* Phones and tablets: the compact bar in a slim strip under the header. */}
        <div
          inert={!compact}
          data-hidden={!compact}
          className={cn('search-compact search-strip absolute inset-x-0 top-0 border-b border-line/60 bg-surface px-4 py-2 shadow-card lg:hidden', compact && 'pointer-events-auto')}
        >
          {bar}
        </div>
      </section>

      {/* Wide screens: the compact bar in the middle of the header. */}
      {slot &&
        createPortal(
          <div inert={!compact} data-hidden={!compact} className={cn('search-compact w-full max-w-[25rem] px-2 2xl:max-w-[34rem]', compact && 'pointer-events-auto')}>
            {bar}
          </div>,
          slot,
        )}

      {/* The page behind an opened form: dimmed, and a press on it closes the form. */}
      <div aria-hidden="true" onClick={() => setOpened(false)} data-hidden={!overlaid} className={cn('search-dim fixed inset-0 z-[15] bg-ink/25', !overlaid && 'pointer-events-none')} data-testid="search-overlay" />
    </>
  );
}
