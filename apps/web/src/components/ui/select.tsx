'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { FieldShell, describedBy, useControlSize, useFieldIds, type FieldProps } from './field';
import { Icon, type IconName } from './icons';
import { Spinner } from './misc';
import { Popover, usePopover } from './popover';

export interface SelectOption {
  value: string;
  label: string;
  /** Second line under the label (shown in the list only). */
  description?: string;
  disabled?: boolean;
}

interface Common extends FieldProps {
  options: SelectOption[];
  /** Shown while nothing is chosen. */
  placeholder?: string;
  /** Adds a filter box at the top of the list. Defaults to on for lists longer than ten. */
  searchable?: boolean;
  disabled?: boolean;
  /** Shows the value but does not open. */
  readOnly?: boolean;
  /** Options are still being fetched. */
  loading?: boolean;
  required?: boolean;
  icon?: IconName;
  id?: string;
  /** Submitted with a surrounding <form> under this name. */
  name?: string;
  /** Text shown in the list when there is nothing to choose. */
  emptyText?: string;
  /** Width of the list in px when it should be wider than the control. */
  popoverWidth?: number;
  'data-testid'?: string;
  testId?: string;
}

export interface SelectProps extends Common {
  value: string;
  onChange: (value: string) => void;
}

export interface MultiSelectProps extends Common {
  value: string[];
  onChange: (value: string[]) => void;
}

/**
 * Single choice from a list: a custom listbox following the ARIA "select-only combobox" pattern.
 * Keyboard: Enter, Space or the arrows open it; arrows, Home, End and typing a few letters move;
 * Enter chooses; Escape closes and returns focus. On phones the list is a bottom sheet.
 *
 * The test id sits on the trigger, which also carries the chosen `data-value`; options are
 * `role="option"` elements with a `data-value`.
 */
export function Select(props: SelectProps) {
  return <Listbox {...props} multiple={false} selected={[props.value]} onPick={(v) => props.onChange(v)} />;
}

/** Several choices from a list. The list stays open while options are ticked. */
export function MultiSelect(props: MultiSelectProps) {
  const toggle = (v: string) => props.onChange(props.value.includes(v) ? props.value.filter((x) => x !== v) : [...props.value, v]);
  return <Listbox {...props} multiple selected={props.value} onPick={toggle} />;
}

function Listbox({
  label,
  hideLabel,
  hint,
  error,
  size,
  wrapClassName,
  options,
  placeholder = 'Select…',
  searchable,
  disabled,
  readOnly,
  loading,
  required,
  icon,
  id,
  name,
  emptyText = 'Nothing to choose from.',
  popoverWidth,
  testId,
  multiple,
  selected,
  onPick,
  ...rest
}: Common & { multiple: boolean; selected: string[]; onPick: (value: string) => void }) {
  const ids = useFieldIds(id);
  const sz = useControlSize(size);
  const tid = rest['data-testid'] ?? testId;
  const listId = `${ids.id}-list`;
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const typed = useRef({ text: '', at: 0 });
  const filterable = searchable ?? options.length > 10;
  const { open, placement, anchorRef, wrapRef, surfaceRef, show: showPop, hide: hidePop } = usePopover({ minWidth: 208, width: popoverWidth, maxHeight: 336, estimate: options.length * 40 + (filterable ? 64 : 12), onClose: () => setQuery('') });

  const q = query.trim().toLowerCase();
  const shown = filterable && q ? options.filter((o) => `${o.label} ${o.description ?? ''}`.toLowerCase().includes(q)) : options;
  const chosen = options.filter((o) => selected.includes(o.value));
  const text = multiple ? (chosen.length > 2 ? `${chosen.length} selected` : chosen.map((o) => o.label).join(', ')) : chosen[0]?.label;

  /** The next enabled option from `from` in the direction of `delta`; stays put at either end. */
  const step = (from: number, delta: 1 | -1): number => {
    for (let i = from + delta; i >= 0 && i < shown.length; i += delta) if (!shown[i]!.disabled) return i;
    return from >= 0 && from < shown.length && !shown[from]!.disabled ? from : shown.findIndex((o) => !o.disabled);
  };
  const edge = (last: boolean): number => {
    const idx = shown.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);
    return (last ? idx[idx.length - 1] : idx[0]) ?? -1;
  };

  const show = (at?: number) => {
    if (disabled || readOnly) return;
    const current = options.findIndex((o) => selected.includes(o.value) && !o.disabled);
    setActive(at ?? (current >= 0 ? current : options.findIndex((o) => !o.disabled)));
    showPop();
  };
  const pick = (o: SelectOption | undefined) => {
    if (!o || o.disabled) return;
    onPick(o.value);
    if (!multiple) hidePop(true);
  };

  // The filter box takes focus when the list opens; otherwise focus stays on the trigger.
  // (Not on phones, where that would raise the keyboard over the sheet.)
  const sheet = placement?.sheet ?? false;
  useEffect(() => {
    if (open && filterable && !sheet) search.current?.focus();
  }, [open, filterable, sheet]);
  useEffect(() => {
    if (open && active >= 0) list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const typeAhead = (char: string): boolean => {
    const now = Date.now();
    const t = typed.current;
    t.text = now - t.at > 600 ? char : t.text + char;
    t.at = now;
    const needle = t.text.toLowerCase();
    const from = t.text.length === 1 ? active + 1 : Math.max(active, 0);
    const order = [...options.keys()].map((i) => (i + from) % options.length);
    const hit = order.find((i) => !options[i]!.disabled && options[i]!.label.toLowerCase().startsWith(needle));
    if (hit === undefined) return false;
    setActive(hit);
    return true;
  };

  const onKey = (e: KeyboardEvent<HTMLElement>, inSearch: boolean) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        show();
      } else if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        const idx = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);
        show(e.key === 'Home' ? idx[0] : idx[idx.length - 1]);
      } else if (e.key.length === 1 && !filterable) {
        e.preventDefault();
        show();
        typeAhead(e.key);
      }
      return;
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActive((i) => step(i, 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActive((i) => step(i, -1));
        break;
      case 'PageDown':
        e.preventDefault();
        setActive((i) => step(Math.min(shown.length - 2, i + 9), 1));
        break;
      case 'PageUp':
        e.preventDefault();
        setActive((i) => step(Math.max(1, i - 9), -1));
        break;
      case 'Home':
        if (inSearch) return;
        e.preventDefault();
        setActive(edge(false));
        break;
      case 'End':
        if (inSearch) return;
        e.preventDefault();
        setActive(edge(true));
        break;
      case 'Enter':
        e.preventDefault();
        pick(shown[active]);
        break;
      case ' ':
        if (inSearch) return;
        e.preventDefault();
        pick(shown[active]);
        break;
      case 'Tab':
        hidePop();
        break;
      default:
        if (inSearch || e.key.length !== 1) return;
        if (filterable) {
          // Typing on the trigger carries on in the filter box.
          search.current?.focus();
          return;
        }
        e.preventDefault();
        typeAhead(e.key);
    }
  };

  const activeId = open && active >= 0 && shown[active] ? `${listId}-${active}` : undefined;

  return (
    <FieldShell ids={ids} label={label} hideLabel={hideLabel} hint={hint} error={error} size={sz} required={required} className={wrapClassName}>
      <div ref={wrapRef} className="relative">
        <button
          ref={anchorRef}
          type="button"
          id={ids.id}
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-labelledby={`${ids.labelId} ${ids.id}-value`}
          aria-describedby={describedBy(ids, error, hint)}
          aria-invalid={error ? true : undefined}
          aria-required={required || undefined}
          aria-readonly={readOnly || undefined}
          aria-busy={loading || undefined}
          aria-activedescendant={activeId}
          disabled={disabled}
          data-testid={tid}
          data-value={multiple ? selected.join(',') : (selected[0] ?? '')}
          data-size={sz}
          data-open={open}
          data-invalid={error ? true : undefined}
          data-disabled={disabled || undefined}
          data-readonly={readOnly || undefined}
          onClick={() => (open ? hidePop() : show())}
          onKeyDown={(e) => onKey(e, false)}
          className="ctl"
        >
          {icon && <Icon name={icon} size={18} className="ctl-icon" />}
          <span id={`${ids.id}-value`} className={cn('min-w-0 flex-1 truncate', !text && 'ctl-placeholder')}>
            {text || placeholder}
          </span>
          {loading ? (
            <span className="ctl-icon text-primary">
              <Spinner size={16} />
            </span>
          ) : (
            <Icon name="chevronDown" size={16} className={cn('ctl-icon transition-transform', open && 'rotate-180')} />
          )}
        </button>
        {name && selected.map((v) => <FormValue key={v} name={name} value={v} />)}

        <Popover placement={placement} surfaceRef={surfaceRef} onClose={hidePop} title={label} testId={tid ? `${tid}-popover` : undefined}>
          {filterable && (
            <div className="shrink-0 border-b border-line/60 p-2">
              <div className="ctl" data-size="sm">
                <Icon name="search" size={16} className="ctl-icon" />
                <input
                  ref={search}
                  type="text"
                  role="combobox"
                  aria-label={`Filter ${typeof label === 'string' ? label.toLowerCase() : 'options'}`}
                  aria-expanded="true"
                  aria-controls={listId}
                  aria-autocomplete="list"
                  aria-activedescendant={activeId}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Type to filter"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    const next = e.target.value.trim().toLowerCase();
                    const within = next ? options.filter((o) => `${o.label} ${o.description ?? ''}`.toLowerCase().includes(next)) : options;
                    setActive(within.findIndex((o) => !o.disabled));
                  }}
                  onKeyDown={(e) => onKey(e, true)}
                  className="ctl-input"
                />
              </div>
            </div>
          )}
          <ul ref={list} id={listId} role="listbox" aria-labelledby={ids.labelId} aria-multiselectable={multiple || undefined} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1">
            {shown.length === 0 && (
              <li role="presentation" className="px-3.5 py-3 text-sm text-secondary">
                {loading ? 'Loading…' : q ? 'No matches.' : emptyText}
              </li>
            )}
            {shown.map((o, i) => {
              const isSelected = selected.includes(o.value);
              return (
                <li
                  key={o.value}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={o.disabled || undefined}
                  data-index={i}
                  data-value={o.value}
                  data-active={i === active || undefined}
                  // Keeps focus where it is, so choosing with the mouse does not blur the control.
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => !o.disabled && setActive(i)}
                  onClick={() => pick(o)}
                  className={cn(
                    'flex min-h-11 cursor-pointer items-center gap-2.5 px-3.5 py-2 text-sm sm:min-h-9',
                    i === active && 'bg-tint/70',
                    isSelected && 'font-semibold text-primary-dark',
                    o.disabled && 'cursor-not-allowed text-muted',
                  )}
                >
                  {multiple && (
                    <span className={cn('flex size-4 shrink-0 items-center justify-center rounded-btn border', isSelected ? 'border-primary bg-primary text-surface' : 'border-edge bg-surface')} aria-hidden="true">
                      {isSelected && <Icon name="check" size={12} strokeWidth={3} />}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block break-words">{o.label}</span>
                    {o.description && <span className="block truncate text-xs font-normal text-secondary">{o.description}</span>}
                  </span>
                  {!multiple && isSelected && <Icon name="check" size={16} className="shrink-0 text-primary" />}
                </li>
              );
            })}
          </ul>
        </Popover>
      </div>
    </FieldShell>
  );
}

/** Carries the value in a surrounding <form> (native form posts and FormData). */
function FormValue({ name, value }: { name: string; value: ReactNode }) {
  return <input type="hidden" name={name} value={String(value ?? '')} />;
}
