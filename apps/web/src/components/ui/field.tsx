'use client';

import { useId, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';
import { Icon, type IconName } from './icons';

export const fieldBox =
  'w-full rounded-btn bg-field px-3.5 py-3 text-sm text-ink placeholder:text-secondary/80 border border-transparent focus:border-primary focus:bg-surface focus:outline-none disabled:text-secondary disabled:opacity-70 disabled:cursor-not-allowed aria-[invalid=true]:border-danger';

export const labelClass = 'mb-1.5 block text-sm font-semibold text-ink';

export function FieldError({ id, children }: { id?: string; children?: ReactNode }) {
  // Always in the DOM so screen readers announce the message when it appears.
  return (
    <p id={id} role="alert" aria-live="polite" className={cn('text-xs font-medium text-danger', children ? 'mt-1.5' : 'sr-only')}>
      {children}
    </p>
  );
}

interface Common {
  label: string;
  error?: string | null;
  hint?: string;
  hideLabel?: boolean;
  icon?: IconName;
  wrapClassName?: string;
}

export function Input({ label, error, hint, hideLabel, icon, wrapClassName, className, id, type = 'text', ...rest }: Common & InputHTMLAttributes<HTMLInputElement>) {
  const auto = useId();
  const fieldId = id ?? auto;
  const [reveal, setReveal] = useState(false);
  const isPassword = type === 'password';
  return (
    <div className={wrapClassName}>
      <label htmlFor={fieldId} className={hideLabel ? 'sr-only' : labelClass}>
        {label}
        {rest.required && <span className="text-danger" aria-hidden="true"> *</span>}
      </label>
      <div className="relative">
        {icon && <Icon name={icon} size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-secondary" />}
        <input
          id={fieldId}
          type={isPassword && reveal ? 'text' : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={cn(error && `${fieldId}-err`, hint && `${fieldId}-hint`) || undefined}
          className={cn(fieldBox, icon && 'pl-10', isPassword && 'pr-11', className)}
          {...rest}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setReveal((v) => !v)}
            className="absolute right-1.5 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-btn text-secondary hover:text-ink"
            aria-label={reveal ? 'Hide password' : 'Show password'}
            aria-pressed={reveal}
          >
            <Icon name={reveal ? 'eyeOff' : 'eye'} size={18} />
          </button>
        )}
      </div>
      {hint && !error && (
        <p id={`${fieldId}-hint`} className="mt-1.5 text-xs text-secondary">
          {hint}
        </p>
      )}
      <FieldError id={`${fieldId}-err`}>{error}</FieldError>
    </div>
  );
}

export function Textarea({ label, error, hint, hideLabel, wrapClassName, className, id, ...rest }: Common & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <div className={wrapClassName}>
      <label htmlFor={fieldId} className={hideLabel ? 'sr-only' : labelClass}>
        {label}
      </label>
      <textarea
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={cn(error && `${fieldId}-err`, hint && `${fieldId}-hint`) || undefined}
        className={cn(fieldBox, 'min-h-24 resize-y', className)}
        {...rest}
      />
      {hint && !error && (
        <p id={`${fieldId}-hint`} className="mt-1.5 text-xs text-secondary">
          {hint}
        </p>
      )}
      <FieldError id={`${fieldId}-err`}>{error}</FieldError>
    </div>
  );
}

export function Select({
  label,
  error,
  hint,
  hideLabel,
  icon,
  wrapClassName,
  className,
  id,
  children,
  placeholder,
  ...rest
}: Common & SelectHTMLAttributes<HTMLSelectElement> & { placeholder?: string }) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <div className={wrapClassName}>
      <label htmlFor={fieldId} className={hideLabel ? 'sr-only' : labelClass}>
        {label}
      </label>
      <div className="relative">
        {icon && <Icon name={icon} size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-secondary" />}
        <select
          id={fieldId}
          aria-invalid={error ? true : undefined}
          aria-describedby={cn(error && `${fieldId}-err`, hint && `${fieldId}-hint`) || undefined}
          className={cn(fieldBox, 'appearance-none pr-10', icon && 'pl-10', className)}
          {...rest}
        >
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {children}
        </select>
        <Icon name="chevronDown" size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-secondary" />
      </div>
      {hint && !error && (
        <p id={`${fieldId}-hint`} className="mt-1.5 text-xs text-secondary">
          {hint}
        </p>
      )}
      <FieldError id={`${fieldId}-err`}>{error}</FieldError>
    </div>
  );
}

export function Checkbox({ label, className, id, ...rest }: { label: ReactNode } & Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <div className={cn('flex items-start gap-3', className)}>
      <input id={fieldId} type="checkbox" className="mt-0.5 size-5 shrink-0 rounded-btn accent-primary" {...rest} />
      <label htmlFor={fieldId} className="text-sm text-ink">
        {label}
      </label>
    </div>
  );
}

export function Switch({ label, checked, onChange, disabled, testId }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; testId?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      data-testid={testId}
      className="inline-flex min-h-11 items-center gap-3 text-sm font-semibold text-ink disabled:opacity-60"
    >
      <span className={cn('relative h-6 w-11 shrink-0 rounded-pill transition-colors', checked ? 'bg-primary' : 'bg-muted')}>
        <span className={cn('absolute top-0.5 size-5 rounded-full bg-white shadow transition-all', checked ? 'left-[22px]' : 'left-0.5')} />
      </span>
      {label}
    </button>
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
        'flex cursor-pointer items-center gap-3 rounded-card border px-4 py-3 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-primary',
        checked ? 'border-primary bg-tint/40' : 'border-line bg-surface hover:bg-page',
        disabled && 'cursor-not-allowed opacity-60',
      )}
    >
      <input
        id={id}
        type="radio"
        name={name}
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={() => onChange(value)}
        className="size-5 shrink-0 accent-primary"
        data-testid={testId}
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold">{title}</span>
        {description && <span className="block text-xs text-secondary">{description}</span>}
      </span>
      {icon && <Icon name={icon} size={22} className="shrink-0 text-primary" />}
    </label>
  );
}
