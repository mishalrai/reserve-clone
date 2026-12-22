'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Icon } from './icons';

/**
 * Modal built on the native <dialog>: the browser traps focus inside it, makes the rest of the
 * page inert, closes on Escape and returns focus to the control that opened it.
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  size = 'md',
  variant = 'modal',
  testId,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'modal' | 'drawer';
  testId?: string;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      const previous = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = previous;
        if (el.open) el.close();
      };
    }
  }, [open]);

  if (!open) return null;

  const width = { sm: 'sm:max-w-md', md: 'sm:max-w-xl', lg: 'sm:max-w-3xl' }[size];
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      data-testid={testId}
      onCancel={(e) => {
        e.preventDefault();
        // Escape closes an open picker inside the dialog first, not the dialog.
        if (ref.current?.querySelector('[data-popover]')) return;
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cn(
        'bg-surface p-0 text-ink shadow-pop',
        variant === 'modal'
          ? cn('m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] rounded-card', width)
          : 'mr-auto ml-0 h-dvh max-h-none w-[min(22rem,calc(100vw-2.5rem))] rounded-none',
      )}
    >
      <div className={cn('flex flex-col', variant === 'modal' ? 'max-h-[calc(100dvh-1.5rem)]' : 'h-full')}>
        <header className="flex items-center justify-between gap-4 border-b border-line/60 px-5 py-4">
          <h2 id={titleId} className="text-lg font-bold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex size-10 items-center justify-center rounded-full text-secondary hover:bg-field hover:text-ink"
            aria-label="Close"
            data-testid="dialog-close"
          >
            <Icon name="close" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {footer && <footer className="border-t border-line/60 px-5 py-4">{footer}</footer>}
      </div>
    </dialog>
  );
}
