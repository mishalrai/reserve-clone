import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import type { ReactNode } from 'react';
import { Footer } from '@/components/layout/footer';
import { Header } from '@/components/layout/header';
import { Providers } from '@/components/providers';
import { loadSettings } from '@/lib/settings.server';
import './globals.css';

const jakarta = Plus_Jakarta_Sans({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800'], variable: '--font-jakarta', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Sawari — book a vehicle anywhere in Nepal', template: '%s · Sawari' },
  description: 'Book cars, jeeps, vans and buses with a driver, self-drive rentals, tour packages and hourly hire across Nepal.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#264BC8' };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Read once here (cached for 30 seconds) and shared with every component below.
  const settings = await loadSettings();
  return (
    <html lang="en" className={jakarta.variable} data-scroll-behavior="smooth">
      <body className="flex min-h-dvh flex-col antialiased">
        <Providers settings={settings}>
          <Header />
          <main id="main" className="flex-1">
            {children}
          </main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
