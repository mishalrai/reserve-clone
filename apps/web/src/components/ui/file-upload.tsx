'use client';

import { useEffect, useRef, useState, type DragEvent, type ReactNode, type Ref } from 'react';
import { cn } from '@/lib/cn';
import { FieldShell, describedBy, useControlSize, useFieldIds, type FieldProps } from './field';
import { Icon } from './icons';
import { Spinner } from './misc';

/** "1.4 MB", "320 KB". */
export function fileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export interface FileUploadProps extends FieldProps {
  /** The chosen file, or null. The parent owns it (and decides whether it is acceptable). */
  file: File | null;
  onChange: (file: File | null) => void;
  /** MIME types offered by the file chooser. Dropped files are not filtered: validate in `onChange`. */
  accept?: string[];
  /** What may be uploaded, in words ("JPEG, PNG or WebP, up to 5 MB"). */
  formats?: ReactNode;
  /** `zone`: a drop area with a button. `button`: just the button (uploads that start at once). */
  variant?: 'zone' | 'button';
  /** Text of the button. */
  action?: string;
  /** An upload is in progress. */
  loading?: boolean;
  disabled?: boolean;
  required?: boolean;
  id?: string;
  name?: string;
  /** Test id of the real file input; the visible control gets `${testId}-zone`. */
  testId?: string;
  zoneTestId?: string;
  errorTestId?: string;
  ref?: Ref<HTMLInputElement>;
}

/**
 * Choose a file with the button or drop one on the zone. A real `<input type="file">` lies
 * over the whole control, so the keyboard, screen readers, the browser's own drop handling and
 * tests all work with the native element; the kit only draws it.
 */
export function FileUpload({
  label,
  hideLabel,
  hint,
  error,
  size,
  wrapClassName,
  file,
  onChange,
  accept,
  formats,
  variant = 'zone',
  action = 'Choose a file',
  loading,
  disabled,
  required,
  id,
  name,
  testId,
  zoneTestId,
  errorTestId,
  ref,
}: FileUploadProps) {
  const ids = useFieldIds(id);
  const sz = useControlSize(size);
  const input = useRef<HTMLInputElement | null>(null);
  const [over, setOver] = useState(false);
  const off = disabled || loading;
  // A file the parent has let go of (after an upload) can be chosen again.
  useEffect(() => {
    if (!file && input.current) input.current.value = '';
  }, [file]);

  const choose = (next: File | null) => onChange(next);
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (off) return;
    const dropped = e.dataTransfer.files[0];
    if (dropped) choose(dropped);
  };
  const drag = (e: DragEvent) => {
    e.preventDefault();
    if (!off) setOver(true);
  };

  const native = (
    <input
      id={ids.id}
      ref={(el) => {
        input.current = el;
        if (typeof ref === 'function') ref(el);
        else if (ref) ref.current = el;
      }}
      type="file"
      name={name}
      accept={accept?.join(',')}
      disabled={off}
      required={required}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy(ids, error, hint, formats && !file && variant === 'zone' ? `${ids.id}-formats` : undefined)}
      data-testid={testId}
      onChange={(e) => {
        const picked = e.target.files?.[0] ?? null;
        onChange(picked);
        // With no chosen-file display, clear at once so the same file can be sent again.
        if (variant === 'button') e.target.value = '';
      }}
      className={cn('peer absolute inset-0 size-full cursor-pointer opacity-0', off && 'cursor-not-allowed')}
    />
  );
  const button = (
    <span
      aria-hidden="true"
      className={cn(
        'pointer-events-none inline-flex shrink-0 items-center justify-center gap-2 rounded-btn border border-primary bg-surface px-3 text-xs font-semibold text-primary',
        sz === 'sm' ? 'min-h-11 sm:min-h-9' : 'min-h-11',
        off && 'opacity-60',
      )}
    >
      {loading ? <Spinner size={16} /> : <Icon name="doc" size={16} />}
      {action}
    </span>
  );
  const ring = 'has-[:focus-visible]:border-primary has-[:focus-visible]:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-primary)_24%,transparent)]';

  if (variant === 'button') {
    return (
      <FieldShell ids={ids} label={label} hideLabel={hideLabel} hint={hint} error={error} size={sz} required={required} labelFor={ids.id} className={wrapClassName} errorTestId={errorTestId}>
        <span className={cn('relative inline-flex rounded-btn border border-transparent', ring)} data-testid={zoneTestId} data-busy={loading || undefined}>
          {button}
          {native}
        </span>
      </FieldShell>
    );
  }

  return (
    <FieldShell ids={ids} label={label} hideLabel={hideLabel} hint={hint} error={error} size={sz} required={required} labelFor={ids.id} className={wrapClassName} errorTestId={errorTestId}>
      <div
        onDragOver={drag}
        onDragEnter={drag}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        data-testid={zoneTestId}
        data-dragging={over || undefined}
        data-busy={loading || undefined}
        className={cn(
          'relative flex flex-wrap items-center gap-x-3 gap-y-2 rounded-btn border border-dashed bg-field transition-colors',
          sz === 'sm' ? 'px-2.5 py-2' : 'px-3.5 py-3',
          error ? 'border-danger' : 'border-edge hover:border-secondary',
          over && 'border-primary bg-tint/50',
          off && 'cursor-not-allowed border-line hover:border-line',
          ring,
        )}
      >
        {button}
        <span className="min-w-[9rem] flex-1 text-sm">
          {file ? (
            <>
              <span className="block truncate font-semibold text-ink" data-testid={testId ? `${testId}-name` : undefined}>
                {file.name}
              </span>
              <span className="block text-xs text-secondary">{fileSize(file.size)}</span>
            </>
          ) : (
            <>
              <span className="block text-secondary">or drop it here</span>
              {formats && (
                <span id={`${ids.id}-formats`} className="block text-xs text-secondary">
                  {formats}
                </span>
              )}
            </>
          )}
        </span>
        {native}
        {file && !off && (
          <button type="button" onClick={() => choose(null)} aria-label={`Remove ${file.name}`} className="ctl-btn z-10 mx-0 bg-surface">
            <Icon name="close" size={16} />
          </button>
        )}
      </div>
    </FieldShell>
  );
}
