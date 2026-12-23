import type { Metadata } from 'next';
import { Suspense } from 'react';
import { HotDealsList } from '@/components/search/hot-deals-list';
import { PageLoading } from '@/components/ui/misc';

export const metadata: Metadata = { title: 'Hot deals' };

export default function HotDealsPage() {
  return (
    <>
      {/* The top of the page is one white section: this title, then the filter and popular routes. */}
      <div className="bg-surface">
        <div className="mx-auto max-w-[1440px] px-4 pb-2 pt-8 md:px-8 xl:px-gutter">
          <h1 className="text-2xl font-extrabold md:text-3xl">Hot deals</h1>
          <p className="mt-1 max-w-2xl text-sm text-secondary">Vehicles already heading your way, offered at a fixed price for a short window. Each deal can be booked once.</p>
        </div>
      </div>
      <Suspense
        fallback={
          <div className="border-t border-line/60 py-8">
            <PageLoading />
          </div>
        }
      >
        <HotDealsList />
      </Suspense>
    </>
  );
}
