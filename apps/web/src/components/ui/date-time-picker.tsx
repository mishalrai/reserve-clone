'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { useDismiss } from '@/lib/hooks';
import { DAY, MONTHS_LONG, TIME_SLOTS, WEEKDAYS, formatDate, formatTime, fromKtm, ktmParts } from '@/lib/time';
import { FieldError, fieldBox, labelClass } from './field';
import { Icon } from './icons';

interface Props {
  label: string;
  /** UTC ISO string of the chosen Kathmandu date and time, or null when nothing is chosen. */
  value: string | null;
  onChange: (iso: string | null) => void;
  /** Earliest and latest instants that may be chosen. */
  min?: Date | null;
  max?: Date | null;
  disabled?: boolean;
  /** Shown in place of a value when the field does not apply (e.g. "N/A"). */
  disabledText?: string;
  placeholder?: string;
  error?: string | null;
  testId?: string;
  /** Changing this number opens the picker (used to lead the customer to the next field). */
  openSignal?: number;
}

interface Day {
  year: number;
  month: number;
  day: number;
}

const sameDay = (a: Day | null, b: Day) => a !== null && a.year === b.year && a.month === b.month && a.day === b.day;
const startOf = (d: Day) => fromKtm(d.year, d.month, d.day).getTime();
const dayKey = (d: Day) => `${d.year}-${d.month}-${d.day}`;

function shiftDay(d: Day, delta: number): Day {
  const p = ktmParts(new Date(startOf(d) + delta * DAY + DAY / 2));
  return { year: p.year, month: p.month, day: p.day };
}

/** Date then time, in Kathmandu time, on half-hour slots. Fully usable from the keyboard. */
export function DateTimePicker({ label, value, onChange, min, max, disabled, disabledText, placeholder = 'Select date and time', error, testId, openSignal }: Props) {
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const times = useRef<HTMLDivElement>(null);

  const chosen = value ? ktmParts(new Date(value)) : null;
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'date' | 'time'>('date');
  const [view, setView] = useState<{ year: number; month: number }>({ year: 2026, month: 1 });
  const [draft, setDraft] = useState<Day | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);

  const minMs = min ? min.getTime() : null;
  const maxMs = max ? max.getTime() : null;

  const openPicker = () => {
    if (disabled) return;
    const base = chosen ?? ktmParts(new Date(Math.max(Date.now(), minMs ?? 0)));
    setView({ year: base.year, month: base.month });
    setDraft(chosen ? { year: chosen.year, month: chosen.month, day: chosen.day } : null);
    setStep('date');
    setFocusKey(dayKey({ year: base.year, month: base.month, day: base.day }));
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };

  useDismiss(wrap, open, () => close(false));

  // Lets a form lead the customer here after the previous field is filled in.
  const seenSignal = useRef(openSignal);
  const openRef = useRef(openPicker);
  useEffect(() => {
    openRef.current = openPicker;
  });
  useEffect(() => {
    if (openSignal === undefined || openSignal === seenSignal.current) return;
    seenSignal.current = openSignal;
    const t = setTimeout(() => openRef.current(), 0);
    return () => clearTimeout(t);
  }, [openSignal]);

  // Move keyboard focus to the requested day once it is on screen.
  useEffect(() => {
    if (!open || step !== 'date' || !focusKey) return;
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focusKey}"]`)?.focus();
  }, [open, step, focusKey, view]);

  useEffect(() => {
    if (!open || step !== 'time') return;
    const list = times.current;
    const target = list?.querySelector<HTMLButtonElement>('[aria-selected="true"]:not(:disabled)') ?? list?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    target?.focus();
  }, [open, step]);

  const dayDisabled = (d: Day) => {
    const start = startOf(d);
    if (minMs !== null && start + DAY - 30 * 60_000 < minMs) return true;
    if (maxMs !== null && start > maxMs) return true;
    return false;
  };
  const slotTime = (d: Day, hour: number, minute: number) => fromKtm(d.year, d.month, d.day, hour, minute).getTime();
  const slotDisabled = (d: Day, hour: number, minute: number) => {
    const t = slotTime(d, hour, minute);
    return (minMs !== null && t < minMs) || (maxMs !== null && t > maxMs);
  };

  const first = fromKtm(view.year, view.month, 1);
  const lead = ktmParts(first).weekday;
  const daysInMonth = new Date(Date.UTC(view.year, view.month, 0)).getUTCDate();
  const cells: (Day | null)[] = [...Array.from({ length: lead }, () => null), ...Array.from({ length: daysInMonth }, (_, i) => ({ year: view.year, month: view.month, day: i + 1 }))];
  const moveMonth = (delta: number) => {
    const m = view.month - 1 + delta;
    setView({ year: view.year + Math.floor(m / 12), month: ((m % 12) + 12) % 12 + 1 });
  };
  const prevDisabled = minMs !== null && first.getTime() <= minMs;

  const onGridKey = (e: React.KeyboardEvent, d: Day) => {
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (delta === undefined) return;
    e.preventDefault();
    const next = shiftDay(d, delta);
    if (dayDisabled(next)) return;
    if (next.month !== view.month || next.year !== view.year) setView({ year: next.year, month: next.month });
    setFocusKey(dayKey(next));
  };

  const onTimeKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const buttons = Array.from(times.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : Math.min(buttons.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)));
    buttons[next]?.focus();
  };

  const text = disabled && disabledText ? disabledText : value ? `${formatDate(value)} · ${formatTime(value)}` : placeholder;

  return (
    <div ref={wrap} className="relative">
      <span id={`${id}-label`} className={labelClass}>
        {label}
      </span>
      <button
        ref={trigger}
        type="button"
        id={`${id}-btn`}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby={`${id}-label ${id}-btn`}
        aria-describedby={error ? `${id}-err` : undefined}
        onClick={() => (open ? close() : openPicker())}
        data-testid={testId}
        data-value={value ?? ''}
        className={cn(fieldBox, 'flex items-center gap-2.5 text-left', !value && 'text-secondary', error && 'border-danger')}
      >
        <Icon name="calendar" size={18} className="shrink-0 text-secondary" />
        <span className="min-w-0 flex-1 truncate">{text}</span>
      </button>
      <FieldError id={`${id}-err`}>{error}</FieldError>

      {open && (
        <div
          role="dialog"
          aria-label={`${label}: choose ${step === 'date' ? 'a date' : 'a time'}`}
          className="absolute left-0 top-full z-40 mt-2 w-[min(20rem,calc(100vw-3rem))] rounded-card border border-line/70 bg-surface p-3 shadow-pop"
          data-testid={testId ? `${testId}-popover` : undefined}
        >
          {step === 'date' ? (
            <>
              <div className="mb-2 flex items-center justify-between">
                <button type="button" onClick={() => moveMonth(-1)} disabled={prevDisabled} aria-label="Previous month" className="flex size-10 items-center justify-center rounded-full hover:bg-field disabled:opacity-40">
                  <Icon name="chevronLeft" size={18} />
                </button>
                <p className="text-sm font-bold" aria-live="polite">
                  {MONTHS_LONG[view.month - 1]} {view.year}
                </p>
                <button type="button" onClick={() => moveMonth(1)} aria-label="Next month" className="flex size-10 items-center justify-center rounded-full hover:bg-field">
                  <Icon name="chevronRight" size={18} />
                </button>
              </div>
              <div className="grid grid-cols-7 text-center text-xs font-semibold text-secondary" aria-hidden="true">
                {WEEKDAYS.map((w) => (
                  <span key={w} className="py-1">
                    {w}
                  </span>
                ))}
              </div>
              <div ref={grid} className="grid grid-cols-7 gap-0.5">
                {cells.map((d, i) =>
                  d === null ? (
                    <span key={`e${i}`} />
                  ) : (
                    <button
                      key={d.day}
                      type="button"
                      data-day={dayKey(d)}
                      disabled={dayDisabled(d)}
                      tabIndex={focusKey === dayKey(d) ? 0 : -1}
                      aria-label={formatDate(new Date(startOf(d)))}
                      aria-pressed={sameDay(draft, d)}
                      onKeyDown={(e) => onGridKey(e, d)}
                      onClick={() => {
                        setDraft(d);
                        setStep('time');
                      }}
                      className={cn(
                        'flex aspect-square items-center justify-center rounded-full text-sm font-medium',
                        sameDay(draft, d) ? 'bg-primary text-white' : 'hover:bg-tint',
                        'disabled:text-muted disabled:line-through disabled:hover:bg-transparent',
                      )}
                    >
                      {d.day}
                    </button>
                  ),
                )}
              </div>
              <p className="mt-2 text-xs text-secondary">Times are Nepal time (UTC+5:45).</p>
            </>
          ) : (
            draft && (
              <>
                <div className="mb-2 flex items-center gap-2">
                  <button type="button" onClick={() => setStep('date')} aria-label="Back to dates" className="flex size-10 items-center justify-center rounded-full hover:bg-field">
                    <Icon name="chevronLeft" size={18} />
                  </button>
                  <p className="text-sm font-bold">{formatDate(new Date(startOf(draft)))}</p>
                </div>
                <div ref={times} role="listbox" aria-label="Time" tabIndex={-1} onKeyDown={onTimeKey} className="grid max-h-64 grid-cols-3 gap-1 overflow-y-auto pr-1">
                  {TIME_SLOTS.map((s) => {
                    const off = slotDisabled(draft, s.hour, s.minute);
                    const selected = chosen !== null && sameDay(draft, chosen) && chosen.hour === s.hour && chosen.minute === s.minute;
                    return (
                      <button
                        key={s.label}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        disabled={off}
                        onClick={() => {
                          onChange(new Date(slotTime(draft, s.hour, s.minute)).toISOString());
                          close();
                        }}
                        className={cn('rounded-btn px-1 py-2 text-xs font-semibold', selected ? 'bg-primary text-white' : 'bg-field hover:bg-tint', 'disabled:bg-transparent disabled:text-muted disabled:line-through')}
                      >
                        {s.label}
                      </button>
                    );
                  })}
                </div>
              </>
            )
          )}
        </div>
      )}
    </div>
  );
}
