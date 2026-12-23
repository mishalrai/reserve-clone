'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from './icons';
import type { PickedLocation } from './location-autocomplete';
import { Spinner } from './misc';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDismiss } from '@/lib/hooks';
import type { LocationRef, Paged } from '@/lib/types';

const TYPE_LABEL: Record<LocationRef['type'], string> = { CITY: 'City', AIRPORT: 'Airport', HOTEL: 'Hotel', LANDMARK: 'Landmark' };

interface HalfProps {
  label: string;
  placeholder: string;
  value: PickedLocation | null;
  onChange: (value: PickedLocation | null) => void;
  excludeId?: string;
  disabled?: boolean;
  disabledText?: string;
  error?: string | null;
  testId: string;
  /** Which edge of the half the suggestion list lines up with. */
  align: 'start' | 'end';
}

/**
 * One half of the route box: a small upper-case label over the chosen place in bold capitals.
 * It is a search-as-you-type combobox (the same ARIA pattern as the standard place field), so
 * it can be typed into, arrowed through and chosen from with the keyboard.
 */
function RouteHalf({ label, placeholder, value, onChange, excludeId, disabled, disabledText, error, testId, align }: HalfProps) {
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<LocationRef[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [active, setActive] = useState(-1);
  const request = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useDismiss(wrap, open, () => setOpen(false));
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const load = (term: string, delay: number) => {
    if (timer.current) clearTimeout(timer.current);
    const mine = ++request.current;
    setStatus('loading');
    timer.current = setTimeout(() => {
      api<Paged<LocationRef>>('/locations', { query: { search: term.trim().slice(0, 60), exclude: excludeId, pageSize: 10 } }).then(
        (res) => {
          if (mine !== request.current) return;
          setItems(res.items);
          setActive(res.items.length ? 0 : -1);
          setStatus('idle');
        },
        () => {
          if (mine !== request.current) return;
          setItems([]);
          setStatus('error');
        },
      );
    }, delay);
  };

  const choose = (item: LocationRef) => {
    onChange({ id: item.id, name: item.name, district: item.district });
    setText('');
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        load(value ? '' : text, 0);
        return;
      }
      if (!items.length) return;
      setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
    } else if (e.key === 'Enter' && open) {
      const item = items[active];
      if (item) {
        e.preventDefault();
        choose(item);
      }
    }
  };

  return (
    <div
      ref={wrap}
      className={cn(
        'relative min-w-0 px-3.5 py-2 transition-colors has-[:focus-visible]:bg-tint/40',
        error && 'bg-danger-tint/60',
        disabled && 'bg-field',
        // Leave room for the swap button that sits on the divider.
        align === 'start' ? 'pr-5 sm:pr-7' : 'pl-6 sm:pl-7',
      )}
    >
      <label htmlFor={id} className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-secondary">
        {label}
      </label>
      <div className="flex items-center gap-1.5 text-[13px] font-extrabold uppercase tracking-wide text-ink sm:text-[15px]">
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open && active >= 0 ? `${id}-opt-${active}` : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-err` : undefined}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          placeholder={disabled && disabledText ? disabledText : placeholder}
          value={disabled ? '' : value ? value.name : text}
          data-testid={testId}
          data-location-id={value?.id ?? ''}
          onFocus={(e) => {
            e.currentTarget.select();
            setOpen(true);
            load(value ? '' : text, 0);
          }}
          onChange={(e) => {
            if (value) onChange(null);
            setText(e.target.value);
            setOpen(true);
            load(e.target.value, 250);
          }}
          onKeyDown={onKeyDown}
          className="ctl-input min-h-7 truncate uppercase placeholder:text-sm placeholder:font-semibold placeholder:normal-case placeholder:tracking-normal disabled:text-secondary"
        />
        <Icon name="chevronDown" size={14} className={cn('hidden shrink-0 text-secondary transition-transform sm:block', open && 'rotate-180')} />
      </div>
      {/* Hangs below the box, so the box keeps its height when a message appears. */}
      <p id={`${id}-err`} role="alert" className={cn('text-xs font-medium text-danger', error ? cn('absolute top-full mt-1 flex items-center gap-1 whitespace-nowrap', align === 'end' ? 'left-6 sm:left-7' : 'left-3.5') : 'sr-only')}>
        {error && <Icon name="alert" size={14} className="shrink-0" />}
        {error}
      </p>

      <ul
        id={`${id}-list`}
        role="listbox"
        aria-label={label}
        hidden={!open}
        className={cn(
          'absolute top-full z-40 mt-1.5 max-h-72 w-[min(20rem,calc(100vw-3rem))] overflow-y-auto rounded-card border border-line bg-surface py-1 shadow-pop',
          align === 'end' ? 'right-0' : 'left-0',
        )}
        data-testid={`${testId}-options`}
      >
        {open && status === 'loading' && !items.length && (
          <li role="presentation" className="px-4 py-3 text-primary">
            <Spinner size={16} label="Searching…" />
          </li>
        )}
        {open && status === 'error' && (
          <li role="presentation" className="px-4 py-3 text-sm text-danger">
            Places could not be loaded. Keep typing to try again.
          </li>
        )}
        {open && status === 'idle' && !items.length && (
          <li role="presentation" className="px-4 py-3 text-sm text-secondary">
            No places match. Try a city, airport or hotel name.
          </li>
        )}
        {open &&
          items.map((item, i) => (
            <li
              key={item.id}
              id={`${id}-opt-${i}`}
              role="option"
              aria-selected={i === active}
              // Keeps focus in the input so choosing with the mouse does not blur it first.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(item)}
              onMouseEnter={() => setActive(i)}
              data-testid="location-option"
              className={cn('flex min-h-11 cursor-pointer items-center justify-between gap-3 px-3.5 py-2', i === active && 'bg-tint/70')}
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{item.name}</span>
                <span className="block truncate text-xs text-secondary">{item.district}</span>
              </span>
              <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-secondary">{TYPE_LABEL[item.type]}</span>
            </li>
          ))}
      </ul>
    </div>
  );
}

interface RoutePickerProps {
  from: PickedLocation | null;
  to: PickedLocation | null;
  onFrom: (value: PickedLocation | null) => void;
  onTo: (value: PickedLocation | null) => void;
  onSwap: () => void;
  /** Services with no destination (self-drive) grey out the right-hand half. */
  destinationDisabled?: boolean;
  fromError?: string | null;
  toError?: string | null;
  /** Wording and test ids for uses other than the search form (the hot deals filter). */
  fromPlaceholder?: string;
  toPlaceholder?: string;
  fromTestId?: string;
  toTestId?: string;
}

/**
 * Origin and destination as one box: two halves with a swap button on the divider between
 * them. Swapping is offered whenever there is something to swap.
 */
export function RoutePicker({
  from,
  to,
  onFrom,
  onTo,
  onSwap,
  destinationDisabled,
  fromError,
  toError,
  fromPlaceholder = 'Pickup city, airport, hotel',
  toPlaceholder = 'Where to?',
  fromTestId = 'search-from',
  toTestId = 'search-to',
}: RoutePickerProps) {
  const canSwap = !destinationDisabled && Boolean(from || to);
  return (
    <div
      // Stacked above other fields, a message needs room under the box; in a single row it already has it.
      className={cn('relative grid h-full grid-cols-2 divide-x divide-line rounded-card border border-line bg-surface', (fromError || toError) && 'mb-[1.125rem] @[68rem]:mb-0')}
      role="group"
      aria-label="Route"
      data-testid="route-picker"
    >
      <RouteHalf label="Origin" placeholder={fromPlaceholder} value={from} onChange={onFrom} error={fromError} testId={fromTestId} align="start" />
      <RouteHalf
        label="Destination"
        placeholder={toPlaceholder}
        value={destinationDisabled ? null : to}
        onChange={onTo}
        excludeId={from?.id}
        disabled={destinationDisabled}
        disabledText="No destination"
        error={toError}
        testId={toTestId}
        align="end"
      />
      <button
        type="button"
        onClick={onSwap}
        disabled={!canSwap}
        aria-label="Swap origin and destination"
        title="Swap origin and destination"
        data-testid="route-swap"
        className="absolute left-1/2 top-1/2 z-10 flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-btn bg-ink text-white shadow-card transition-transform hover:bg-primary active:scale-95 disabled:bg-muted"
      >
        <Icon name="swap" size={16} />
      </button>
    </div>
  );
}
