'use client';

import { useId, useRef, type InputHTMLAttributes, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { cn } from '@/lib/cn';
import { FieldError, FieldHint, labelClass, useControlSize, type ControlSize } from './field';
import { Icon, type IconName } from './icons';
import { Spinner } from './misc';

/** Row height of a tick box, radio or switch with its label: a 44px touch target on phones. */
const rowClass = (size: ControlSize) => (size === 'sm' ? 'min-h-11 sm:min-h-8' : 'min-h-11');

type NativeCheck = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'size'>;

interface ChoiceProps extends NativeCheck {
  label: ReactNode;
  /** Smaller text under the label. */
  description?: ReactNode;
  error?: string | null;
  size?: ControlSize;
  ref?: Ref<HTMLInputElement>;
}

function Choice({ kind, label, description, error, size, className, id, ref, ...rest }: ChoiceProps & { kind: 'checkbox' | 'radio' }) {
  const auto = useId();
  const fieldId = id ?? auto;
  const sz = useControlSize(size);
  return (
    <div className={className}>
      <div className={cn('flex items-center gap-3', rowClass(sz))}>
        <span className="ctl-check">
          <input
            id={fieldId}
            ref={ref}
            type={kind}
            aria-invalid={error ? true : undefined}
            aria-describedby={cn(description ? `${fieldId}-desc` : null, error ? `${fieldId}-err` : null) || undefined}
            {...rest}
          />
          {kind === 'checkbox' ? <Icon name="check" size={14} strokeWidth={3} /> : <span />}
        </span>
        <label htmlFor={fieldId} className={cn('min-w-0 py-1 text-sm text-ink', rest.disabled && 'cursor-not-allowed text-secondary')}>
          {label}
          {description && (
            <span id={`${fieldId}-desc`} className="block text-xs text-secondary">
              {description}
            </span>
          )}
        </label>
      </div>
      {error !== undefined && <FieldError id={`${fieldId}-err`}>{error}</FieldError>}
    </div>
  );
}

/** A tick box: a real checkbox input, drawn by the kit. The test id and handlers go on the input. */
export function Checkbox(props: ChoiceProps) {
  return <Choice kind="checkbox" {...props} />;
}

/** One radio button. Use RadioGroup unless the options need their own layout. */
export function Radio(props: ChoiceProps) {
  return <Choice kind="radio" {...props} />;
}

export interface ChoiceOption<V extends string = string> {
  value: V;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  testId?: string;
  /** Drawn before the label of a segmented-control button. */
  icon?: IconName;
}

interface GroupProps {
  /** The group's legend. */
  label: ReactNode;
  hideLabel?: boolean;
  /** Replaces the standard label style of the legend (section headings in a filter panel). */
  legendClassName?: string;
  hint?: ReactNode;
  error?: string | null;
  size?: ControlSize;
  /** Side by side instead of stacked. */
  inline?: boolean;
  className?: string;
  testId?: string;
}

function Group({ label, hideLabel, legendClassName, hint, error, size, inline, className, testId, children }: GroupProps & { children: ReactNode }) {
  const id = useId();
  const sz = useControlSize(size);
  return (
    <fieldset className={cn('min-w-0', className)} aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined} data-testid={testId}>
      <legend className={hideLabel ? 'sr-only' : (legendClassName ?? labelClass(sz))}>{label}</legend>
      <div className={cn('flex', inline ? 'flex-wrap gap-x-6' : 'flex-col', legendClassName && !hideLabel && 'mt-2')}>{children}</div>
      {!error && <FieldHint id={`${id}-hint`}>{hint}</FieldHint>}
      <FieldError id={`${id}-err`}>{error}</FieldError>
    </fieldset>
  );
}

/** Several tick boxes for one question; the value is the list of ticked options. */
export function CheckboxGroup<V extends string>({ options, value, onChange, ...group }: GroupProps & { options: ChoiceOption<V>[]; value: V[]; onChange: (value: V[]) => void }) {
  const sz = useControlSize(group.size);
  return (
    <Group {...group}>
      {options.map((o) => {
        const checked = value.includes(o.value);
        return (
          <Checkbox
            key={o.value}
            size={sz}
            label={o.label}
            description={o.description}
            disabled={o.disabled}
            checked={checked}
            onChange={() => onChange(checked ? value.filter((v) => v !== o.value) : [...value, o.value])}
            data-testid={o.testId}
          />
        );
      })}
    </Group>
  );
}

/** One choice from a short list, as radio buttons. */
export function RadioGroup<V extends string>({ options, value, onChange, name, ...group }: GroupProps & { options: ChoiceOption<V>[]; value: V | ''; onChange: (value: V) => void; name?: string }) {
  const auto = useId();
  const sz = useControlSize(group.size);
  return (
    <Group {...group}>
      {options.map((o) => (
        <Radio key={o.value} size={sz} name={name ?? auto} label={o.label} description={o.description} disabled={o.disabled} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} data-testid={o.testId} />
      ))}
    </Group>
  );
}

/** A large radio rendered as a selectable card (payment methods, payment plan). */
export function RadioCard({
  name,
  value,
  checked,
  onChange,
  title,
  description,
  icon,
  testId,
  disabled,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: (value: string) => void;
  title: string;
  description?: string;
  icon?: IconName;
  testId?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={cn(
        'flex min-h-11 cursor-pointer items-center gap-3 rounded-card border px-4 py-3 transition-colors',
        checked ? 'border-primary bg-tint/40' : 'border-edge bg-surface hover:border-secondary hover:bg-page',
        disabled && 'cursor-not-allowed opacity-60',
      )}
    >
      <span className="ctl-check">
        <input id={id} type="radio" name={name} value={value} checked={checked} disabled={disabled} onChange={() => onChange(value)} data-testid={testId} />
        <span />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold">{title}</span>
        {description && <span className="block text-xs text-secondary">{description}</span>}
      </span>
      {icon && <Icon name={icon} size={22} className="shrink-0 text-primary" />}
    </label>
  );
}

/**
 * One choice from a few, shown as buttons: `segmented` is a single track (two or three options
 * of equal weight), `pills` are separate chips that may wrap or scroll. A radio group to
 * assistive technology: arrow keys move and choose, Tab enters and leaves it once.
 */
export function SegmentedControl<V extends string>({
  label,
  options,
  value,
  onChange,
  variant = 'segmented',
  size,
  scroll,
  className,
  testId,
}: {
  /** Names the group for assistive technology. */
  label: string;
  options: ChoiceOption<V>[];
  value: V | '';
  onChange: (value: V) => void;
  variant?: 'segmented' | 'pills';
  size?: ControlSize;
  /** Pills stay on one line and scroll sideways instead of wrapping. */
  scroll?: boolean;
  className?: string;
  testId?: string;
}) {
  const sz = useControlSize(size);
  const group = useRef<HTMLDivElement>(null);
  const tabStop = options.some((o) => o.value === value && !o.disabled) ? value : options.find((o) => !o.disabled)?.value;
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (delta === undefined && e.key !== 'Home' && e.key !== 'End') return;
    const enabled = options.filter((o) => !o.disabled);
    if (!enabled.length) return;
    e.preventDefault();
    const at = enabled.findIndex((o) => o.value === (document.activeElement as HTMLElement | null)?.dataset.value);
    const next = e.key === 'Home' ? enabled[0] : e.key === 'End' ? enabled[enabled.length - 1] : enabled[(at + (delta ?? 0) + enabled.length) % enabled.length];
    if (!next) return;
    onChange(next.value);
    group.current?.querySelector<HTMLElement>(`[data-value="${CSS.escape(next.value)}"]`)?.focus();
  };
  const height = sz === 'sm' ? 'min-h-11 sm:min-h-9' : 'min-h-11';
  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKey}
      data-testid={testId}
      className={cn(variant === 'segmented' ? 'grid auto-cols-fr grid-flow-col gap-1 rounded-tab border border-edge bg-field p-1' : cn('flex gap-2', scroll ? 'no-scrollbar -m-1 overflow-x-auto p-1' : 'flex-wrap'), className)}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={o.value === tabStop ? 0 : -1}
            disabled={o.disabled}
            data-value={o.value}
            data-testid={o.testId}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex shrink-0 items-center justify-center gap-2 text-sm font-semibold disabled:opacity-60',
              variant === 'segmented'
                ? cn('rounded-seg px-3', sz === 'sm' ? 'min-h-9 sm:min-h-7' : 'min-h-9', on ? 'bg-surface text-primary shadow-card' : 'text-secondary hover:text-ink')
                : cn('rounded-pill border px-4', height, on ? 'border-primary bg-primary text-white' : 'border-transparent bg-tint text-primary-dark hover:brightness-95'),
            )}
          >
            {o.icon && <Icon name={o.icon} size={16} className="shrink-0" />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** On/off that takes effect at once (notification channels, "active" flags). */
export function Switch({
  label,
  description,
  checked,
  onChange,
  disabled,
  loading,
  size,
  testId,
  className,
}: {
  label: ReactNode;
  description?: ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  /** The change is being saved: the switch shows a spinner and ignores presses. */
  loading?: boolean;
  size?: ControlSize;
  testId?: string;
  className?: string;
}) {
  const sz = useControlSize(size);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      onClick={() => onChange(!checked)}
      data-testid={testId}
      className={cn('group inline-flex items-center gap-3 text-left text-sm font-semibold text-ink disabled:cursor-not-allowed disabled:text-secondary', rowClass(sz), className)}
    >
      <span
        className={cn(
          'relative h-6 w-11 shrink-0 rounded-pill transition-colors group-focus-visible:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-primary)_24%,transparent)]',
          checked ? 'bg-primary' : 'bg-edge',
          disabled && 'opacity-60',
        )}
      >
        <span className={cn('absolute top-0.5 flex size-5 items-center justify-center rounded-btn bg-surface text-primary shadow transition-all', checked ? 'left-[22px]' : 'left-0.5')}>{loading && <Spinner size={12} />}</span>
      </span>
      <span className="min-w-0">
        {label}
        {description && <span className="block text-xs font-normal text-secondary">{description}</span>}
      </span>
    </button>
  );
}
