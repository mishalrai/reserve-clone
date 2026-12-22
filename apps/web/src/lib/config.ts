/** Public, build-time configuration. Nothing secret belongs here. */
export const SUPPORT_PHONE = process.env.NEXT_PUBLIC_SUPPORT_PHONE ?? '+977-0000000000';
export const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? 'support@example.test';
export const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? '';
export const telHref = (phone: string) => `tel:${phone.replace(/[^+\d]/g, '')}`;
/** Earliest pickup the search form offers; the API has the final say (TOO_SOON). */
export const MIN_LEAD_MINUTES = 60;
export const PHONE_RE = /^\+[1-9]\d{7,14}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
