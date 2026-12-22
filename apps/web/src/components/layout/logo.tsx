import Link from 'next/link';

/**
 * Our own mark, read as "M" + "go": a small picture of a trip.
 *
 * - The box is the start: an M that is also a mountain road (white road, dashed centre line)
 *   climbing two peaks at sunrise.
 * - The word is only "go": speed lines behind it, a leaning "g", and a wheel for the "o".
 * - A dashed route runs out from under the word and ends at a destination pin.
 *
 * Everything is inline SVG and text; nothing is downloaded. Corners are the site's 4px.
 */
export function Logo({ onClick }: { onClick?: () => void }) {
  return (
    <Link href="/" onClick={onClick} className="inline-flex items-center gap-2 rounded-btn" aria-label="Mgo home" data-testid="logo">
      <svg width="40" height="40" viewBox="0 0 34 34" aria-hidden="true" className="shrink-0">
        <rect width="34" height="34" rx="4" fill="#264BC8" />
        {/* Sunrise behind the right-hand peak */}
        <circle cx="25" cy="10" r="5.2" fill="#FFD166" />
        <path d="M0 30V22l8-5 9 6 9-7 8 6v8a4 4 0 0 1-4 4H4a4 4 0 0 1-4-4Z" fill="#1C3A9E" />
        {/* The M: a road over two peaks, with its centre line */}
        <path d="M6.5 26 12.500 10.500 17 19.500 21.500 10.500 27.500 26" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M6.5 26 12.500 10.500 17 19.500 21.500 10.500 27.500 26" fill="none" stroke="#264BC8" strokeWidth="0.9" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="1.6 2.2" />
      </svg>
      <span className="relative flex -translate-y-[3px] items-baseline pr-[15px] text-[28px] font-extrabold leading-none tracking-tight text-primary" aria-hidden="true">
        {/* Speed lines: the word is already moving */}
        <svg viewBox="0 0 10 12" className="mr-[2px] h-[12px] w-[10px] self-center translate-y-[2px]" fill="none" stroke="#90A3BF" strokeWidth="1.600" strokeLinecap="round">
          <path d="M3 2h6M1 6h8M4.500 10h4.500" />
        </svg>
        <span className="inline-block -skew-x-[10deg]">g</span>
        {/* The "o" is a wheel: tyre, rim and hub */}
        <svg viewBox="0 0 20 20" className="ml-[0.04em] inline-block size-[0.6em]" fill="none">
          <circle cx="10" cy="10" r="7.700" stroke="currentColor" strokeWidth="4.200" />
          <circle cx="10" cy="10" r="3.300" fill="#FFD166" />
          <circle cx="10" cy="10" r="1.200" fill="#1C3A9E" />
        </svg>
        {/* The route: out from under the word, up to the destination pin */}
        <svg viewBox="0 0 60 12" preserveAspectRatio="none" className="absolute -bottom-[11px] left-[10px] h-[11px] w-[calc(100%-18px)]" fill="none">
          <path d="M1 3C14 11.500 40 12.500 58 2" stroke="#264BC8" strokeWidth="1.800" strokeLinecap="round" strokeDasharray="1 4.500" vectorEffect="non-scaling-stroke" />
        </svg>
        <svg viewBox="0 0 12 15" className="absolute -bottom-[2px] right-0 h-[16px] w-[13px]">
          <path d="M6 14.500C6 14.500 11 9.300 11 5.600a5 5 0 0 0-10 0C1 9.300 6 14.500 6 14.500Z" fill="#DB2719" />
          <circle cx="6" cy="5.600" r="1.800" fill="#fff" />
        </svg>
      </span>
    </Link>
  );
}
