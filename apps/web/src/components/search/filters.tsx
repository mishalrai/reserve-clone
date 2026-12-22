'use client';

import { useId } from 'react';
import { ENGINES, SORTS } from '@/lib/search';
import type { EngineType, SortKey } from '@/lib/types';

const groupLabel = 'text-xs font-bold uppercase tracking-[0.12em] text-secondary';

/** Engine filter and sort order. Each change is written to the URL by the caller. */
export function Filters({
  engine,
  sort,
  onEngine,
  onSort,
  idPrefix,
}: {
  engine: EngineType[];
  sort: SortKey | '';
  onEngine: (next: EngineType[]) => void;
  onSort: (next: SortKey) => void;
  idPrefix: string;
}) {
  const uid = useId();
  return (
    <div className="flex flex-col gap-7" data-testid={`${idPrefix}-filters`}>
      <fieldset>
        <legend className={groupLabel}>Engine</legend>
        <div className="mt-3 flex flex-col gap-1">
          {ENGINES.map((e) => {
            const id = `${uid}-engine-${e.value}`;
            const checked = engine.includes(e.value);
            return (
              <div key={e.value} className="flex min-h-10 items-center gap-3">
                <input
                  id={id}
                  type="checkbox"
                  checked={checked}
                  onChange={() => onEngine(checked ? engine.filter((x) => x !== e.value) : [...engine, e.value])}
                  className="size-5 accent-primary"
                  data-testid={`filter-engine-${e.value.toLowerCase()}`}
                />
                <label htmlFor={id} className="text-base font-semibold text-secondary">
                  {e.label}
                </label>
              </div>
            );
          })}
        </div>
      </fieldset>

      {(['Price', 'Year'] as const).map((group) => (
        <fieldset key={group}>
          <legend className={groupLabel}>{group === 'Price' ? 'Sort by price' : 'Sort by year'}</legend>
          <div className="mt-3 flex flex-col gap-1">
            {SORTS.filter((s) => s.group === group).map((s) => {
              const id = `${uid}-sort-${s.value}`;
              return (
                <div key={s.value} className="flex min-h-10 items-center gap-3">
                  <input id={id} type="radio" name={`${uid}-sort`} checked={sort === s.value} onChange={() => onSort(s.value)} className="size-5 accent-primary" data-testid={`sort-${s.value}`} />
                  <label htmlFor={id} className="text-base font-semibold text-secondary">
                    {s.label}
                  </label>
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}
      <p className="text-xs text-secondary">One sort order applies at a time.</p>
    </div>
  );
}
