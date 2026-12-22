'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Icon } from './icons';

/**
 * The surface every picker opens: a popover anchored to its control on wide screens, a bottom
 * sheet on phones. It is positioned against the viewport (`position: fixed`) so it is never
 * clipped by a scrolling dialog or table, and it stays in the control's own DOM subtree so it
 * keeps working inside a modal <dialog>.
 */

const NARROW = '(max-width: 639px)';
const GAP = 6;
const EDGE = 8;

const subscribeNarrow = (cb: () => void) => {
  const mq = window.matchMedia(NARROW);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};

/** True on phone-width screens, where pickers open as a bottom sheet. False while server rendering. */
export function useNarrow(): boolean {
  return useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia(NARROW).matches,
    () => false,
  );
}

export interface Placement {
  sheet: boolean;
  style: CSSProperties;
}

interface Options {
  /** Fixed width in px; omitted, the popover is as wide as its control. */
  width?: number;
  /** Never narrower than this many px. */
  minWidth?: number;
  /** Tallest the popover may be, in px. */
  maxHeight?: number;
  /** Roughly how tall the content is, in px: it opens upwards only when that does not fit below. */
  estimate?: number;
}

function place(anchor: HTMLElement, { width, minWidth = 0, maxHeight = 320, estimate }: Options): Placement {
  if (window.matchMedia(NARROW).matches) return { sheet: true, style: {} };
  const r = anchor.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const w = Math.min(Math.max(width ?? r.width, minWidth), vw - 2 * EDGE);
  const left = Math.min(Math.max(EDGE, r.left), vw - EDGE - w);
  const below = vh - r.bottom - GAP - EDGE;
  const above = r.top - GAP - EDGE;
  // Opens downwards unless the content does not fit there and there is more room above.
  if (below >= Math.min(maxHeight, estimate ?? maxHeight) || below >= above) {
    return { sheet: false, style: { left, top: r.bottom + GAP, width: w, maxHeight: Math.max(120, Math.min(maxHeight, below)) } };
  }
  return { sheet: false, style: { left, bottom: vh - r.top + GAP, width: w, maxHeight: Math.max(120, Math.min(maxHeight, above)) } };
}

export interface PopoverState {
  open: boolean;
  placement: Placement | null;
  /** Ref callback for the control the popover hangs from. */
  anchorRef: (el: HTMLElement | null) => void;
  /** Ref callback for the element that contains both the control and the popover. */
  wrapRef: (el: HTMLElement | null) => void;
  surfaceRef: (el: HTMLElement | null) => void;
  show: () => void;
  /** Closes. `true` hands focus back to the control; an element hands it to that element. */
  hide: (refocus?: boolean | HTMLElement | null) => void;
}

/**
 * Open state, placement and dismissal for one popover. Escape closes it (and only it, not a
 * dialog it sits in) and returns focus to the part of the control it was opened from; a press outside or
 * focus moving elsewhere closes it without moving focus.
 */
export function usePopover(options: Options & { onClose?: () => void } = {}): PopoverState {
  const anchor = useRef<HTMLElement | null>(null);
  const wrap = useRef<HTMLElement | null>(null);
  const surface = useRef<HTMLElement | null>(null);
  /** What in the control had focus when the popover opened: focus goes back there. */
  const opener = useRef<HTMLElement | null>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const opts = useRef(options);
  useEffect(() => {
    opts.current = options;
  });
  const open = placement !== null;

  const anchorRef = useCallback((el: HTMLElement | null) => void (anchor.current = el), []);
  const wrapRef = useCallback((el: HTMLElement | null) => void (wrap.current = el), []);
  const surfaceRef = useCallback((el: HTMLElement | null) => void (surface.current = el), []);

  const show = useCallback(() => {
    if (!anchor.current) return;
    const focused = document.activeElement;
    opener.current = focused instanceof HTMLElement && wrap.current?.contains(focused) ? focused : null;
    setPlacement(place(anchor.current, opts.current));
  }, []);
  const hide = useCallback((refocus?: boolean | HTMLElement | null) => {
    setPlacement(null);
    opts.current.onClose?.();
    if (refocus === true) (opener.current?.isConnected ? opener.current : (anchor.current?.querySelector<HTMLElement>('input') ?? anchor.current))?.focus();
    else if (refocus) refocus.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const reposition = (e?: Event) => {
      // Scrolling the popover's own list must not move it.
      if (e?.target instanceof Node && surface.current?.contains(e.target)) return;
      if (anchor.current) setPlacement(place(anchor.current, opts.current));
    };
    const outside = (e: Event) => {
      if (wrap.current && e.target instanceof Node && !wrap.current.contains(e.target)) hide();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      hide(true);
    };
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', key, true);
    };
  }, [open, hide]);

  return { open, placement, anchorRef, wrapRef, surfaceRef, show, hide };
}

/** The popover surface itself. Rendered only while open. */
export function Popover({
  placement,
  surfaceRef,
  onClose,
  title,
  children,
  className,
  testId,
  ...aria
}: {
  placement: Placement | null;
  surfaceRef: (el: HTMLElement | null) => void;
  /** Called with `true` when focus should go back to the control. */
  onClose: (refocus?: boolean) => void;
  /** Heading of the bottom sheet on phones. */
  title: ReactNode;
  children: ReactNode;
  className?: string;
  testId?: string;
  role?: 'dialog' | 'group';
  'aria-label'?: string;
  'aria-labelledby'?: string;
}) {
  const p = placement;
  if (!p) return null;
  if (!p.sheet) {
    return (
      <div ref={surfaceRef} data-popover="" data-testid={testId} style={p.style} className={cn('ctl-pop fixed z-[70] flex flex-col overflow-hidden rounded-card border border-line bg-surface text-ink shadow-pop', className)} {...aria}>
        {children}
      </div>
    );
  }
  return (
    <>
      <div className="fixed inset-0 z-[70] bg-ink/50" aria-hidden="true" onClick={() => onClose()} />
      <div
        ref={surfaceRef}
        data-popover=""
        data-testid={testId}
        className={cn('ctl-sheet fixed inset-x-0 bottom-0 z-[71] flex max-h-[min(80dvh,34rem)] flex-col overflow-hidden rounded-t-card bg-surface pb-[env(safe-area-inset-bottom)] text-ink shadow-pop', className)}
        {...aria}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line/60 py-1.5 pl-4 pr-1.5">
          <p className="min-w-0 truncate text-sm font-bold">{title}</p>
          <button type="button" onClick={() => onClose(true)} aria-label="Close" className="flex size-11 shrink-0 items-center justify-center rounded-full text-secondary hover:bg-field hover:text-ink">
            <Icon name="close" size={18} />
          </button>
        </div>
        {children}
      </div>
    </>
  );
}
