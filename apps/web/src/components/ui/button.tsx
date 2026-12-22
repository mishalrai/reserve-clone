import Link from 'next/link';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Spinner } from './misc';

type Variant = 'primary' | 'outline' | 'ghost' | 'danger' | 'tint';
type Size = 'sm' | 'md' | 'lg';

const base =
  'inline-flex items-center justify-center gap-2 rounded-btn font-semibold transition-colors select-none disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap';
const variants: Record<Variant, string> = {
  primary: 'bg-primary text-white hover:bg-primary-dark',
  outline: 'border border-primary text-primary bg-surface hover:bg-tint/50',
  ghost: 'text-primary hover:bg-tint/50',
  danger: 'bg-danger text-white hover:brightness-90',
  tint: 'bg-tint text-primary-dark hover:brightness-95',
};
const sizes: Record<Size, string> = {
  // Compact, like `sm` controls: 36px, but a 44px touch target on phone-width screens.
  sm: 'text-xs px-3 py-2 min-h-11 sm:min-h-9',
  md: 'text-sm px-4 py-[11px] min-h-11',
  lg: 'text-base px-6 py-[13px] min-h-12',
};

export const buttonClass = (variant: Variant = 'primary', size: Size = 'md', extra?: string) => cn(base, variants[variant], sizes[size], extra);

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  pill?: boolean;
}

export function Button({ variant = 'primary', size = 'md', loading = false, pill = false, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClass(variant, size, cn(pill && 'rounded-pill', className))}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <Spinner size={16} />}
      {children}
    </button>
  );
}

export function LinkButton({
  href,
  variant = 'primary',
  size = 'md',
  className,
  children,
  ...rest
}: { href: string; variant?: Variant; size?: Size; className?: string; children: ReactNode } & Record<`data-${string}`, string>) {
  return (
    <Link href={href} className={buttonClass(variant, size, className)} {...rest}>
      {children}
    </Link>
  );
}
