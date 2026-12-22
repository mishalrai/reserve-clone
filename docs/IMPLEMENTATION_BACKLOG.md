# Implementation Backlog

One row per requirement. Statuses: Not started · Investigating · Planned · In progress ·
Implemented · Testing · Verified · Blocked. **Implemented is not Verified**: a row becomes
Verified only when the tests named in it were run and passed, with the result recorded.

Priority: **P0** needed for a customer to book and staff to operate · **P1** needed for the
staging release · **P2** can follow.

Source in the description: (R) reproduces observed reference behaviour, (S) stated by the
reference but not observed, (I) independent design.

## Reference investigation (REF)

| ID | Description | Priority | Status | Files | Tests | Result | Security notes | Remaining |
|---|---|---|---|---|---|---|---|---|
| REF-01 | Map public pages, routes and navigation | P0 | Verified | docs/reference-analysis/WEBSITE_MAP.md, PAGE_INVENTORY.md | n/a | Documented 2026-12-22 | Read-only; nothing submitted | Marketing domain, privacy text not read |
| REF-02 | Exercise booking workflows and classify the twelve booking types | P0 | Verified | docs/reference-analysis/BOOKING_WORKFLOWS.md, FUNCTIONALITY_MATRIX.md, USER_JOURNEYS.md | n/a | Documented 2026-12-22 | Stopped before any submission | Round-trip results, hot-deal booking not exercised |
| REF-03 | Record pricing observations and stated rules | P0 | Verified | docs/reference-analysis/PRICING_RULES.md | n/a | Documented 2026-12-22 | | Formulas are not observable |
| REF-04 | Record design tokens and layout patterns | P1 | Verified | docs/reference-analysis/DESIGN_SYSTEM.md | n/a | Documented 2026-12-22 (desktop only) | | Tablet and mobile not investigated |
| REF-05 | List gaps and owner decisions | P0 | Verified | docs/reference-analysis/REFERENCE_GAPS.md | n/a | Documented 2026-12-22 | | G-1 to G-5 await the owner |

## Authentication and accounts (AUTH)

| ID | Description | Priority | Status | Files | Tests | Result | Security notes | Remaining |
|---|---|---|---|---|---|---|---|---|
| AUTH-01 | Register with full name, email, password; consent to terms (R) | P0 | Not started | | | | Argon2id; no account enumeration | |
| AUTH-02 | Email verification by one-time code (I) | P0 | Not started | | | | Hashed code, expiry, attempt limit | |
| AUTH-03 | Sign in with email and password (R) | P0 | Not started | | | | Generic failure message; timing equalised | |
| AUTH-04 | Sign in with a one-time code sent to email or phone (R) | P1 | Not started | | | | Resend cool-down; throttled | |
| AUTH-05 | Sign in with Google, ID token verified server-side (R) | P1 | Not started | | | | Audience, issuer, expiry, verified email | Needs OAuth client id for live check |
| AUTH-06 | Forgot / reset password by single-use emailed token (R) | P0 | Not started | | | | Sessions revoked on reset | |
| AUTH-07 | Change password; set password for Google/OTP accounts (R) | P1 | Not started | | | | Current password or fresh session required | |
| AUTH-08 | Short-lived access token, rotating refresh token, session list, revocation, logout (I) | P0 | Not started | | | | Reuse of a rotated token revokes the session | |
| AUTH-09 | Login throttling and temporary lockout (I) | P0 | Not started | | | | Per IP and per identifier | |
| AUTH-10 | TOTP second factor, mandatory for staff (I) | P0 | Not started | | | | Secret encrypted at rest; recovery codes hashed | |
| AUTH-11 | Profile: view and edit name and phone; phone verification by code (R) | P1 | Not started | | | | Email change not self-service | |

## Catalogue and search (CAT)

| ID | Description | Priority | Status | Files | Tests | Result | Security notes | Remaining |
|---|---|---|---|---|---|---|---|---|
| CAT-01 | Locations (city, airport, hotel, landmark) with search-as-you-type, excluding the chosen pickup (R) | P0 | Not started | | | | Public, rate-limited | |
| CAT-02 | Vehicle types with seat ranges (R) | P0 | Not started | | | | | |
| CAT-03 | Search one-way and round trip (R) | P0 | Not started | | | | Input validation on dates and ids | |
| CAT-04 | Search self-drive by pickup location and period (R) | P0 | Not started | | | | | |
| CAT-05 | Search vehicle-based tour packages by city and package (R) | P0 | Not started | | | | | |
| CAT-06 | Search hourly rental by city and plan (R) | P0 | Not started | | | | | |
| CAT-07 | Results: engine filter, year and price sorts, supplier, inclusion badges, discounted price, pagination (R) | P0 | Not started | | | | | |
| CAT-08 | Vehicle information: gallery, specification, cost breakdown, inclusions/exclusions, cancellation conditions (R) | P0 | Not started | | | | | |
| CAT-09 | Hot deals: fixed route, time window, fixed price; home carousel, listing, route chips (R) | P1 | Not started | | | | | |
| CAT-11 | Multi-city shows a contact prompt (R) | P2 | Not started | | | | | |
| CAT-12 | Search state carried in the URL (R) | P0 | Not started | | | | | |
| CAT-13 | Only ACTIVE vehicles of active suppliers appear in search (I) | P0 | Not started | | | | | |

## Booking engine (BKG)

| ID | Description | Priority | Status | Files | Tests | Result | Security notes | Remaining |
|---|---|---|---|---|---|---|---|---|
| BKG-01 | Selecting a vehicle creates a hold with an expiry and a countdown (R) | P0 | Not started | | | | Authenticated; idempotency key | |
| BKG-02 | No two overlapping active allocations per vehicle, enforced in the database (I) | P0 | Not started | | | | Race condition control | |
| BKG-03 | Expired holds release the vehicle automatically (I) | P0 | Not started | | | | | |
| BKG-04 | Price quote computed and re-verified on the server; breakdown and snapshot stored (R) | P0 | Not started | | | | Client prices never trusted | |
| BKG-05 | Trips of up to 4 days priced as a lump sum; longer per day (S) | P1 | Not started | | | | | Boundary per G-3 |
| BKG-06 | Checkout captures contact, pickup point, drop-off point, optional flight number, notes (R/S) | P0 | Not started | | | | Output escaped; length limits | |
| BKG-07 | Promo code validation and application (R) | P1 | Not started | | | | Usage limits enforced atomically | |
| BKG-08 | Estimated arrival time from route duration (R) | P2 | Not started | | | | | |
| BKG-09 | State machine with audited transitions (I) | P0 | Not started | | | | Transitions restricted by role | |
| BKG-10 | Customer cancellation with refund from the published policy (S) | P0 | Not started | | | | Owner-only; idempotent | 48–24h tier per G-2 |
| BKG-12 | Passenger count must not exceed capacity (I) | P1 | Not started | | | | | |
| BKG-13 | Self-drive needs an approved driving licence before confirmation (S) | P1 | Not started | | | | | |
| BKG-14 | Booking history with cancelled toggle; booking detail with payment status and driver details (R/S) | P0 | Not started | | | | Object-level authorisation | |
| BKG-15 | Unique, non-guessable booking references (I) | P0 | Not started | | | | | |
| BKG-16 | Availability blocks per vehicle (maintenance, private use) respected by search and holds (I) | P1 | Not started | | | | | |

## Payments (PAY)

| ID | Description | Priority | Status | Files | Tests | Result | Security notes | Remaining |
|---|---|---|---|---|---|---|---|---|
| PAY-01 | Methods: cash, ConnectIPS, card behind an interface (R) | P0 | Not started | | | | No card data stored | Card needs a bank gateway |
| PAY-02 | Pay in full or pay a configurable advance (S) | P1 | Not started | | | | Amount derived on the server | Percentage per G-4 |
| PAY-03 | ConnectIPS: signed request, return handling, server-side validation of amount and status (I) | P0 | Not started | | | | Signature; amount and currency check | Needs UAT credentials to verify |
| PAY-04 | Idempotent payment creation and verification; duplicate callbacks harmless (I) | P0 | Not started | | | | Replay protection | |
| PAY-05 | Failed or abandoned payment leaves the booking unpaid and releases it on expiry (I) | P0 | Not started | | | | | |
| PAY-06 | Cash collection recorded by staff (I) | P1 | Not started | | | | Permission-gated, audited | |
| PAY-07 | Refund requests from cancellations; staff approve and record settlement (S) | P0 | Not started | | | | Capped at captured amount; finance permission | |
| PAY-08 | Payment ledger with reconciliation status and audit trail (I) | P1 | Not started | | | | | |

## Customer extras (CUS)

| ID | Description | Priority | Status | Files | Tests | Result | Security notes | Remaining |
|---|---|---|---|---|---|---|---|---|
| CUS-01 | In-app notifications with unread count (R) | P1 | Not started | | | | Owner-only | |
| CUS-02 | Email and SMS notifications for booking events (S) | P1 | Not started | | | | No secrets or codes in logs | Needs SMTP and SMS credentials for live delivery |
| CUS-03 | Newsletter subscription (R) | P2 | Not started | | | | Rate-limited | |
| CUS-04 | Driving licence / ID upload and verification status (S) | P1 | Not started | | | | Type by magic bytes; private storage | |
| CUS-06 | Content pages: how it works, terms, privacy, FAQ, about, contact (R) | P1 | Not started | | | | Sanitised rendering | |

## Administration (ADM)

| ID | Description | Priority | Status | Files | Tests | Result | Security notes | Remaining |
|---|---|---|---|---|---|---|---|---|
| ADM-01 | Dashboard: booking, revenue, vehicle and customer statistics; pending bookings; recent activity | P1 | Not started | | | | Staff + MFA | |
| ADM-02 | Customers: search, view, suspend/reactivate, booking history; staff accounts and role assignment | P0 | Not started | | | | Role changes super-admin only, audited | |
| ADM-03 | Suppliers: create, edit, logo, activate/deactivate | P0 | Not started | | | | | |
| ADM-04 | Vehicles: create, edit, deactivate, images, specifications, pricing overrides, availability blocks | P0 | Not started | | | | Upload validation | |
| ADM-05 | Bookings: list, filter, detail, approve/reject, status updates, driver assignment, cancel with reason | P0 | Not started | | | | Transitions audited | |
| ADM-06 | Drivers: create, edit, licence details, activate/deactivate | P1 | Not started | | | | | |
| ADM-07 | Payments: records, transaction references, reconciliation | P1 | Not started | | | | Finance permission | |
| ADM-08 | Refunds: approve, reject, record settlement | P0 | Not started | | | | Finance permission; audited | |
| ADM-09 | Promotions: create, validity, usage limits, eligibility, usage tracking | P1 | Not started | | | | | |
| ADM-10 | Hot deals: create, cancel | P1 | Not started | | | | | |
| ADM-11 | Tour packages and hourly plans with prices per vehicle type | P0 | Not started | | | | | |
| ADM-13 | Vehicle categories, locations, routes and route fares | P0 | Not started | | | | | |
| ADM-14 | Content pages and FAQs | P1 | Not started | | | | Sanitised Markdown | |
| ADM-16 | Audit log viewer | P1 | Not started | | | | Read-only | |
| ADM-17 | Settings: hold minutes, advance percentage, cancellation tiers | P1 | Not started | | | | Super-admin only, audited | |
| ADM-18 | Role-based permissions enforced on every admin route | P0 | Not started | | | | Deny by default | |
| ADM-19 | Reports: bookings and revenue, CSV export | P1 | Not started | | | | CSV injection guarded | |
| ADM-21 | Customer verification review: approve or reject identity documents | P1 | Not started | | | | Document access audited | |

## Platform (OPS)

| ID | Description | Priority | Status | Files | Tests | Result | Security notes | Remaining |
|---|---|---|---|---|---|---|---|---|
| OPS-01 | Background jobs: hold expiry, notification delivery, payment re-verification | P0 | Not started | | | | | |
| OPS-02 | Health and readiness endpoints, structured logs with redaction, request ids | P0 | Not started | | | | | |
| OPS-03 | OpenAPI documentation | P1 | Not started | | | | Disabled or protected outside development | |
| OPS-04 | Container images, CI pipeline, migrations, backup and restore scripts | P1 | Not started | | | | Non-root containers | Docker not available locally |
| OPS-05 | Staging deployment with smoke tests | P1 | Blocked | | | | Restricted access | No staging host or approval yet |

## Dropped on 2026-12-22 (see TECHNICAL_DECISIONS.md TD-10)

MER-01 to MER-10 (merchant portal) · CAT-10 (shared departures) · BKG-11 (seat
reservations) · CUS-05 (reviews) · CUS-07 (support tickets) · ADM-12 (shared departures) ·
ADM-15 (support tickets) · ADM-20 (merchant payouts).
