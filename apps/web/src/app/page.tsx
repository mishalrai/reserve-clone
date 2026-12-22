import { HomeHotDeals } from '@/components/home/hot-deals';
import { HomeHourly } from '@/components/home/hourly';
import { Journey, type JourneyStep } from '@/components/home/journey';
import { Newsletter } from '@/components/home/newsletter';
import { HomePresetProvider, HomeSearchCard } from '@/components/home/preset';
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
            <section aria-labelledby="hero-title" className="border-b border-line/60 bg-surface shadow-card">
        {/* A white band across the whole page, joined to the header, holding the search form. */}
        <div className="mx-auto max-w-[1440px] px-4 md:px-8 xl:px-gutter">
          <h1 id="hero-title" className="sr-only">
            Book a vehicle for any road in Nepal
          </h1>
          <HomeSearchCard />
        </div>
      </section>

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
