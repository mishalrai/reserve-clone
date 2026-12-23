'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { SearchPreset } from '@/components/search/search-card';

/** Asks the home search to open (it may be collapsed into the compact bar). `detail` names the field to start in. */
export const OPEN_SEARCH = 'mgo:open-search';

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
    // The search form is always within reach at the top of the screen: open it at the date field.
    requestAnimationFrame(() => window.dispatchEvent(new CustomEvent(OPEN_SEARCH, { detail: 'when' })));
  }, []);
  const value = useMemo(() => state, [state]);
  return (
    <PresetContext.Provider value={apply}>
      <StateContext.Provider value={value}>{children}</StateContext.Provider>
    </PresetContext.Provider>
  );
}

/** The preset the search form should start from, and a counter that changes when a new one is applied. */
export const useHomePreset = () => useContext(StateContext);
