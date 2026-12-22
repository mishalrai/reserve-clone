import 'server-only';
import { cache } from 'react';
import { FALLBACK_SETTINGS, parseSettings, type SiteSettings } from './settings';

const API_ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:4000';
/** How long the server may reuse one answer. The API itself lets browsers keep it for 30 seconds. */
export const SETTINGS_REVALIDATE_SECONDS = 30;

/**
 * The public settings, read once per request (and at most once every 30 seconds across
 * requests). Never throws: when the API is down or answers with something unexpected the
 * built-in defaults are returned with `live: false`, and the browser tries again by itself.
 */
export const loadSettings = cache(async (): Promise<SiteSettings> => {
  try {
    const res = await fetch(`${API_ORIGIN}/api/v1/settings/public`, {
      next: { revalidate: SETTINGS_REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(3000),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return FALLBACK_SETTINGS;
    const parsed = parseSettings(await res.json());
    return parsed ? { ...parsed, live: true, fetchedAt: Date.now() } : FALLBACK_SETTINGS;
  } catch {
    return FALLBACK_SETTINGS;
  }
});
