'use client';

import { useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode, type Ref, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';
import { groupRupees, parseRupees } from '@/lib/money';
import { FieldShell, describedBy, useControlSize, useFieldIds, type FieldProps } from './field';
import { Icon, type IconName } from './icons';
import { Spinner } from './misc';
import { Select } from './select';

type NativeInput = Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'prefix'>;

export interface TextFieldProps extends FieldProps, NativeInput {
  /** Icon at the start of the field. */
  icon?: IconName;
  /** Short text before or after the value ("Rs.", "%", "km"). */
  prefix?: ReactNode;
  suffix?: ReactNode;
  /** Shows a clear button while the field has a value. */
  clearable?: boolean;
  /** Shows a spinner at the end and marks the field busy. */
  loading?: boolean;
  /** Extra buttons at the end of the field. */
  trailing?: ReactNode;
  /** Text drawn in place of the value while the field is not focused (a formatted amount). The value itself is untouched. */
  mask?: string;
  ref?: Ref<HTMLInputElement>;
}

/** Sets a controlled input's value the way typing would, so the form's onChange runs. */
function typeInto(el: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function assign<T>(ref: Ref<T> | undefined, value: T | null): void {
  if (typeof ref === 'function') ref(value);
  else if (ref) ref.current = value;
}

/** One line of text. Every other text-like field is this with a few props set. */
export function TextField({
  label,
  hideLabel,
  hint,
  error,
  size,
  wrapClassName,
  icon,
  prefix,
  suffix,
  clearable,
  loading,
  trailing,
  mask,
  className,
  id,
  type = 'text',
  ref,
  'aria-describedby': describedByExtra,
  'aria-invalid': invalidExtra,
  ...rest
}: TextFieldProps) {
  const ids = useFieldIds(id);
  const sz = useControlSize(size);
  const input = useRef<HTMLInputElement | null>(null);
  const filled = rest.value !== undefined && String(rest.value) !== '';
  const invalid = Boolean(error) || invalidExtra === true || invalidExtra === 'true';
  const control = (
    <input
      id={ids.id}
      ref={(el) => {
        input.current = el;
        assign(ref, el);
      }}
      type={type}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy(ids, error, hint, describedByExtra)}
      aria-busy={loading || undefined}
      className={cn('ctl-input', className)}
      {...rest}
    />
  );
  return (
    <FieldShell ids={ids} label={label} hideLabel={hideLabel} hint={hint} error={error} size={sz} required={rest.required} labelFor={ids.id} className={wrapClassName}>
      <div className="ctl" data-size={sz} data-invalid={invalid || undefined} data-disabled={rest.disabled || undefined} data-readonly={rest.readOnly || undefined}>
        {icon && <Icon name={icon} size={18} className="ctl-icon" />}
        {prefix && <span className="ctl-affix">{prefix}</span>}
        {mask === undefined ? (
          control
        ) : (
          <span className="ctl-mask" data-masked={mask !== ''}>
            {control}
            <span className="ctl-mask-text" aria-hidden="true">
              {mask}
            </span>
          </span>
        )}
        {suffix && <span className="ctl-affix">{suffix}</span>}
        {loading && (
          <span className="ctl-icon text-primary">
            <Spinner size={16} />
          </span>
        )}
        {clearable && filled && !rest.disabled && !rest.readOnly && (
          <button
            type="button"
            className="ctl-btn"
            aria-label={`Clear ${typeof label === 'string' ? label.toLowerCase() : 'field'}`}
            onClick={() => {
              if (!input.current) return;
              typeInto(input.current, '');
              input.current.focus();
            }}
          >
            <Icon name="close" size={16} />
          </button>
        )}
        {trailing}
      </div>
    </FieldShell>
  );
}

/** A real `<input type="password">` (password managers keep working) with a show/hide button. */
export function PasswordField(props: Omit<TextFieldProps, 'type' | 'trailing'>) {
  const [reveal, setReveal] = useState(false);
  return (
    <TextField
      {...props}
      type={reveal ? 'text' : 'password'}
      trailing={
        <button type="button" onClick={() => setReveal((v) => !v)} className="ctl-btn" aria-label={reveal ? 'Hide password' : 'Show password'} aria-pressed={reveal} disabled={props.disabled}>
          <Icon name={reveal ? 'eyeOff' : 'eye'} size={18} />
        </button>
      }
    />
  );
}

/**
 * A number typed as text (no browser spinner, no scroll-wheel surprises). The caller validates
 * the text; `decimal` only chooses the on-screen keyboard.
 */
export function NumberField({ decimal, ...props }: Omit<TextFieldProps, 'type' | 'inputMode'> & { decimal?: boolean }) {
  return <TextField {...props} type="text" inputMode={decimal ? 'decimal' : 'numeric'} autoComplete={props.autoComplete ?? 'off'} className={cn('tabular-nums', props.className)} />;
}

/**
 * An amount in rupees. The value is the text as typed ("1500" or "1500.50"), so the form's own
 * rules and messages apply; `onPaisaChange` gives the same amount as whole paisa (null while it
 * is not an amount), worked out on the digits, never with floating point. Thousands separators
 * are shown while the field is not being edited; the input's own value stays as typed.
 */
export function MoneyField({ value, onPaisaChange, onChange, prefix = 'Rs.', ...props }: Omit<TextFieldProps, 'type' | 'inputMode' | 'value' | 'mask'> & { value: string; onPaisaChange?: (paisa: number | null) => void }) {
  const paisa = parseRupees(value);
  return (
    <TextField
      {...props}
      prefix={prefix}
      type="text"
      inputMode="decimal"
      autoComplete={props.autoComplete ?? 'off'}
      className={cn('tabular-nums', props.className)}
      value={value}
      // The input always holds what was typed; the grouped figure is drawn over it while it is not being edited.
      mask={paisa === null ? '' : groupRupees(value)}
      data-paisa={paisa ?? ''}
      onChange={(e) => {
        onChange?.(e);
        onPaisaChange?.(parseRupees(e.target.value));
      }}
    />
  );
}

/** Search box with a leading icon and a clear button. `onSearch` adds a button and runs on Enter. */
export function SearchField({
  onSearch,
  goTestId,
  ...props
}: Omit<TextFieldProps, 'type' | 'icon' | 'trailing'> & { onSearch?: (term: string) => void; goTestId?: string }) {
  const field = (
    <TextField
      {...props}
      type="search"
      icon="search"
      clearable={props.clearable ?? true}
      enterKeyHint="search"
      trailing={
        onSearch && (
          <button type="submit" className="ctl-btn text-primary" aria-label={`Run ${typeof props.label === 'string' ? props.label.toLowerCase() : 'search'}`} data-testid={goTestId}>
            <Icon name="arrowRight" size={16} />
          </button>
        )
      }
    />
  );
  if (!onSearch) return field;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSearch(String(props.value ?? '').trim());
  };
  return (
    <form onSubmit={submit} role="search" className={props.wrapClassName}>
      {field}
    </form>
  );
}

export interface TextAreaProps extends FieldProps, TextareaHTMLAttributes<HTMLTextAreaElement> {
  ref?: Ref<HTMLTextAreaElement>;
}

export function TextArea({ label, hideLabel, hint, error, size, wrapClassName, className, id, ref, ...rest }: TextAreaProps) {
  const ids = useFieldIds(id);
  const sz = useControlSize(size);
  return (
    <FieldShell ids={ids} label={label} hideLabel={hideLabel} hint={hint} error={error} size={sz} required={rest.required} labelFor={ids.id} className={wrapClassName}>
      <div className="ctl" data-size={sz} data-multiline="true" data-invalid={error ? true : undefined} data-disabled={rest.disabled || undefined} data-readonly={rest.readOnly || undefined}>
        <textarea id={ids.id} ref={ref} aria-invalid={error ? true : undefined} aria-describedby={describedBy(ids, error, hint)} className={cn('ctl-input', className)} {...rest} />
      </div>
    </FieldShell>
  );
}

// ───────────── phone ─────────────

/** Calling codes offered by the phone field: Nepal and its neighbours first, then A–Z. */
export const DIAL_CODES: { code: string; country: string }[] = [
  { code: '+977', country: 'Nepal' },
  { code: '+91', country: 'India' },
  { code: '+86', country: 'China' },
  { code: '+880', country: 'Bangladesh' },
  { code: '+975', country: 'Bhutan' },
  { code: '+94', country: 'Sri Lanka' },
  { code: '+92', country: 'Pakistan' },
  { code: '+93', country: 'Afghanistan' },
  { code: '+61', country: 'Australia' },
  { code: '+43', country: 'Austria' },
  { code: '+973', country: 'Bahrain' },
  { code: '+32', country: 'Belgium' },
  { code: '+55', country: 'Brazil' },
  { code: '+855', country: 'Cambodia' },
  { code: '+1', country: 'Canada / United States' },
  { code: '+420', country: 'Czechia' },
  { code: '+45', country: 'Denmark' },
  { code: '+20', country: 'Egypt' },
  { code: '+358', country: 'Finland' },
  { code: '+33', country: 'France' },
  { code: '+49', country: 'Germany' },
  { code: '+30', country: 'Greece' },
  { code: '+852', country: 'Hong Kong' },
  { code: '+62', country: 'Indonesia' },
  { code: '+353', country: 'Ireland' },
  { code: '+972', country: 'Israel' },
  { code: '+39', country: 'Italy' },
  { code: '+81', country: 'Japan' },
  { code: '+965', country: 'Kuwait' },
  { code: '+60', country: 'Malaysia' },
  { code: '+960', country: 'Maldives' },
  { code: '+52', country: 'Mexico' },
  { code: '+95', country: 'Myanmar' },
  { code: '+31', country: 'Netherlands' },
  { code: '+64', country: 'New Zealand' },
  { code: '+47', country: 'Norway' },
  { code: '+968', country: 'Oman' },
  { code: '+63', country: 'Philippines' },
  { code: '+48', country: 'Poland' },
  { code: '+351', country: 'Portugal' },
  { code: '+974', country: 'Qatar' },
  { code: '+7', country: 'Russia / Kazakhstan' },
  { code: '+966', country: 'Saudi Arabia' },
  { code: '+65', country: 'Singapore' },
  { code: '+27', country: 'South Africa' },
  { code: '+82', country: 'South Korea' },
  { code: '+34', country: 'Spain' },
  { code: '+46', country: 'Sweden' },
  { code: '+41', country: 'Switzerland' },
  { code: '+886', country: 'Taiwan' },
  { code: '+66', country: 'Thailand' },
  { code: '+90', country: 'Türkiye' },
  { code: '+971', country: 'United Arab Emirates' },
  { code: '+44', country: 'United Kingdom' },
  { code: '+84', country: 'Vietnam' },
];

const CODES_BY_LENGTH = [...DIAL_CODES].sort((a, b) => b.code.length - a.code.length);
const DEFAULT_CODE = '+977';

/** Splits an international number into a known calling code and the rest. */
export function splitPhone(value: string): { code: string; national: string } | null {
  const v = value.trim();
  if (!v.startsWith('+')) return null;
  const compact = `+${v.slice(1).replace(/[\s().-]/g, '')}`;
  const hit = CODES_BY_LENGTH.find((c) => compact.startsWith(c.code));
  return hit ? { code: hit.code, national: compact.slice(hit.code.length) } : null;
}

/** Calling code and number as one E.164 string. Anything that is not a digit is left for the form's rule to refuse. */
export function joinPhone(code: string, national: string): string {
  const n = national.trim().replace(/[\s().-]/g, '');
  return n ? `${code}${n}` : '';
}

const CODE_OPTIONS = DIAL_CODES.map((c) => ({ value: c.code, label: c.code, description: c.country }));

/**
 * Country calling code and number; the value is the two joined in E.164 form (+9779800000000).
 * A full international number typed or pasted into the number box (or filled in by the browser)
 * is split into its code and number.
 */
export function PhoneField({
  value,
  onChange,
  label,
  hideLabel,
  hint,
  error,
  size,
  wrapClassName,
  id,
  disabled,
  readOnly,
  required,
  name,
  autoComplete = 'tel',
  placeholder = '98XXXXXXXX',
  defaultCode = DEFAULT_CODE,
  ref,
  'data-testid': testId,
}: FieldProps & {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  name?: string;
  autoComplete?: string;
  placeholder?: string;
  defaultCode?: string;
  'data-testid'?: string;
  ref?: Ref<HTMLInputElement>;
}) {
  const ids = useFieldIds(id);
  const sz = useControlSize(size);
  // The code chosen while the number is still empty (an empty value cannot carry it).
  const [picked, setPicked] = useState(defaultCode);
  const parts = splitPhone(value);
  // A value that is not a known international number is shown whole, for the form's rule to judge.
  const foreign = value.trim() !== '' && !parts;
  const code = parts?.code ?? picked;
  const national = parts ? parts.national : foreign ? value : '';

  const typed = (text: string) => {
    const full = splitPhone(text);
    if (full) {
      setPicked(full.code);
      onChange(joinPhone(full.code, full.national));
    } else if (text.trim().startsWith('+') || foreign) {
      onChange(text.trim());
    } else {
      onChange(joinPhone(code, text));
    }
  };

  return (
    <FieldShell ids={ids} label={label} hideLabel={hideLabel} hint={hint} error={error} size={sz} required={required} labelFor={ids.id} className={wrapClassName}>
      <div className="flex gap-2">
        <Select
          label="Country calling code"
          hideLabel
          size={sz}
          wrapClassName="w-[6.25rem] shrink-0"
          options={CODE_OPTIONS}
          value={foreign ? '' : code}
          placeholder="Code"
          searchable
          disabled={disabled || readOnly}
          popoverWidth={280}
          onChange={(next) => {
            setPicked(next);
            onChange(joinPhone(next, parts ? parts.national : foreign ? value.replace(/^\+/, '') : ''));
          }}
          data-testid={testId ? `${testId}-code` : undefined}
        />
        <div className="ctl" data-size={sz} data-invalid={error ? true : undefined} data-disabled={disabled || undefined} data-readonly={readOnly || undefined}>
          <Icon name="phone" size={18} className="ctl-icon" />
          <input
            id={ids.id}
            ref={ref}
            type="tel"
            inputMode="tel"
            name={name}
            autoComplete={autoComplete}
            placeholder={placeholder}
            disabled={disabled}
            readOnly={readOnly}
            required={required}
            value={national}
            onChange={(e) => typed(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy(ids, error, hint)}
            data-testid={testId}
            data-value={value}
            className="ctl-input tabular-nums"
          />
        </div>
      </div>
    </FieldShell>
  );
}
