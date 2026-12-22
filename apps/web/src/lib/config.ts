/** Public, build-time configuration. Nothing secret belongs here. */
// The support contact shown on the site comes from the API's public settings (lib/settings.ts).
// These two are only the fallback for when that endpoint cannot be reached.
export const SUPPORT_PHONE = process.env.NEXT_PUBLIC_SUPPORT_PHONE ?? '+977-0000000000';
export const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? 'support@example.test';
export const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? '';
export const telHref = (phone: string) => `tel:${phone.replace(/[^+\d]/g, '')}`;
export const PHONE_RE = /^\+[1-9]\d{7,14}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
