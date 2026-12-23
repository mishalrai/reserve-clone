'use client';

import { SearchBand } from '@/components/search/search-band';
import { useHomePreset } from './preset';

/** The home page's search band. Other home sections (the hourly cards) can fill it in through the preset. */
export function HomeSearch() {
  const { preset, version } = useHomePreset();
  return <SearchBand preset={preset} formKey={version} heading="Book a vehicle for any road in Nepal" />;
}
