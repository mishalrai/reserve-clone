import { HomeHotDeals } from '@/components/home/hot-deals';
import { HomeHourly } from '@/components/home/hourly';
import { Journey, type JourneyStep } from '@/components/home/journey';
import { Newsletter } from '@/components/home/newsletter';
import { HomePresetProvider, HomeSearchCard } from '@/components/home/preset';
import { VehicleArt } from '@/components/search/vehicle-art';
import { LinkButton } from '@/components/ui/button';
import { holdLabel, type SiteSettings } from '@/lib/settings';
import { loadSettings } from '@/lib/settings.server';

const steps = (settings: SiteSettings): JourneyStep[] => [
  { title: 'Search', text: 'Tell us where and when. You only see vehicles that are free for your trip.' },
  { title: 'Choose', text: 'Compare vehicles with the full price, photos and what is included.' },
  { title: 'Reserve', text: `Your vehicle is held for ${holdLabel(settings)} while you add your details.` },
  { title: 'Pay your way', text: 'Cash on the day, or online in full or as an advance.' },
];

export default async function HomePage() {
  const settings = await loadSettings();
  return (
    <HomePresetProvider>
      <section className="hero-pattern" aria-labelledby="hero-title">
        <div className="mx-auto grid max-w-[1440px] items-center gap-4 px-4 pb-28 pt-10 md:grid-cols-[1.1fr_1fr] md:px-8 md:pb-32 md:pt-14 xl:px-gutter">
          <div>
            <h1 id="hero-title" className="text-3xl font-bold leading-tight text-white md:text-[40px]">
              The right vehicle for every road in Nepal
            </h1>
            <p className="mt-3 max-w-xl text-base text-white/90">Cars, jeeps, vans and buses with trusted local drivers. See the full price, reserve in a minute, pay the way that suits you.</p>
          </div>
          <VehicleArt tone="white" className="mx-auto max-w-[420px] drop-shadow-xl" />
        </div>
      </section>

      <div className="mx-auto -mt-24 max-w-[1100px] px-4 md:-mt-28">
        <HomeSearchCard />
      </div>

      <div className="mx-auto mt-20 flex max-w-[1440px] flex-col gap-16 px-4 md:px-8 xl:px-gutter [&>*]:min-w-0">
        <HomeHotDeals />
        <HomeHourly />

        <section aria-labelledby="how-title" data-testid="home-how-it-works">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="how-title" className="text-2xl font-extrabold">
                Booked in four steps, right here
              </h2>
              <p className="text-sm text-secondary">No app to install. It all works in your browser.</p>
            </div>
            <LinkButton href="/how-it-works" variant="outline" data-testid="home-how-link">
              How it works
            </LinkButton>
          </div>
          <Journey steps={steps(settings)} hold={holdLabel(settings)} />
        </section>

        <Newsletter />
      </div>
    </HomePresetProvider>
  );
}
