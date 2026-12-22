# Architecture

## Shape

A modular monolith: one API process, one web process, one PostgreSQL database.

```
Browser ──▶ Next.js web (apps/web) ──/api/* rewrite──▶ NestJS API (apps/api) ──▶ PostgreSQL
              customer site · admin dashboard            │
                                                          ├─▶ Object storage (local disk | S3-compatible)
                                                          ├─▶ Email (SMTP) · SMS (HTTP provider)
                                                          ├─▶ ConnectIPS (redirect + validation API)
                                                          └─▶ Google (ID-token keys)
```

- The browser only talks to the web origin. `/api/*` is proxied to the API, so the refresh
  cookie is first-party and CORS is not needed in the default deployment.
- The API is stateless apart from the database and can run as several instances.
- A worker loop inside the API process handles background jobs. It can be switched off per
  instance (`WORKER_ENABLED=false`) so web-facing and worker instances can be separated later
  without a code change.
- There is one web app with two areas: the customer site (`/`) and the internal admin
  dashboard (`/admin`). There is no merchant, supplier or driver portal.

## Repository layout

```
apps/api      NestJS, Prisma schema and migrations, unit + integration tests
apps/web      Next.js (App Router), Tailwind, UI components
e2e           Playwright end-to-end and responsive tests
load          Load-test scripts
infra         Dockerfiles, compose, backup/restore scripts, reverse-proxy config
docs          Documentation and project state
```

## Domain boundaries (API modules)

| Domain | Module | Responsibility |
|---|---|---|
| Authentication | auth | registration, password / one-time-code / Google login, sessions, MFA, password reset |
| Authentication | users | profile, identity documents, session list |
| Authentication | rbac | roles, permissions, guards |
| Vehicle | catalog | locations, routes, vehicle types, suppliers, vehicles, tour packages, hourly plans, hot deals |
| Vehicle | search | availability-aware search for every service type |
| Pricing | pricing | quotes; one pure function per service type; cancellation refund calculation |
| Booking | bookings | holds, confirmation, state machine, cancellation, availability blocks |
| Payment | payments | provider interface, ConnectIPS, cash, ledger, refunds, reconciliation |
| Payment | promotions | promo codes |
| Notification | notifications | in-app, email, SMS; templates; delivery log |
| Admin operations | admin | dashboard, customers, drivers, reports, settings |
| Admin operations | content | pages, FAQs, newsletter |
| Admin operations | audit | append-only audit log |
| Platform | jobs | database-backed queue and worker |
| Platform | storage | object storage drivers, upload validation |
| Platform | health | liveness, readiness |

Modules depend on each other only through exported services. Controllers never reach into
another module's tables. Controllers validate and authorise; services hold the logic and
own the transactions; a global exception filter shapes every error response.

## Operating model

- **Supplier**: an admin-managed record (name, logo, contact, active flag). Every vehicle
  belongs to one. Suppliers do not log in.
- **Driver**: an admin-managed record that staff assign to a booking. Drivers do not log in.
- **Staff roles**: SUPER_ADMIN, ADMIN, OPERATIONS_MANAGER, FINANCE_MANAGER, SUPPORT_AGENT.
- **Customers**: CUSTOMER.

## Key design decisions

Reasoning is in TECHNICAL_DECISIONS.md. Summary:

1. **Double-booking is prevented by the database**: a GiST exclusion constraint on
   `(vehicle, period)` for active allocations.
2. **Holds are allocations with an expiry.** Before inserting an allocation, the transaction
   releases expired holds on that vehicle under a per-vehicle advisory lock.
3. **Jobs live in PostgreSQL** (`FOR UPDATE SKIP LOCKED`), enqueued in the same transaction
   as the business change. No Redis.
4. **Money is integer paisa** end to end.
5. **Times are stored in UTC**; the business timezone Asia/Kathmandu (UTC+05:45) is applied
   at the edges.
6. **Every external integration is an interface** with a real implementation and a
   development driver. Development drivers cannot be enabled when `NODE_ENV=production`.

## Booking state machine

```
HELD ──confirm (cash)──▶ PENDING_CONFIRMATION ──staff approve──▶ CONFIRMED
  │                                   └──staff reject──▶ REJECTED
  ├──confirm (online)──▶ PENDING_PAYMENT ──payment verified──▶ CONFIRMED
  │                            └──not paid in time──▶ EXPIRED
  └──hold runs out──▶ EXPIRED

CONFIRMED ──start──▶ IN_PROGRESS ──complete──▶ COMPLETED
CONFIRMED ──customer no-show──▶ NO_SHOW
HELD / PENDING_* / CONFIRMED ──cancel──▶ CANCELLED
```

Refund progress is tracked on the refund record (REQUESTED → APPROVED → SETTLED, or
REJECTED), not as booking states. Every transition writes a booking event with the actor.

## Request flow: book a trip

1. `GET /search/…` → vehicles, each with a quote, filtered by availability.
2. `POST /bookings/holds` (authenticated, idempotency key) → booking `HELD`, allocation
   inserted, expiry set, quote snapshot stored.
3. `POST /bookings/:id/confirm` with contact, points, payment method, promo → the server
   recomputes the price and moves to `PENDING_PAYMENT` (online) or `PENDING_CONFIRMATION`
   (cash).
4. Online: `POST /payments` → signed gateway form → customer pays → return URL →
   `POST /payments/:id/verify` validates with the gateway → `CONFIRMED`.
5. Jobs: notifications; hold-expiry sweep; re-verification of payments left `INITIATED`.

## Scaling notes

- Search endpoints are index-backed and cacheable per query for a few seconds.
- Hot rows are per vehicle, so contention is naturally partitioned.
- Pool size is set per instance; PgBouncer in transaction mode can be added without changes
  (only transaction-scoped advisory locks are used).
