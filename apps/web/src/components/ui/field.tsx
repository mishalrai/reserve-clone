'use client';

import { createContext, useContext, useId, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Icon } from './icons';

/**
 * The shared skeleton of every form control: label above, the control, then a hint or an error
 * below. The control's own look lives in the `.ctl` classes in globals.css.
 *
 * `size` is the single density switch: `md` (comfortable, customer pages and forms) or `sm`
 * (compact, admin filters and tables).
 */
export type ControlSize = 'md' | 'sm';

const SizeContext = createContext<ControlSize>('md');

/** Sets the default size of every control inside it (a filter bar, a price grid). */
export function ControlDefaults({ size, children }: { size: ControlSize; children: ReactNode }) {
  return <SizeContext.Provider value={size}>{children}</SizeContext.Provider>;
}

export const useControlSize = (size?: ControlSize): ControlSize => {
  const inherited = useContext(SizeContext);
  return size ?? inherited;
};

/** Props every labelled control accepts. */
export interface FieldProps {
  label: ReactNode;
  /** Keeps the label for assistive technology only. */
  hideLabel?: boolean;
  hint?: ReactNode;
  error?: string | null;
  size?: ControlSize;
  /** Class of the outer wrapper (grid span, width). */
  wrapClassName?: string;
}

export interface FieldIds {
  id: string;
  labelId: string;
  hintId: string;
  errId: string;
}

export function useFieldIds(id?: string): FieldIds {
  const auto = useId();
  const base = id ?? auto;
  return { id: base, labelId: `${base}-label`, hintId: `${base}-hint`, errId: `${base}-err` };
}

/** `aria-describedby` for a control: its error when it has one, otherwise its hint. */
export const describedBy = (ids: FieldIds, error?: string | null, hint?: ReactNode, extra?: string): string | undefined =>
  cn(extra, error ? ids.errId : hint ? ids.hintId : null) || undefined;

export const labelClass = (size: ControlSize, hidden?: boolean): string =>
  hidden ? 'sr-only' : size === 'sm' ? 'mb-1 block text-xs font-semibold text-secondary' : 'mb-1.5 block text-sm font-semibold text-ink';

export function FieldError({ id, children, testId }: { id?: string; children?: ReactNode; testId?: string }) {
  // Always in the DOM so screen readers announce the message when it appears.
  return (
    <p id={id} role="alert" aria-live="polite" data-testid={testId} className={cn('text-xs font-medium text-danger', children ? 'mt-1.5 flex items-start gap-1' : 'sr-only')}>
      {children && <Icon name="alert" size={14} className="mt-px shrink-0" />}
      {children && <span className="min-w-0">{children}</span>}
    </p>
  );
}

export function FieldHint({ id, children }: { id?: string; children?: ReactNode }) {
  if (!children) return null;
  return (
    <p id={id} className="mt-1.5 text-xs text-secondary">
      {children}
    </p>
  );
}

/**
 * Label, control, hint and error in the one order used everywhere.
 * `labelFor` omitted renders the label as a <span> for controls named with aria-labelledby
 * (custom triggers and groups).
 */
export function FieldShell({
  ids,
  label,
  hideLabel,
  hint,
  error,
  size,
  required,
  labelFor,
  className,
  errorTestId,
  children,
}: {
  ids: FieldIds;
  label: ReactNode;
  hideLabel?: boolean;
  hint?: ReactNode;
  error?: string | null;
  size: ControlSize;
  required?: boolean;
  labelFor?: string;
  className?: string;
  errorTestId?: string;
  children: ReactNode;
}) {
  const mark = required && (
    <span className="text-danger" aria-hidden="true">
      {' '}
      *
    </span>
  );
  return (
    <div className={cn('min-w-0', className)} data-field="">
      {labelFor ? (
        <label id={ids.labelId} htmlFor={labelFor} className={labelClass(size, hideLabel)}>
          {label}
          {mark}
        </label>
      ) : (
        <span id={ids.labelId} className={labelClass(size, hideLabel)}>
          {label}
          {mark}
        </span>
      )}
      {children}
      {!error && <FieldHint id={ids.hintId}>{hint}</FieldHint>}
      <FieldError id={ids.errId} testId={errorTestId}>
        {error}
      </FieldError>
    </div>
  );
}
