# Security Threat Model

Status: design-time model, written before any application code. Mitigations are **planned**
until SECURITY_CHECKLIST.md shows evidence. Revisit when a component is added or exposed.

## Assets

| Asset | Why it matters |
|---|---|
| Customer accounts and sessions | Account takeover leads to fraudulent bookings and data exposure |
| Personal data: names, emails, phone numbers, pickup points | Privacy; legal exposure |
| Identity documents (licence, ID, passport) | Highest-sensitivity personal data |
| Bookings and vehicle availability | Integrity is the product; double bookings cost money and trust |
| Prices, promo codes, settings | Tampering means selling below cost |
| Payment and refund records | Financial loss; reconciliation depends on them |
| Staff accounts and the admin dashboard | Full control of everything above |
| Secrets: JWT key, gateway signing key, provider credentials, MFA encryption key | Compromise defeats other controls |
| Audit log | Needed to detect and investigate abuse |

## Actors

| Actor | Capability |
|---|---|
| Anonymous visitor | Public search and content; auth endpoints |
| Customer | Own profile, documents, bookings, payments, notifications |
| Staff (five roles) | Admin routes, limited by permission |
| Payment gateway | Redirects the customer back; answers validation calls |
| Attacker, unauthenticated | Scripts against public and auth endpoints |
| Attacker, authenticated customer | Tries to reach other customers' data or staff functions |
| Malicious or careless insider | Valid staff account used beyond its purpose |
| Compromised dependency or leaked secret | Code execution or forged tokens |

## Trust boundaries

1. Internet → web app (Next.js).
2. Web app → API (`/api` proxy). The API trusts nothing from the browser except a valid token.
3. API → PostgreSQL.
4. API → object storage.
5. API → external providers (ConnectIPS, Google, SMTP, SMS).
6. Customer browser ↔ payment gateway (outside our control; the return is untrusted input).
7. CI / deployment → staging host.

## Threats and planned mitigations

S = spoofing, T = tampering, R = repudiation, I = information disclosure, D = denial of
service, E = elevation of privilege.

### Authentication

| # | Threat | Type | Mitigation |
|---|---|---|---|
| A1 | Credential stuffing and brute force | S | Per-IP and per-identifier throttling, lockout with backoff, Argon2id |
| A2 | Account enumeration through register, login, reset, OTP | I | Identical responses and equalised timing |
| A3 | Stolen refresh token replayed | S | Rotation on every use; reuse revokes the session family; httpOnly, Secure, SameSite=Strict cookie |
| A4 | Access token stolen by script injection | S/I | Token kept in memory only, 15-minute life; CSP; no user HTML rendered |
| A5 | One-time code guessed | S | Six digits, hashed, 10-minute expiry, five attempts, resend cool-down |
| A6 | Password-reset token leaked or reused | S | Single use, hashed, 30-minute expiry, all sessions revoked |
| A7 | Forged or mis-audienced Google ID token | S | Signature, issuer, audience, expiry and verified-email checks |
| A8 | Session fixation | S | Session and tokens issued only after successful authentication; new session on privilege change |
| A9 | Staff account takeover | S/E | Mandatory TOTP; MFA state bound to the session; recovery codes hashed |

### Authorisation

| # | Threat | Type | Mitigation |
|---|---|---|---|
| Z1 | Customer reads or changes another customer's booking, document or payment (IDOR) | I/T | Queries filtered by session user id; random ids; tests per endpoint |
| Z2 | Customer calls admin routes | E | Deny-by-default guard; staff role and MFA required on the admin prefix |
| Z3 | Staff role exceeds its remit (support agent issuing refunds) | E | Per-route permissions; finance and super-admin permissions separated |
| Z4 | Role or status set through request body (mass assignment) | E/T | Whitelisting validation pipe; explicit DTOs; role change only on a dedicated super-admin route |
| Z5 | Admin action denied later | R | Append-only audit log with actor, target, IP |

### Booking and pricing

| # | Threat | Type | Mitigation |
|---|---|---|---|
| B1 | Two customers book the same vehicle for overlapping times | T | Database exclusion constraint; per-vehicle advisory lock |
| B2 | Hold hoarding to block availability | D | Short expiry; limit on concurrent holds per user; authenticated only |
| B3 | Client submits its own price or total | T | Server recomputes from stored fares at confirmation; snapshot kept |
| B4 | Promo code overuse through parallel requests | T | Usage counted and limited inside the booking transaction |
| B5 | Duplicate submission creates two bookings | T | Idempotency key unique per user |
| B6 | Illegal state jump (confirm without paying, complete a cancelled booking) | T | Central state machine; transitions restricted by role and current state |
| B7 | Cancellation refund miscalculated in the customer's favour | T | Pure, unit-tested policy function using server time |

### Payments

| # | Threat | Type | Mitigation |
|---|---|---|---|
| P1 | Forged "success" return from the gateway | S/T | Return parameters are never trusted; server validates with the gateway before marking paid |
| P2 | Paying less than the amount due | T | Amount and currency taken from the booking; validated amount must match |
| P3 | Replay of a successful transaction against another booking | T | Transaction id unique and bound to one payment |
| P4 | Duplicate callbacks double-credit | T | Idempotent verification; state check inside a transaction |
| P5 | Unauthorised or excessive refund | T/E | Finance permission; capped at captured amount; audited |
| P6 | Development gateway simulator reachable in a real environment | S | Module refuses to load when `NODE_ENV=production`; staging uses the gateway's sandbox |
| P7 | Signing key leaked | I | Key from environment or mounted secret; never in the repository or logs |

### Input, output, files

| # | Threat | Type | Mitigation |
|---|---|---|---|
| I1 | SQL injection | T/I | Prisma parameterisation; raw SQL only as tagged templates |
| I2 | Stored or reflected XSS | T/I | React escaping; sanitised Markdown; CSP |
| I3 | CSRF against cookie-authenticated endpoints | T | Bearer token for state changes; Origin check on refresh and logout; SameSite=Strict |
| I4 | SSRF | I | No user-supplied URLs fetched; outbound hosts fixed by configuration |
| I5 | Malicious upload (script as image, oversized file, path traversal in name) | T/E | Magic-byte type check, allow-list, size limit, server-generated keys, `nosniff`, attachment disposition |
| I6 | Identity documents fetched by guessing URLs | I | Private storage; authorised endpoint only; access audited |
| I7 | CSV injection in exported reports | T | Cells starting with `= + - @` are prefixed |
| I8 | Command injection | E | No shell execution with user input |

### Platform

| # | Threat | Type | Mitigation |
|---|---|---|---|
| X1 | Secrets committed or logged | I | Git-ignored env files; startup validation; log redaction |
| X2 | Vulnerable dependency | E | Lockfile; audit in CI |
| X3 | Request floods on search and auth | D | Rate limits; pagination caps; body size limits |
| X4 | Database reachable from outside | I/T | Private network; least-privilege role |
| X5 | Data loss | D | Scheduled dumps; restore tested |
| X6 | Staging exposed with weak access | I | Access restriction in front of staging; synthetic data only |
| X7 | Verbose errors leak internals | I | Global exception filter; stack traces only in logs |

## Residual risks accepted for now

- Email and SMS providers see message contents (booking details, one-time codes).
- Access tokens remain valid for up to 15 minutes after a role change unless the session is
  revoked; session revocation is checked on every request to close this.
- The card gateway integration is unimplemented, so its threats are not modelled.
