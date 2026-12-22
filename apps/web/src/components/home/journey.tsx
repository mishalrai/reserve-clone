'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { VehicleArt } from '@/components/search/vehicle-art';
import { Icon } from '@/components/ui/icons';

export type JourneyStep = { title: string; text: string };

/*
 * The four steps of a booking, drawn as one road. A kilometre stone marks each step and a
 * small car drives the length of the road once, the first time the section is scrolled into
 * view. Under each stone is a miniature of what that step looks like on the site. The
 * miniatures are drawings: they are hidden from assistive technology and the words carry
 * the meaning. The road, the car and the stones are styled in globals.css (`.journey-*`).
 */
export function Journey({ steps, hold }: { steps: JourneyStep[]; hold: string }) {
  const ref = useRef<HTMLOListElement>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold: 0.3 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const scenes: ReactNode[] = [<SearchScene key="s" />, <ChooseScene key="c" />, <ReserveScene key="r" hold={hold} />, <PayScene key="p" />];

  return (
    <ol ref={ref} data-seen={seen} className="journey relative grid overflow-hidden rounded-card bg-surface shadow-card lg:grid-cols-4">
      <li aria-hidden="true" className="journey-road" role="presentation">
        <Car />
      </li>
      {steps.map((s, i) => (
        <li key={s.title} className="relative flex flex-col gap-4 py-5 pl-[5.25rem] pr-4 sm:flex-row sm:items-start sm:gap-6 lg:flex-col lg:items-stretch lg:gap-5 lg:px-5 lg:pb-5 lg:pt-[5.25rem]">
          <span aria-hidden="true" className="journey-stone" style={{ transitionDelay: `${250 + i * 620}ms` }}>
            {i + 1}
          </span>
          <div className="sm:flex-1 lg:flex-none">
            <h3 className="text-lg font-extrabold leading-tight">
              <span className="sr-only">Step {i + 1}: </span>
              {s.title}
            </h3>
            <p className="mt-1 text-sm text-secondary">{s.text}</p>
          </div>
          <div aria-hidden="true" className="flex h-36 select-none flex-col justify-center rounded-card border border-line bg-page p-3 sm:w-64 sm:flex-none lg:mt-auto lg:w-auto">
            {scenes[i]}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The car, seen from above and heading right. Turned to head down the page on narrow screens. */
function Car() {
  return (
    <svg className="journey-car" viewBox="0 0 40 20" width="40" height="20">
      <rect x="1" y="2" width="38" height="16" rx="4" fill="#fff" />
      <path d="M24 4.500h5.500c1.500 1.500 2 3.500 2 5.500s-.500 4-2 5.500H24c.800-1.700 1.200-3.500 1.200-5.500S24.800 6.200 24 4.500Z" fill="#264BC8" />
      <path d="M8 4.500h4.500c-.600 1.700-.900 3.500-.900 5.500s.300 3.800.900 5.500H8c-.800-1.700-1.200-3.500-1.200-5.500S7.200 6.200 8 4.500Z" fill="#264BC8" opacity=".55" />
      <rect x="36" y="3.500" width="3" height="3.500" rx="1" fill="#FFD166" />
      <rect x="36" y="13" width="3" height="3.500" rx="1" fill="#FFD166" />
    </svg>
  );
}

function SearchScene() {
  return (
    <div className="flex flex-col gap-2">
      <div className="relative rounded-card border border-line bg-surface px-3 py-2">
        <span className="absolute bottom-[1.05rem] left-[1.3rem] top-[1.05rem] border-l border-dashed border-edge" />
        <p className="relative flex items-center gap-2 text-sm font-extrabold">
          <span className="size-2.5 rounded-[2px] border-2 border-primary bg-surface" />
          Kathmandu
        </p>
        <p className="relative mt-2 flex items-center gap-2 text-sm font-extrabold">
          <span className="size-2.5 rounded-[2px] bg-primary" />
          Pokhara
        </p>
      </div>
      <div className="flex items-center gap-2">
        <span className="flex flex-1 items-center gap-1.5 rounded-card border border-line bg-surface px-2 py-1.5 text-xs font-semibold text-secondary">
          <Icon name="calendar" size={14} />
          Sat, 9:00
        </span>
        <span className="flex size-8 items-center justify-center rounded-btn bg-primary text-white">
          <Icon name="search" size={16} />
        </span>
      </div>
    </div>
  );
}

function ChooseScene() {
  return (
    <div className="grid grid-cols-2 gap-2">
      <div className="relative rounded-card border-2 border-primary bg-surface p-2">
        <span className="absolute -right-2 -top-2 flex size-5 items-center justify-center rounded-btn bg-primary text-white">
          <Icon name="check" size={14} strokeWidth={3} />
        </span>
        <VehicleArt />
        <p className="mt-1 text-xs font-extrabold">Jeep</p>
        <p className="flex items-center gap-1 text-[11px] font-semibold text-secondary">
          <Icon name="seat" size={12} />7 seats
        </p>
      </div>
      <div className="rounded-card border border-line bg-surface p-2">
        <VehicleArt />
        <p className="mt-1 text-xs font-extrabold">Car</p>
        <p className="flex items-center gap-1 text-[11px] font-semibold text-secondary">
          <Icon name="seat" size={12} />4 seats
        </p>
      </div>
    </div>
  );
}

function ReserveScene({ hold }: { hold: string }) {
  return (
    <div className="rounded-card border border-line bg-surface p-3">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-secondary">
        <Icon name="lock" size={14} />
        Held for you
      </p>
      <p className="mt-1 text-xl font-extrabold leading-tight tabular-nums">{hold}</p>
      <div className="mt-3 h-1.5 rounded-[2px] bg-tint">
        <div className="journey-hold h-full rounded-[2px] bg-primary" />
      </div>
    </div>
  );
}

function PayScene() {
  const options = ['Cash on the day', 'Online, in full', 'Online, an advance'];
  return (
    <ul className="flex flex-col gap-1.5">
      {options.map((o, i) => (
        <li key={o} className={`flex items-center gap-2 rounded-card border bg-surface px-2.5 py-1.5 text-xs font-bold ${i === 0 ? 'border-primary' : 'border-line text-secondary'}`}>
          <span className={`flex size-3.5 items-center justify-center rounded-[2px] border ${i === 0 ? 'border-primary' : 'border-edge'}`}>{i === 0 && <span className="size-1.5 rounded-[1px] bg-primary" />}</span>
          {o}
        </li>
      ))}
    </ul>
  );
}
