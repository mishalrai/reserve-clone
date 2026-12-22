# Architecture

Describes the code at commit `fe97c60` (2026-12-22). Related: DATABASE_SCHEMA.md,
API_SPECIFICATION.md, SECURITY_ARCHITECTURE.md, TECHNICAL_DECISIONS.md.

What has run and where: everything here runs locally and in GitHub CI. No container image has
been built and nothing is deployed (DEPLOYMENT_STATUS.md).

## Shape

A modular monolith: one API process, one web process, one PostgreSQL database.

```
Browser ──▶ Next.js web (apps/web) ──/api/v1/* rewrite──▶ NestJS API (apps/api) ──▶ PostgreSQL 16
              customer site · /admin dashboard              │
                                                             ├─▶ File storage (local disk | S3-compatible)
                                                             ├─▶ Email (SMTP) · SMS (HTTP provider)
                                                             ├─▶ ConnectIPS (signed form + validation API)
                                                             └─▶ Google (ID-token keys)
```

- The browser only talks to the web origin. The web app forwards **`/api/v1/*` and nothing
  else** to the API (`apps/web/next.config.ts`), so the refresh cookie is first-party and CORS
  is not used. The API's own documentation path (`/api/docs`) is not forwarded.
- In the staging design a reverse proxy (Caddy) sits in front and sends `/api/*` straight to
  the API and everything else to the web app. That configuration has been validated but never
  run.
- The API keeps no state in memory that matters across instances, with two stated exceptions:
  the settings cache (at most 2 seconds old, see below) and the rate limiter's counters (per
  process). The payment simulator also keeps its transactions in memory, which is one reason it
  is a test tool only.
- A worker loop inside the API process runs background jobs. `WORKER_ENABLED=false` turns it
  off for an instance.
- One web app with two areas: the customer site (`/`) and the internal admin dashboard
  (`/admin`). There is no merchant, supplier or driver portal.

## Repository layout

```
apps/api      NestJS, Prisma schema and migrations, unit tests (src/**/*.spec.ts) and integration tests (test/)
apps/web      Next.js App Router, Tailwind
e2e           Playwright suites: customer (tests/) and admin (tests/admin/)
load          Two plain Node load scripts
infra         Dockerfiles, compose files, Caddyfile, backup/restore scripts
docs          Documentation and project state
.github       CI workflow and a manual deploy skeleton
```

## API modules

| Module (`apps/api/src`) | Controllers | Responsibility |
|---|---|---|
| `auth` | `AuthController` | Registration, password / one-time-code / Google sign-in, sessions, second factor, password reset, staff invitations, step-up confirmation |
| `users` | `UsersController`, `FilesController` | Profile, phone verification, identity documents, account deletion; serving stored files |
| `rbac` | none | The permission list and the role-to-permission table (`permissions.ts`) |
| `common` | none | The global guard, access decorators, error filter, logging, pagination, time helpers, crypto helpers |
| `search` | `CatalogController`, `SearchController` | Public catalogue reads; availability-aware search; trip planning and pricing (`quote.service.ts`). The catalogue code lives in `catalog/` but is registered by this module |
| `pricing` | none | Pure pricing functions |
| `bookings` | `BookingsController` | Holds, confirmation, state machine, cancellation and refund calculation, expiry; `promotions/promotions.service.ts` is registered here |
| `payments` | `PaymentsController`, `SimulatorController` | ConnectIPS client, settlement, re-verification job, protocol simulator |
| `notifications` | `NotificationsController` | In-app notices; email and SMS queue and delivery |
| `admin` (`AdminModule`) | `FleetController`, `OperationsController` | Suppliers, drivers, vehicles, photos, documents, fares, blocks; booking operations, cash, reconciliation, refunds, customer document review |
| `admin` (`ManageModule`) | catalogue, promotions, users, audit, settings, reports, dashboard controllers | The rest of the admin API |
| `content` | `ContentController`, `ContentAdminController` | Pages, FAQs, newsletter |
| `settings` | `SettingsController` | Business settings with a short cache; the public settings route |
| `audit` | none | Audit log writer |
| `jobs` | none | Database-backed queue and recurring tasks |
| `storage` | (served by `FilesController`) | Upload validation; local-disk and S3 drivers |
| `health` | `HealthController` | Liveness and readiness |
| `config` | none | Environment validation (`env.ts`) |

Controllers validate and authorise; services hold the logic and own the transactions; one
global exception filter shapes every error response. Most modules are global and services call
each other directly.

## Web app

- Server components fetch public data (settings, content) from the API; everything that needs
  the customer's session runs in the browser through `apps/web/src/lib/api.ts`.
- The access token is kept in memory only. The refresh token is an `httpOnly` cookie scoped to
  `/api/v1/auth`. On load the app refreshes once to restore the session.
- Session safety in the browser: a sign-out that could not be delivered blocks any refresh
  until it has reached the server; the session is bound to the account in the token, so a tab
  that missed a change of account reloads instead of replaying its request; sign-in and
  sign-out are broadcast to other tabs.
- The website reads the public settings (lead time, advance percentage, support contact,
  refund rules, hold minutes) from `GET /api/v1/settings/public`, cached for 30 seconds on the
  server, with built-in fallbacks when the API cannot be reached.
- The admin area has no server-side gate: every admin screen loads `/auth/me`, shows only the
  sections the role's permissions allow, and relies on the API to refuse everything else.
- Security headers for pages are set in `next.config.ts`; the API sets its own on what it
  serves.

## Operating model

- **Supplier**: an admin-managed record. Every vehicle belongs to one. Suppliers do not log in.
- **Driver**: an admin-managed record that staff assign to a booking. Drivers do not log in.
- **Staff roles**: SUPER_ADMIN, ADMIN, OPERATIONS_MANAGER, FINANCE_MANAGER, SUPPORT_AGENT.
- **Customers**: CUSTOMER.

## Key design decisions

Reasoning is in TECHNICAL_DECISIONS.md.

1. **Double-booking is prevented by the database**: a GiST exclusion constraint over
   `(vehicleId, [startsAt, endsAt))` for active allocations.
2. **Holds are allocations with an expiry.** A hold request takes a per-customer and then a
   per-vehicle advisory lock, releases expired holds on that vehicle, prices the trip **on the
   same transaction connection**, and inserts the allocation. The constraint decides the winner.
3. **Jobs live in PostgreSQL** (`FOR UPDATE SKIP LOCKED`), enqueued in the same transaction as
   the business change. No Redis.
4. **Money is integer paisa** end to end.
5. **Times are stored in UTC**; Asia/Kathmandu (UTC+05:45) is applied at the edges. Raw SQL
   uses `timezone('UTC', now())`.
6. **Every external integration has a real implementation and a development driver.** The
   configuration refuses the payment simulator and the log drivers when `NODE_ENV=production`.
7. **Only a confirmed success settles a payment.** Failed, cancelled and expired attempts are
   asked about again for two hours; a late success is credited if still owed and otherwise
   recorded as surplus with a full refund request.
8. **Settings are cached for 2 seconds per process.** The instance that changes a setting
   drops its copy at once; another instance may lag by up to 2 seconds. There is no
   cross-process invalidation.
9. **Sensitive actions need fresh proof or a second person**: step-up confirmation for
   password, phone and account deletion; two-person rules for refunds, cash and document review.

## Booking state machine

From `apps/api/src/bookings/state.ts`. Anything not listed is refused.

```
HELD ──confirm (cash)──▶ PENDING_CONFIRMATION ──staff approve──▶ CONFIRMED
  │                                   ├──staff reject, or nobody confirms in time──▶ REJECTED
  │                                   └──cancel──▶ CANCELLED
  ├──confirm (online)──▶ PENDING_PAYMENT ──payment verified──▶ CONFIRMED
  │                            ├──not paid in time──▶ EXPIRED
  │                            └──cancel──▶ CANCELLED
  ├──confirm (online, fully discounted; or cash when cashConfirmationRequired is off)──▶ CONFIRMED
  ├──cancel──▶ CANCELLED
  └──hold runs out──▶ EXPIRED

CONFIRMED ──start──▶ IN_PROGRESS ──complete──▶ COMPLETED
CONFIRMED ──customer no-show (after pickup time)──▶ NO_SHOW
CONFIRMED ──cancel──▶ CANCELLED
```

A trip that is in progress cannot be cancelled. COMPLETED, CANCELLED, EXPIRED, REJECTED and
NO_SHOW are final. Every transition writes a `BookingEvent`; staff actions also write an audit
entry. Refund progress is on the refund record (REQUESTED → APPROVED → SETTLED, or REJECTED),
not in the booking status.

## Request flow: book a trip and pay online

1. `GET /api/v1/search/vehicles` → vehicles free for the period, each with a server-computed
   price.
2. `POST /api/v1/bookings/holds` (signed in, `Idempotency-Key`) → booking `HELD`, allocation
   inserted with an expiry (`holdMinutes`, default 6), price snapshot stored.
3. Optional `POST /api/v1/bookings/:id/promo`.
4. `POST /api/v1/bookings/:id/confirm` with contact details and payment method → the promo is
   re-checked and redeemed; the booking moves to `PENDING_CONFIRMATION` (cash) or
   `PENDING_PAYMENT` (online, 15 minutes to pay).
5. Online: `POST /api/v1/payments` (`Idempotency-Key`) → a signed form the browser posts to the
   gateway → the gateway sends the browser to `/payment/connectips/success` or `/failure` with
   the transaction id → the page calls `POST /api/v1/payments/verify` → the API asks the
   gateway's validation service and, on a confirmed success with the matching amount, credits
   the booking → `CONFIRMED`.
6. Jobs: notification delivery (every second), hold and payment-window expiry (20 s), payment
   re-verification (60 s), release of cash bookings nobody confirmed (5 min), purge of old
   one-time codes (hourly).

## Logging

JSON lines on standard output through `nestjs-pino` (`apps/api/src/common/logging.ts`), readable
text in development only. One line per request with a request id, which is also returned as
`X-Request-Id` and, for unexpected errors, in the response body. Request bodies are not
logged unless `LOG_REQUEST_BODIES=true` (refused in production), and then redacted.
Authorization and cookie headers are logged only as "[redacted]". Query values are kept only
for an allow-list of harmless parameters. Health probes are not logged.

## Scaling notes

None of this has been measured beyond one laptop (TEST_REPORT.md).

- Contention is per vehicle and per customer, so it is naturally partitioned.
- Only transaction-scoped advisory locks are used, so a transaction-mode connection pooler
  would not break them. Transaction limits are 15 s to obtain a connection and 30 s to finish;
  a request that cannot get one is answered 503 `BUSY` with `Retry-After`.
- Search prices every candidate vehicle (up to 500) before sorting and paging.
- The rate limiter and the settings cache are per process.
- Uploads are read into memory (5 MB limit).
