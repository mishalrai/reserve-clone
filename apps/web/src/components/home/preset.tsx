'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { SearchCard, type SearchPreset } from '@/components/search/search-card';

const PresetContext = createContext<(preset: SearchPreset) => void>(() => {});

/** Lets other home sections (the hourly cards) fill in the search form and bring it into view. */
export const useApplyPreset = () => useContext(PresetContext);

interface State {
  preset: SearchPreset | undefined;
  version: number;
}
const StateContext = createContext<State>({ preset: undefined, version: 0 });

export function HomePresetProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ preset: undefined, version: 0 });
  const apply = useCallback((preset: SearchPreset) => {
    setState((s) => ({ preset, version: s.version + 1 }));
    requestAnimationFrame(() => {
      const el = document.getElementById('search');
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.querySelector<HTMLElement>('[data-testid="search-pickup-at"]')?.focus({ preventScroll: true });
    });
  }, []);
  const value = useMemo(() => state, [state]);
  return (
    <PresetContext.Provider value={apply}>
      <StateContext.Provider value={value}>{children}</StateContext.Provider>
    </PresetContext.Provider>
  );
}

export function HomeSearchCard() {
  const { preset, version } = useContext(StateContext);
  return (
    <div id="search" className="scroll-mt-24">
      <SearchCard key={version} preset={preset} flat />
    </div>
  );
}
