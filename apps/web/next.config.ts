import type { NextConfig } from 'next';

const apiOrigin = process.env.API_ORIGIN ?? 'http://localhost:4000';
const isProd = process.env.NODE_ENV === 'production';
const google = Boolean(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID);
/** The bank's hosted payment page: the only place outside this origin a form may be posted to. */
const gateways = process.env.PAYMENT_GATEWAY_ORIGINS ?? 'https://uat.connectips.com https://login.connectips.com';

const csp = [
  "default-src 'self'",
  // Next.js needs inline bootstrap scripts; eval is allowed only for the development toolchain.
  `script-src 'self' 'unsafe-inline'${isProd ? '' : " 'unsafe-eval'"}${google ? ' https://accounts.google.com/gsi/client' : ''}`,
  `style-src 'self' 'unsafe-inline'${google ? ' https://accounts.google.com/gsi/style' : ''}`,
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${isProd ? '' : ' ws: wss:'}${google ? ' https://accounts.google.com/gsi/' : ''}`,
  `frame-src ${google ? 'https://accounts.google.com/gsi/' : "'none'"}`,
  `form-action 'self' ${gateways}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  ...(isProd ? ['upgrade-insecure-requests'] : []),
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  { key: 'Cross-Origin-Opener-Policy', value: google ? 'same-origin-allow-popups' : 'same-origin' },
  ...(isProd ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }] : []),
];

const nextConfig: NextConfig = {
  // Lets several copies run from this folder at once (development, end-to-end tests) without sharing build output.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  reactStrictMode: true,
  poweredByHeader: false,
  // Do not write generated agent notes into the repository on `next dev`.
  agentRules: false,
  experimental: { agentUpgrade: false },
  async rewrites() {
    // Only the versioned API is exposed through the site. Anything else under /api (such as the
    // API's own documentation in development) is not reachable from the web origin.
    return [{ source: '/api/v1/:path*', destination: `${apiOrigin}/api/v1/:path*` }];
  },
  async headers() {
    // The API sets its own headers on what it serves; these cover the pages.
    return [{ source: '/((?!api/).*)', headers: securityHeaders }];
  },
};

export default nextConfig;
