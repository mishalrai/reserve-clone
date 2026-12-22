import type { ReactNode } from 'react';
import { VehicleArt } from '@/components/search/vehicle-art';
import { Icon } from '@/components/ui/icons';

export type JourneyStep = { title: string; text: string };

/*
 * The four steps of a booking, side by side on one surface. Each step has its number, a
 * title, one line of text and a miniature of what that step looks like on the site. The
 * miniatures are drawings: they are hidden from assistive technology and the words carry
 * the meaning.
 */
export function Journey({ steps, hold }: { steps: JourneyStep[]; hold: string }) {
  const scenes: ReactNode[] = [<SearchScene key="s" />, <ChooseScene key="c" />, <ReserveScene key="r" hold={hold} />, <PayScene key="p" />];

  return (
    <ol className="grid divide-y divide-line rounded-card bg-surface shadow-card lg:grid-cols-4 lg:divide-x lg:divide-y-0">
      {steps.map((s, i) => (
        <li key={s.title} className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:gap-6 lg:flex-col lg:items-stretch lg:gap-5">
          <div className="flex gap-3 sm:flex-1 lg:flex-none">
            <span aria-hidden="true" className="flex size-8 flex-none items-center justify-center rounded-btn bg-tint text-sm font-extrabold text-primary">
              {i + 1}
            </span>
            <div>
              <h3 className="text-lg font-extrabold leading-8">
                <span className="sr-only">Step {i + 1}: </span>
                {s.title}
              </h3>
              <p className="mt-1 text-sm text-secondary">{s.text}</p>
            </div>
          </div>
          <div aria-hidden="true" className="flex h-36 select-none flex-col justify-center rounded-card border border-line bg-page p-3 sm:w-64 sm:flex-none lg:mt-auto lg:w-auto">
            {scenes[i]}
          </div>
        </li>
      ))}
    </ol>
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
        <div className="h-full w-[62%] rounded-[2px] bg-primary" />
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
