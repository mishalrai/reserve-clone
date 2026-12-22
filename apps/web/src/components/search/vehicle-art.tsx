import { cn } from '@/lib/cn';

/** Stand-in drawing used when a vehicle has no photo. */
export function VehicleArt({ className, tone = 'primary' }: { className?: string; tone?: 'primary' | 'white' }) {
  const body = tone === 'white' ? '#ffffff' : '#264BC8';
  const glass = tone === 'white' ? '#D6E4FD' : '#D6E4FD';
  return (
    <svg viewBox="0 0 320 140" className={cn('h-auto w-full', className)} role="img" aria-label="Vehicle illustration">
      <ellipse cx="160" cy="124" rx="130" ry="8" fill="#1A202C" opacity="0.08" />
      <path d="M28 100c-6 0-10-4-10-10V78c0-7 4-12 11-14l36-9 26-27c5-5 11-8 18-8h86c8 0 15 3 20 9l22 27 46 9c9 2 15 9 15 18v7c0 6-4 10-10 10Z" fill={body} />
      <path d="M100 34c2-2 5-3 8-3h36v26H78Zm52-3h42c4 0 7 2 9 4l18 22h-69Z" fill={glass} />
      <rect x="20" y="82" width="280" height="6" rx="3" fill="#1A202C" opacity="0.12" />
      <circle cx="88" cy="102" r="22" fill="#1A202C" />
      <circle cx="88" cy="102" r="10" fill="#C3D4E9" />
      <circle cx="236" cy="102" r="22" fill="#1A202C" />
      <circle cx="236" cy="102" r="10" fill="#C3D4E9" />
      <rect x="282" y="70" width="14" height="7" rx="3" fill="#FFD166" />
    </svg>
  );
}

/** A vehicle photo from the API's file endpoint, or the drawing when there is none. */
export function VehiclePhoto({ src, alt, className }: { src: string | null | undefined; alt: string; className?: string }) {
  if (!src || !src.startsWith('/api/')) {
    return (
      <div className={cn('flex items-center justify-center rounded-card bg-page p-4', className)}>
        <VehicleArt />
      </div>
    );
  }
  return <img src={src} alt={alt} loading="lazy" decoding="async" className={cn('rounded-card bg-page object-cover', className)} />;
}
