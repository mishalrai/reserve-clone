'use client';

import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { cn } from '@/lib/cn';
import { DAY, MONTHS_LONG, TIME_SLOTS, WEEKDAYS, formatDate, formatTime, fromKtm, ktmParts, timeLabel } from '@/lib/time';
import { FieldShell, describedBy, useControlSize, useFieldIds, type FieldProps } from './field';
import { Icon } from './icons';
import { Popover, useNarrow, usePopover } from './popover';
import { Select } from './select';

/**
 * The date and time controls. All of them read and show Kathmandu wall-clock time whatever the
 * visitor's own zone is, share one calendar and one popover (a bottom sheet on phones), and can
 * be used from the keyboard: arrows move by day and week, Page Up/Down by month, Enter chooses,
 * Escape closes and returns focus.
 *
 * Two kinds of trigger, both drawn as the same field:
 *  - a button showing the chosen value (the booking flow, where only offered slots may be picked);
 *  - `editable`: a text box that also accepts a typed `YYYY-MM-DD` (or `YYYY-MM-DD HH:MM`), for
 *    staff entering dates far away or to the minute. A press on it opens the same calendar.
 */

// ───────────── days ─────────────

interface Day {
  year: number;
  month: number;
  day: number;
}

const pad = (n: number) => n.toString().padStart(2, '0');
const sameDay = (a: Day | null, b: Day) => a !== null && a.year === b.year && a.month === b.month && a.day === b.day;
const startOf = (d: Day) => fromKtm(d.year, d.month, d.day).getTime();
/** The `data-day` key of a calendar cell (no zero padding). */
const dayKey = (d: Day) => `${d.year}-${d.month}-${d.day}`;
const isoDay = (d: Day) => `${d.year}-${pad(d.month)}-${pad(d.day)}`;
const todayKtm = (): Day => {
  const p = ktmParts(new Date());
  return { year: p.year, month: p.month, day: p.day };
};

/** Today, or the nearest day to it that the limits allow: where a calendar with no value opens. */
function nearestToday(min: Day | null, max: Day | null): Day {
  const today = todayKtm();
  if (min && startOf(min) > startOf(today)) return min;
  return max && startOf(max) < startOf(today) ? max : today;
}

function shiftDay(d: Day, delta: number): Day {
  const p = ktmParts(new Date(startOf(d) + delta * DAY + DAY / 2));
  return { year: p.year, month: p.month, day: p.day };
}

function shiftMonth(d: Day, delta: number): Day {
  const m = d.month - 1 + delta;
  const year = d.year + Math.floor(m / 12);
  const month = (((m % 12) + 12) % 12) + 1;
  return { year, month, day: Math.min(d.day, new Date(Date.UTC(year, month, 0)).getUTCDate()) };
}

/** A real calendar day from `YYYY-MM-DD`, or null. */
function parseDay(text: string): Day | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const d = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  const check = new Date(Date.UTC(d.year, d.month - 1, d.day));
  return d.year >= 1900 && check.getUTCMonth() === d.month - 1 && check.getUTCDate() === d.day ? d : null;
}

/** A Kathmandu `YYYY-MM-DD HH:MM` (or with a `T`) as a UTC ISO string, or null. */
function parseLocal(text: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})$/.exec(text.trim());
  const d = m && parseDay(m[1]!);
  if (!m || !d) return null;
  const hour = Number(m[2]);
  const minute = Number(m[3]);
  return hour > 23 || minute > 59 ? null : fromKtm(d.year, d.month, d.day, hour, minute).toISOString();
}

function localText(iso: string | null): string {
  if (!iso) return '';
  const p = ktmParts(new Date(iso));
  return Number.isNaN(p.year) ? '' : `${isoDay(p)} ${pad(p.hour)}:${pad(p.minute)}`;
}

/** Adds the next separator while a date is typed forwards, so digits alone are enough. */
function mask(next: string, previous: string, withTime: boolean): string {
  if (next.length <= previous.length) return next;
  if (/^\d{4}$/.test(next) || /^\d{4}-\d{2}$/.test(next)) return `${next}-`;
  if (withTime && /^\d{4}-\d{2}-\d{2}$/.test(next)) return `${next} `;
  if (withTime && /^\d{4}-\d{2}-\d{2}[ T]\d{2}$/.test(next)) return `${next}:`;
  return next;
}

// ───────────── calendar ─────────────

interface View {
  year: number;
  month: number;
}

interface CalendarState {
  view: View;
  focusKey: string | null;
  /** Whether keyboard focus belongs in the grid (false while a text box is being typed in). */
  inGrid: boolean;
  setView: (v: View) => void;
  focus: (d: Day) => void;
  start: (d: Day, inGrid: boolean) => void;
}

function useCalendar(): CalendarState {
  const [view, setView] = useState<View>({ year: 2026, month: 1 });
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [inGrid, setInGrid] = useState(false);
  return {
    view,
    focusKey,
    inGrid,
    setView,
    focus: (d) => {
      setView({ year: d.year, month: d.month });
      setFocusKey(dayKey(d));
      setInGrid(true);
    },
    start: (d, grid) => {
      setView({ year: d.year, month: d.month });
      setFocusKey(dayKey(d));
      setInGrid(grid);
    },
  };
}

function MonthGrid({
  cal,
  disabled,
  selected,
  between,
  onPick,
  minMs,
  note,
}: {
  cal: CalendarState;
  disabled: (d: Day) => boolean;
  selected: (d: Day) => boolean;
  /** Days inside a chosen range. */
  between?: (d: Day) => boolean;
  onPick: (d: Day) => void;
  /** Earliest instant that may be chosen: months before it cannot be opened. */
  minMs: number | null;
  note?: ReactNode;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const { view, focusKey, inGrid } = cal;

  // Move keyboard focus to the requested day once it is on screen.
  useEffect(() => {
    if (inGrid && focusKey) grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focusKey}"]`)?.focus();
  }, [inGrid, focusKey, view]);

  const first = fromKtm(view.year, view.month, 1);
  const lead = ktmParts(first).weekday;
  const daysInMonth = new Date(Date.UTC(view.year, view.month, 0)).getUTCDate();
  const cells: (Day | null)[] = [...Array.from({ length: lead }, () => null), ...Array.from({ length: daysInMonth }, (_, i) => ({ year: view.year, month: view.month, day: i + 1 }))];
  const moveMonth = (delta: number) => {
    const m = view.month - 1 + delta;
    cal.setView({ year: view.year + Math.floor(m / 12), month: (((m % 12) + 12) % 12) + 1 });
  };
  const prevDisabled = minMs !== null && first.getTime() <= minMs;
  const today = todayKtm();

  const onKey = (e: KeyboardEvent, d: Day) => {
    let next: Day | null = null;
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (delta !== undefined) next = shiftDay(d, delta);
    else if (e.key === 'PageUp') next = shiftMonth(d, e.shiftKey ? -12 : -1);
    else if (e.key === 'PageDown') next = shiftMonth(d, e.shiftKey ? 12 : 1);
    else if (e.key === 'Home') next = shiftDay(d, -ktmParts(new Date(startOf(d))).weekday);
    else if (e.key === 'End') next = shiftDay(d, 6 - ktmParts(new Date(startOf(d))).weekday);
    if (!next) return;
    e.preventDefault();
    if (!disabled(next)) cal.focus(next);
  };

  return (
    <>
      <div className="mb-2 flex items-center justify-between">
        <button type="button" onClick={() => moveMonth(-1)} disabled={prevDisabled} aria-label="Previous month" className="flex size-11 items-center justify-center rounded-btn hover:bg-field disabled:opacity-40 sm:size-10">
          <Icon name="chevronLeft" size={18} />
        </button>
        <p className="text-sm font-bold" aria-live="polite">
          {MONTHS_LONG[view.month - 1]} {view.year}
        </p>
        <button type="button" onClick={() => moveMonth(1)} aria-label="Next month" className="flex size-11 items-center justify-center rounded-btn hover:bg-field sm:size-10">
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
        {cells.map((d, i) => {
          if (d === null) return <span key={`e${i}`} />;
          const on = selected(d);
          const tabStop = focusKey === dayKey(d) || (!cells.some((c) => c && dayKey(c) === focusKey) && d.day === 1);
          return (
            <button
              key={d.day}
              type="button"
              data-day={dayKey(d)}
              disabled={disabled(d)}
              tabIndex={tabStop ? 0 : -1}
              aria-label={formatDate(new Date(startOf(d)))}
              aria-pressed={on}
              aria-current={sameDay(today, d) ? 'date' : undefined}
              onKeyDown={(e) => onKey(e, d)}
              onClick={() => onPick(d)}
              className={cn(
                'flex aspect-square items-center justify-center rounded-btn text-sm font-medium',
                on ? 'bg-primary text-white' : between?.(d) ? 'bg-tint' : 'hover:bg-tint',
                !on && sameDay(today, d) && 'font-extrabold text-primary',
                'disabled:font-medium disabled:text-muted disabled:line-through disabled:hover:bg-transparent',
              )}
            >
              {d.day}
            </button>
          );
        })}
      </div>
      {note && <p className="mt-2 text-xs text-secondary">{note}</p>}
    </>
  );
}

const KTM_NOTE = 'Times are Nepal time (UTC+5:45).';

/** Half-hour slots of one day as a listbox; slots outside the limits are struck out. */
function TimeSlots({ day, chosen, minMs, maxMs, onPick, onBack }: { day: Day; chosen: (Day & { hour: number; minute: number }) | null; minMs: number | null; maxMs: number | null; onPick: (iso: string) => void; onBack: () => void }) {
  const times = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = times.current;
    const target = list?.querySelector<HTMLButtonElement>('[aria-selected="true"]:not(:disabled)') ?? list?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    target?.focus();
  }, []);
  const at = (hour: number, minute: number) => fromKtm(day.year, day.month, day.day, hour, minute).getTime();
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const delta = { ArrowDown: 3, ArrowUp: -3, ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (delta === undefined && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const buttons = Array.from(times.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : Math.min(buttons.length - 1, Math.max(0, i + (delta ?? 0)));
    buttons[next]?.focus();
  };
  return (
    <>
      <div className="mb-2 flex items-center gap-2">
        <button type="button" onClick={onBack} aria-label="Back to dates" className="flex size-11 items-center justify-center rounded-btn hover:bg-field sm:size-10">
          <Icon name="chevronLeft" size={18} />
        </button>
        <p className="text-sm font-bold">{formatDate(new Date(startOf(day)))}</p>
      </div>
      <div ref={times} role="listbox" aria-label="Time" tabIndex={-1} onKeyDown={onKey} className="grid max-h-64 grid-cols-3 gap-1 overflow-y-auto pr-1">
        {TIME_SLOTS.map((s) => {
          const t = at(s.hour, s.minute);
          const off = (minMs !== null && t < minMs) || (maxMs !== null && t > maxMs);
          const selected = chosen !== null && sameDay(day, chosen) && chosen.hour === s.hour && chosen.minute === s.minute;
          return (
            <button
              key={s.label}
              type="button"
              role="option"
              aria-selected={selected}
              disabled={off}
              onClick={() => onPick(new Date(t).toISOString())}
              className={cn('min-h-11 rounded-btn px-1 py-2 text-xs font-semibold sm:min-h-9', selected ? 'bg-primary text-white' : 'bg-field hover:bg-tint', 'disabled:bg-transparent disabled:text-muted disabled:line-through')}
            >
              {s.label}
            </button>
          );
        })}
      </div>
    </>
  );
}

/** The text box of an editable picker: shows the value, or what is being typed until focus leaves. */
function useTyped(valueText: string, withTime: boolean, emit: (text: string) => void) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? valueText;
  return {
    shown,
    /** Forget what was typed: the value was set some other way. */
    reset: () => setDraft(null),
    props: {
      value: shown,
      onChange: (e: ChangeEvent<HTMLInputElement>) => {
        const text = mask(e.target.value, shown, withTime);
        setDraft(text);
        emit(text);
      },
      onBlur: () => setDraft(null),
    },
  };
}

interface PickerBase extends FieldProps {
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  id?: string;
  testId?: string;
  'data-testid'?: string;
}

const PANEL = 'min-h-0 overflow-y-auto p-3';

// ───────────── date and time ─────────────

export interface DateTimePickerProps extends PickerBase {
  /** UTC ISO string of the chosen Kathmandu date and time, or null when nothing is chosen. */
  value: string | null;
  onChange: (iso: string | null) => void;
  /** Earliest and latest instants that may be chosen. */
  min?: Date | null;
  max?: Date | null;
  /** Shown in place of a value when the field does not apply (e.g. "N/A"). */
  disabledText?: string;
  placeholder?: string;
  /** Changing this number opens the picker (used to lead the customer to the next field). */
  openSignal?: number;
  /** A text box that also takes a typed `YYYY-MM-DD HH:MM`, to the minute. */
  editable?: boolean;
}

/** Date then time, in Kathmandu time. The calendar offers half-hour slots. */
export function DateTimePicker({
  label,
  hideLabel,
  hint,
  error,
  size,
  wrapClassName,
  value,
  onChange,
  min,
  max,
  disabled,
  readOnly,
  required,
  disabledText,
  placeholder,
  id,
  openSignal,
  editable,
  testId,
  ...rest
}: DateTimePickerProps) {
  const ids = useFieldIds(id);
  const sz = useControlSize(size);
  const tid = testId ?? rest['data-testid'];
  const narrow = useNarrow();
  const input = useRef<HTMLInputElement>(null);
  const { open, placement, anchorRef, wrapRef, surfaceRef, show: showPop, hide: hidePop } = usePopover({ width: 320, maxHeight: 440, estimate: 390 });
  const cal = useCalendar();
  const [step, setStep] = useState<'date' | 'time'>('date');
  const [draft, setDraft] = useState<Day | null>(null);
  const typed = useTyped(localText(value), true, (text) => onChange(parseLocal(text)));

  const chosen = value && !Number.isNaN(new Date(value).getTime()) ? ktmParts(new Date(value)) : null;
  const minMs = min ? min.getTime() : null;
  const maxMs = max ? max.getTime() : null;
  const locked = disabled || readOnly;

  const openPicker = (inGrid: boolean) => {
    if (locked) return;
    const base = chosen ?? ktmParts(new Date(Math.max(Date.now(), minMs ?? 0)));
    cal.start(base, inGrid);
    setDraft(chosen ? { year: chosen.year, month: chosen.month, day: chosen.day } : null);
    setStep('date');
    showPop();
  };

  // Lets a form lead the customer here after the previous field is filled in.
  const seenSignal = useRef(openSignal);
  const openRef = useRef(openPicker);
  useEffect(() => {
    openRef.current = openPicker;
  });
  useEffect(() => {
    if (openSignal === undefined || openSignal === seenSignal.current) return;
    seenSignal.current = openSignal;
    const t = setTimeout(() => openRef.current(true), 0);
    return () => clearTimeout(t);
  }, [openSignal]);

  const dayDisabled = (d: Day) => {
    const start = startOf(d);
    if (minMs !== null && start + DAY - 30 * 60_000 < minMs) return true;
    return maxMs !== null && start > maxMs;
  };

  const text = disabled && disabledText ? disabledText : value ? `${formatDate(value)} · ${formatTime(value)}` : (placeholder ?? 'Select date and time');
  const state = { 'data-size': sz, 'data-invalid': error ? true : undefined, 'data-disabled': disabled || undefined, 'data-readonly': readOnly || undefined, 'data-open': open };

  return (
    <FieldShell ids={ids} label={label} hideLabel={hideLabel} hint={hint} error={error} size={sz} required={required} labelFor={editable ? ids.id : undefined} className={wrapClassName}>
      <div ref={wrapRef} className="relative">
        {editable ? (
          <div ref={anchorRef} className="ctl" {...state}>
            <CalendarButton label={label} open={open} disabled={locked} onClick={() => (open ? hidePop() : openPicker(true))} />
            <input
              id={ids.id}
              ref={input}
              type="text"
              inputMode={narrow ? 'none' : 'numeric'}
              autoComplete="off"
              spellCheck={false}
              maxLength={16}
              placeholder={disabled && disabledText ? disabledText : (placeholder ?? 'YYYY-MM-DD HH:MM')}
              disabled={disabled}
              readOnly={readOnly}
              required={required}
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy(ids, error, hint)}
              data-testid={tid}
              data-value={value ?? ''}
              onClick={() => !open && openPicker(false)}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowDown') return;
                e.preventDefault();
                if (open) cal.start(draft ?? chosen ?? todayKtm(), true);
                else openPicker(true);
              }}
              className="ctl-input tabular-nums"
              {...typed.props}
            />
          </div>
        ) : (
          <button
            ref={anchorRef}
            type="button"
            id={ids.id}
            disabled={disabled}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-labelledby={`${ids.labelId} ${ids.id}`}
            aria-describedby={describedBy(ids, error, hint)}
            onClick={() => (open ? hidePop(true) : openPicker(true))}
            data-testid={tid}
            data-value={value ?? ''}
            className="ctl"
            {...state}
          >
            <Icon name="calendar" size={18} className="ctl-icon" />
            <span className={cn('min-w-0 flex-1 truncate', (!value || disabled) && 'ctl-placeholder')}>{text}</span>
          </button>
        )}

        <Popover placement={placement} surfaceRef={surfaceRef} onClose={hidePop} title={label} role="dialog" aria-label={`${typeof label === 'string' ? label : 'Date'}: choose ${step === 'date' ? 'a date' : 'a time'}`} testId={tid ? `${tid}-popover` : undefined}>
          <div className={PANEL}>
            {step === 'date' || !draft ? (
              <MonthGrid
                cal={cal}
                minMs={minMs}
                disabled={dayDisabled}
                selected={(d) => sameDay(draft, d)}
                onPick={(d) => {
                  setDraft(d);
                  setStep('time');
                }}
                note={KTM_NOTE}
              />
            ) : (
              <TimeSlots
                day={draft}
                chosen={chosen}
                minMs={minMs}
                maxMs={maxMs}
                onBack={() => {
                  cal.start(draft, true);
                  setStep('date');
                }}
                onPick={(iso) => {
                  typed.reset();
                  onChange(iso);
                  hidePop(true);
                }}
              />
            )}
          </div>
        </Popover>
      </div>
    </FieldShell>
  );
}

function CalendarButton({ label, open, disabled, onClick }: { label: ReactNode; open: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="ctl-btn" aria-label={`Open the calendar for ${typeof label === 'string' ? label.toLowerCase() : 'this date'}`} aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={onClick}>
      <Icon name="calendar" size={18} />
    </button>
  );
}

// ───────────── date ─────────────

export interface DatePickerProps extends PickerBase {
  /** `YYYY-MM-DD` (a Kathmandu calendar day), or '' when nothing is chosen. */
  value: string;
  onChange: (value: string) => void;
  /** First and last day the calendar offers, as `YYYY-MM-DD`. Typed dates are left to the form's own rules. */
  min?: string;
  max?: string;
  placeholder?: string;
  name?: string;
}

/** One calendar day: type it as `YYYY-MM-DD` or pick it from the calendar. */
export function DatePicker({ label, hideLabel, hint, error, size, wrapClassName, value, onChange, min, max, disabled, readOnly, required, placeholder = 'YYYY-MM-DD', id, name, testId, ...rest }: DatePickerProps) {
  const ids = useFieldIds(id);
  const sz = useControlSize(size);
  const tid = testId ?? rest['data-testid'];
  const narrow = useNarrow();
  const input = useRef<HTMLInputElement>(null);
  const { open, placement, anchorRef, wrapRef, surfaceRef, show: showPop, hide: hidePop } = usePopover({ width: 320, maxHeight: 440, estimate: 390 });
  const cal = useCalendar();
  const typed = useTyped(value, false, (text) => onChange(parseDay(text) ? text.trim() : ''));

  const chosen = parseDay(value);
  const minDay = min ? parseDay(min) : null;
  const maxDay = max ? parseDay(max) : null;
  const locked = disabled || readOnly;
  const dayDisabled = (d: Day) => (minDay !== null && startOf(d) < startOf(minDay)) || (maxDay !== null && startOf(d) > startOf(maxDay));

  const openPicker = (inGrid: boolean) => {
    if (locked) return;
    cal.start(chosen ?? nearestToday(minDay, maxDay), inGrid);
    showPop();
  };

  return (
    <FieldShell ids={ids} label={label} hideLabel={hideLabel} hint={hint} error={error} size={sz} required={required} labelFor={ids.id} className={wrapClassName}>
      <div ref={wrapRef} className="relative">
        <div ref={anchorRef} className="ctl" data-size={sz} data-invalid={error ? true : undefined} data-disabled={disabled || undefined} data-readonly={readOnly || undefined} data-open={open}>
          <CalendarButton label={label} open={open} disabled={locked} onClick={() => (open ? hidePop() : openPicker(true))} />
          <input
            id={ids.id}
            ref={input}
            type="text"
            name={name}
            inputMode={narrow ? 'none' : 'numeric'}
            autoComplete="off"
            spellCheck={false}
            maxLength={10}
            placeholder={placeholder}
            disabled={disabled}
            readOnly={readOnly}
            required={required}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy(ids, error, hint)}
            data-testid={tid}
            onClick={() => !open && openPicker(false)}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowDown') return;
              e.preventDefault();
              if (open) cal.start(chosen ?? todayKtm(), true);
              else openPicker(true);
            }}
            className="ctl-input tabular-nums"
            {...typed.props}
          />
          {value && !locked && (
            <button
              type="button"
              className="ctl-btn"
              aria-label={`Clear ${typeof label === 'string' ? label.toLowerCase() : 'date'}`}
              onClick={() => {
                typed.reset();
                onChange('');
                input.current?.focus();
              }}
            >
              <Icon name="close" size={16} />
            </button>
          )}
        </div>
        <Popover placement={placement} surfaceRef={surfaceRef} onClose={hidePop} title={label} role="dialog" aria-label={`${typeof label === 'string' ? label : 'Date'}: choose a date`} testId={tid ? `${tid}-popover` : undefined}>
          <div className={PANEL}>
            <MonthGrid
              cal={cal}
              minMs={minDay ? startOf(minDay) : null}
              disabled={dayDisabled}
              selected={(d) => sameDay(chosen, d)}
              onPick={(d) => {
                typed.reset();
                onChange(isoDay(d));
                hidePop(true);
              }}
            />
          </div>
        </Popover>
      </div>
    </FieldShell>
  );
}

// ───────────── date range ─────────────

export interface DateRange {
  from: string;
  to: string;
}

export interface DateRangePickerProps extends Omit<PickerBase, 'testId' | 'data-testid'> {
  /** Both ends as `YYYY-MM-DD`, '' while not chosen. */
  value: DateRange;
  onChange: (value: DateRange) => void;
  min?: string;
  max?: string;
  fromLabel?: string;
  toLabel?: string;
  fromTestId?: string;
  toTestId?: string;
  errorTestId?: string;
  /**
   * Times of day (`HH:MM`) for the two ends. When given, the calendar also holds a time box for
   * each end and stays open until "Done", so days and times are all set in one place.
   */
  times?: { from: string; to: string };
  onTimesChange?: (times: { from: string; to: string }) => void;
  /** Prefix for the test ids of the time boxes and the Done button inside the calendar. */
  timeTestId?: string;
}

/** A first and a last day in one field: type either end, or pick both from one calendar. */
export function DateRangePicker({
  label,
  hideLabel,
  hint,
  error,
  size,
  wrapClassName,
  value,
  onChange,
  min,
  max,
  disabled,
  readOnly,
  required,
  id,
  fromLabel = 'From',
  toLabel = 'To',
  fromTestId,
  toTestId,
  errorTestId,
  times,
  onTimesChange,
  timeTestId,
}: DateRangePickerProps) {
  const ids = useFieldIds(id);
  const sz = useControlSize(size);
  const narrow = useNarrow();
  const fromInput = useRef<HTMLInputElement>(null);
  const toInput = useRef<HTMLInputElement>(null);
  const [end, setEnd] = useState<'from' | 'to'>('from');
  const withTimes = times !== undefined;
  const { open, placement, anchorRef, wrapRef, surfaceRef, show: showPop, hide: hidePop } = usePopover(withTimes ? { width: 320, maxHeight: 560, estimate: 510 } : { width: 320, maxHeight: 440, estimate: 390 });
  const cal = useCalendar();
  const day = (text: string) => (parseDay(text) ? text.trim() : '');
  const timeText = (v: string | undefined) => (v ? (HALF_HOURS.find((o) => o.value === v)?.label ?? v) : '');
  const typedFrom = useTyped(value.from, false, (text) => onChange({ from: day(text), to: value.to }));
  const typedTo = useTyped(value.to, false, (text) => onChange({ from: value.from, to: day(text) }));

  const from = parseDay(value.from);
  const to = parseDay(value.to);
  const minDay = min ? parseDay(min) : null;
  const maxDay = max ? parseDay(max) : null;
  const locked = disabled || readOnly;
  const dayDisabled = (d: Day) => (minDay !== null && startOf(d) < startOf(minDay)) || (maxDay !== null && startOf(d) > startOf(maxDay));

  const openPicker = (which: 'from' | 'to', inGrid: boolean) => {
    if (locked) return;
    setEnd(which);
    cal.start((which === 'from' ? (from ?? to) : (to ?? from)) ?? nearestToday(minDay, maxDay), inGrid);
    showPop();
  };
  const pick = (d: Day) => {
    typedFrom.reset();
    typedTo.reset();
    if (end === 'from') {
      // A start after the current end starts a new range.
      onChange({ from: isoDay(d), to: to && startOf(to) < startOf(d) ? '' : value.to });
      setEnd('to');
      cal.start(d, true);
    } else {
      onChange({ from: value.from, to: isoDay(d) });
      // With time boxes in the calendar, it stays open so the times can be set too.
      if (!withTimes) hidePop(true);
    }
  };

  const name = typeof label === 'string' ? label : 'Dates';
  const shared = { narrow, disabled, readOnly, required, invalid: Boolean(error), describedBy: describedBy(ids, error, hint) };
  const arrow = (which: 'from' | 'to') => {
    if (open) cal.start((which === 'from' ? from : to) ?? todayKtm(), true);
    else openPicker(which, true);
  };

  return (
    <FieldShell ids={ids} label={label} hideLabel={hideLabel} hint={hint} error={error} size={sz} required={required} className={wrapClassName} errorTestId={errorTestId}>
      <div ref={wrapRef} className="relative">
        <div ref={anchorRef} role="group" aria-labelledby={ids.labelId} className="ctl" data-size={sz} data-invalid={error ? true : undefined} data-disabled={disabled || undefined} data-readonly={readOnly || undefined} data-open={open}>
          <CalendarButton label={label} open={open} disabled={locked} onClick={() => (open ? hidePop() : openPicker('from', true))} />
          <RangeInput {...shared} id={ids.id} ref={fromInput} placeholder={fromLabel} label={`${name}: ${fromLabel.toLowerCase()} (YYYY-MM-DD)`} testId={fromTestId} typed={typedFrom.props} onFocus={() => setEnd('from')} onPress={() => !open && openPicker('from', false)} onArrowDown={() => arrow('from')} />
          {withTimes && value.from && times.from && (
            <span className="ctl-affix whitespace-nowrap max-sm:hidden" data-testid={timeTestId ? `${timeTestId}-from-shown` : undefined}>
              {timeText(times.from)}
            </span>
          )}
          <span className="ctl-affix" aria-hidden="true">
            –
          </span>
          <RangeInput {...shared} id={`${ids.id}-to`} ref={toInput} placeholder={toLabel} label={`${name}: ${toLabel.toLowerCase()} (YYYY-MM-DD)`} testId={toTestId} typed={typedTo.props} onFocus={() => setEnd('to')} onPress={() => !open && openPicker('to', false)} onArrowDown={() => arrow('to')} />
          {withTimes && value.to && times.to && (
            <span className="ctl-affix whitespace-nowrap max-sm:hidden" data-testid={timeTestId ? `${timeTestId}-to-shown` : undefined}>
              {timeText(times.to)}
            </span>
          )}
          {(value.from || value.to) && !locked && (
            <button
              type="button"
              className="ctl-btn"
              aria-label={`Clear ${typeof label === 'string' ? label.toLowerCase() : 'dates'}`}
              onClick={() => {
                typedFrom.reset();
                typedTo.reset();
                onChange({ from: '', to: '' });
                fromInput.current?.focus();
              }}
            >
              <Icon name="close" size={16} />
            </button>
          )}
        </div>
        <Popover placement={placement} surfaceRef={surfaceRef} onClose={hidePop} title={label} role="dialog" aria-label={`${typeof label === 'string' ? label : 'Dates'}: choose the ${end === 'from' ? 'first' : 'last'} day`}>
          <div className={PANEL}>
            <MonthGrid
              cal={cal}
              minMs={minDay ? startOf(minDay) : null}
              disabled={dayDisabled}
              selected={(d) => sameDay(from, d) || sameDay(to, d)}
              between={(d) => from !== null && to !== null && startOf(d) > startOf(from) && startOf(d) < startOf(to)}
              onPick={pick}
              note={end === 'from' ? `Choose the ${fromLabel.toLowerCase()} day.` : `Choose the ${toLabel.toLowerCase()} day.`}
            />
          </div>
          {withTimes && (
            <div className="flex items-end gap-2 border-t border-line bg-page p-3">
              {(['from', 'to'] as const).map((which) => (
                <label key={which} className="min-w-0 flex-1 whitespace-nowrap text-[11px] font-semibold uppercase tracking-[0.04em] text-secondary">
                  {which === 'from' ? fromLabel : toLabel} time
                  {/* Plain bordered boxes: these must look the same whatever field style surrounds the picker. */}
                  <span className="mt-1 flex min-h-11 items-center rounded-btn border border-line bg-surface px-2 focus-within:border-primary sm:min-h-9">
                    <select
                      value={times[which]}
                      onChange={(e) => onTimesChange?.({ ...times, [which]: e.target.value })}
                      disabled={locked}
                      data-testid={timeTestId ? `${timeTestId}-${which}` : undefined}
                      className="w-full min-w-0 cursor-pointer bg-transparent text-sm font-bold normal-case tracking-normal text-ink outline-none"
                    >
                      <option value="">Time</option>
                      {HALF_HOURS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </span>
                </label>
              ))}
              <button type="button" onClick={() => hidePop(true)} data-testid={timeTestId ? `${timeTestId}-done` : undefined} className="min-h-11 shrink-0 rounded-btn bg-primary px-4 text-sm font-bold text-white hover:bg-primary-dark sm:min-h-9">
                Done
              </button>
            </div>
          )}
        </Popover>
        {withTimes && (times.from || times.to) && (value.from || value.to) && (
          <p className="mt-0.5 text-xs font-semibold text-secondary sm:hidden">
            {timeText(times.from) || '—'} → {timeText(times.to) || '—'}
          </p>
        )}
      </div>
    </FieldShell>
  );
}

/** One end of a date range. */
function RangeInput({
  id,
  ref,
  placeholder,
  label,
  testId,
  typed,
  narrow,
  disabled,
  readOnly,
  required,
  invalid,
  describedBy: described,
  onFocus,
  onPress,
  onArrowDown,
}: {
  id: string;
  ref: Ref<HTMLInputElement>;
  placeholder: string;
  label: string;
  testId?: string;
  typed: { value: string; onChange: (e: ChangeEvent<HTMLInputElement>) => void; onBlur: () => void };
  narrow: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  invalid: boolean;
  describedBy?: string;
  onFocus: () => void;
  onPress: () => void;
  onArrowDown: () => void;
}) {
  return (
    <input
      id={id}
      ref={ref}
      type="text"
      inputMode={narrow ? 'none' : 'numeric'}
      autoComplete="off"
      spellCheck={false}
      maxLength={10}
      placeholder={placeholder}
      aria-label={label}
      disabled={disabled}
      readOnly={readOnly}
      required={required}
      aria-invalid={invalid || undefined}
      aria-describedby={described}
      data-testid={testId}
      onFocus={onFocus}
      onClick={onPress}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowDown') return;
        e.preventDefault();
        onArrowDown();
      }}
      className="ctl-input tabular-nums"
      {...typed}
    />
  );
}

// ───────────── time ─────────────

export interface TimeOption {
  value: string;
  label: string;
  disabled?: boolean;
}

/** `HH:MM` for every slot of the day, in the order the booking flow lists them (6:00 AM first). */
export function timeOptions(stepMinutes = 30): TimeOption[] {
  return Array.from({ length: Math.floor((24 * 60) / stepMinutes) }, (_, i) => {
    const total = (6 * 60 + i * stepMinutes) % (24 * 60);
    const hour = Math.floor(total / 60);
    const minute = total % 60;
    return { value: `${pad(hour)}:${pad(minute)}`, label: timeLabel(hour, minute) };
  });
}

const HALF_HOURS = timeOptions(30);

/**
 * A time of day from a list of slots. By default every half hour as `HH:MM`; pass `options` to
 * offer specific instants instead (a hot deal's pickup window).
 */
export function TimePicker({ options = HALF_HOURS, placeholder = 'Select a time', ...props }: PickerBase & { value: string; onChange: (value: string) => void; options?: TimeOption[]; placeholder?: string; name?: string }) {
  return <Select {...props} options={options} placeholder={placeholder} icon="clock" searchable={false} />;
}
