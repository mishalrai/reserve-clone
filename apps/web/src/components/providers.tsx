'use client';

import type { ReactNode } from 'react';
import { AuthProvider } from '@/components/auth/auth-provider';
import { ToastProvider } from '@/components/ui/toast';
import type { SiteSettings } from '@/lib/settings';
import { SettingsProvider } from './settings-provider';

export function Providers({ settings, children }: { settings: SiteSettings; children: ReactNode }) {
  return (
    <SettingsProvider initial={settings}>
      <ToastProvider>
        <AuthProvider>{children}</AuthProvider>
      </ToastProvider>
    </SettingsProvider>
  );
}
