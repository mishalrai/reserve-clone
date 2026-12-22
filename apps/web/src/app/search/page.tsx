import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SearchResults } from '@/components/search/search-results';
import { PageLoading } from '@/components/ui/misc';

export const metadata: Metadata = { title: 'Available vehicles' };

export default function SearchPage() {
  return (
    <Suspense fallback={<PageLoading label="Finding vehicles…" />}>
      <SearchResults />
    </Suspense>
  );
}
