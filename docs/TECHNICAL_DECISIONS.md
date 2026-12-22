# Technical Decisions

Newest last. Each entry: decision, why, what it costs.

## TD-01 Stack: Next.js + NestJS + Prisma + PostgreSQL (2026-12-22)
The directive's recommended stack; no existing repository constrained the choice.
The reference is a client-rendered SPA with an empty HTML shell; we render on the server so
public pages are indexable and fast on slow connections.

## TD-02 Modular monolith in a pnpm workspace (2026-12-22)
One API, one web app. No measurable reason for separate services at this size; module
boundaries are kept so a split stays possible.

## TD-03 PostgreSQL-backed job queue instead of Redis/BullMQ (2026-12-22)
Redis is not available in the development environment and would be one more production
dependency. A jobs table read with `FOR UPDATE SKIP LOCKED` lets a job be enqueued in the
same transaction as the booking change, which removes a class of "booked but never notified"
failures. Cost: lower throughput ceiling than Redis; acceptable for booking volumes, and the
queue is behind an interface.

## TD-04 Database-enforced booking exclusivity (2026-12-22)
`EXCLUDE USING gist (vehicle_id WITH =, period WITH &&) WHERE (active)` on allocations
(requires `btree_gist`). Application checks alone cannot prevent two concurrent requests from
both seeing a free vehicle. Cost: raw SQL migration outside Prisma's schema language.

## TD-05 Access token in memory, refresh token in an httpOnly cookie (2026-12-22)
Access tokens last 15 minutes and are never written to storage, limiting what script
injection can steal. Refresh tokens rotate on every use and are stored hashed; reuse of an
old token revokes the whole session family. The web app proxies `/api`, so the cookie is
first-party with `SameSite=Strict`.

## TD-06 Money as integer paisa (2026-12-22)
ConnectIPS amounts are in paisa; integers avoid rounding drift in discounts and refunds.

## TD-07 Own location and route data instead of a live maps dependency (2026-12-22)
The reference uses Google Maps. Search and pricing here run on our own tables of locations
and routes (distance, duration, fares), so the product works without a maps key and prices
are deterministic. A maps provider interface exists for geocoding free-text pickup points
when a key is configured.

## TD-08 Development gateway simulator (2026-12-22)
ConnectIPS sandbox credentials are not available. The real client (request signing, return
handling, validation call) is implemented to the published integration format and unit-tested
against locally generated keys. For end-to-end tests a simulator speaking the same protocol
runs as a separate module that refuses to load in production. This is a test double for the
bank, not a shortcut in our payment logic; verification against the real UAT environment
remains a release blocker.

## TD-09 Branding (2026-12-22)
Working name "Sawari". Layout patterns and flows follow the reference; name, logo, copy,
imagery and seed data are original. Typeface Plus Jakarta Sans (SIL Open Font License).

## TD-10 Scope narrowed to the customer site and an internal admin dashboard (2026-12-22)
The owner's refined brief replaced the first one on the same day, before any application
code existed. Changes:

- **Removed:** the merchant portal, merchant / merchant-staff / driver logins, commission
  and payouts. The refined brief lists a separate merchant portal and driver app as out of
  scope.
- **Suppliers and drivers become admin-managed records.** The reference shows a supplier
  logo on every vehicle card and states that driver details are shared before a trip, so
  both still exist as data; staff maintain them.
- **Removed:** shared vehicle booking, seat selection, reviews and ratings, support tickets.
  The investigation found none of these on the reference, and the refined brief says not to
  assume listed features exist.
- **Deferred:** per-person tour packages, pending an owner decision (REFERENCE_GAPS.md G-1).
- **Roles** reduce to SUPER_ADMIN, ADMIN, OPERATIONS_MANAGER, FINANCE_MANAGER,
  SUPPORT_AGENT, CUSTOMER.
- **Deployment target is staging only**; production needs explicit approval.

Cost: the first draft of the database schema and the first set of documents had to be
reworked. Nothing else was built on them.

## TD-11 Documentation layout follows the refined brief (2026-12-22)
Reference findings live in `docs/reference-analysis/` (eight files) instead of a single
document. Requirements are tracked in IMPLEMENTATION_BACKLOG.md with per-requirement status,
files, tests and results. `SYSTEM_ARCHITECTURE.md` became `ARCHITECTURE.md`.
