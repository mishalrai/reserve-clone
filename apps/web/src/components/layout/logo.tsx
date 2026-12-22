import Link from 'next/link';

/** Our own mark: a road curving through a rounded square, drawn inline. */
export function Logo({ onClick }: { onClick?: () => void }) {
  return (
    <Link href="/" onClick={onClick} className="inline-flex items-center gap-2 rounded-btn" aria-label="Sawari home" data-testid="logo">
      <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
        <rect width="34" height="34" rx="9" fill="#264BC8" />
        <path d="M9 25c0-7 16-5 16-12 0-3-3-4-6-4" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" />
        <circle cx="9" cy="25" r="2.6" fill="#D6E4FD" />
      </svg>
      <span className="text-xl font-extrabold tracking-tight text-primary">Sawari</span>
    </Link>
  );
}
