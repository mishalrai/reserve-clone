import { HomeHotDeals } from '@/components/home/hot-deals';
import { HomeHourly } from '@/components/home/hourly';
import { HomeSearch } from '@/components/home/home-search';
import { Newsletter } from '@/components/home/newsletter';
import { HomePresetProvider } from '@/components/home/preset';

export default function HomePage() {
  return (
    <HomePresetProvider>
      <HomeSearch />

      <div className="mx-auto mt-20 flex max-w-[1440px] flex-col gap-16 px-4 md:px-8 xl:px-gutter [&>*]:min-w-0">
        <HomeHotDeals />
        <HomeHourly />
        <Newsletter />
      </div>
    </HomePresetProvider>
  );
}
