'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useDismiss } from '@/lib/hooks';
import type { LocationRef, Paged } from '@/lib/types';
import { FieldShell, describedBy, useControlSize, useFieldIds, type ControlSize } from './field';
import { Icon } from './icons';
import { Spinner } from './misc';

export interface PickedLocation {
  id: string;
  name: string;
  district?: string;
}

interface Props {
  label: string;
  placeholder?: string;
  value: PickedLocation | null;
  onChange: (value: PickedLocation | null) => void;
  /** A location that must not be offered (the pickup, when choosing a destination). */
  excludeId?: string;
  disabled?: boolean;
  disabledText?: string;
  error?: string | null;
  hint?: string;
  size?: ControlSize;
  testId?: string;
}

const TYPE_LABEL: Record<LocationRef['type'], string> = { CITY: 'City', AIRPORT: 'Airport', HOTEL: 'Hotel', LANDMARK: 'Landmark' };

/** Search-as-you-type place picker following the ARIA combobox pattern. */
export function LocationAutocomplete({ label, placeholder, value, onChange, excludeId, disabled, disabledText, error, hint, size, testId }: Props) {
  const ids = useFieldIds();
  const id = ids.id;
  const sz = useControlSize(size);
  const wrap = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<LocationRef[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [active, setActive] = useState(-1);
  const request = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // While a place is chosen the box shows its name; otherwise whatever is being typed.
  const shown = value ? value.name : text;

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
    <FieldShell ids={ids} label={label} hint={hint} error={error} size={sz} labelFor={id}>
      <div ref={wrap} className="relative">
        <div className="ctl" data-size={sz} data-invalid={error ? true : undefined} data-disabled={disabled || undefined}>
          <Icon name="pin" size={18} className="ctl-icon" />
          <input
            id={id}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={open && active >= 0 ? `${id}-opt-${active}` : undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy(ids, error, hint)}
            autoComplete="off"
            spellCheck={false}
            disabled={disabled}
            placeholder={disabled && disabledText ? disabledText : placeholder}
            value={disabled ? '' : shown}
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
            className={cn('ctl-input', value && 'font-semibold')}
          />
          {value && !disabled && (
            <button
              type="button"
              aria-label={`Clear ${label}`}
              onClick={() => {
                onChange(null);
                setText('');
              }}
              className="ctl-btn"
            >
              <Icon name="close" size={16} />
            </button>
          )}
        </div>

        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
          hidden={!open}
          className="absolute left-0 right-0 top-full z-40 mt-1.5 max-h-72 overflow-y-auto rounded-card border border-line bg-surface py-1 shadow-pop"
          data-testid={testId ? `${testId}-options` : undefined}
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
    </FieldShell>
  );
}
