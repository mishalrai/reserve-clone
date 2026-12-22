'use client';

import { CheckboxGroup, RadioGroup } from '@/components/ui/controls';
import { ENGINES, SORTS } from '@/lib/search';
import type { EngineType, SortKey } from '@/lib/types';

const groupLabel = 'text-xs font-bold uppercase tracking-[0.12em] text-secondary';

/**
 * Engine filter and sort order. Each change is written to the URL by the caller.
 * `sort` is '' where the list has no order chosen yet (hot deals in their default order).
 */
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
  return (
    <div className="flex flex-col gap-7" data-testid={`${idPrefix}-filters`}>
      <CheckboxGroup label="Engine" legendClassName={groupLabel} value={engine} onChange={onEngine} options={ENGINES.map((e) => ({ value: e.value, label: e.label, testId: `filter-engine-${e.value.toLowerCase()}` }))} />
      {/* One control: the list is ordered by exactly one of these at a time. */}
      <RadioGroup label="Sort by" legendClassName={groupLabel} value={sort} onChange={onSort} options={SORTS.map((s) => ({ value: s.value, label: s.label, testId: `sort-${s.value}` }))} testId="sort-options" />
    </div>
  );
}
