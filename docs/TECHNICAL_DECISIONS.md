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

Correction, 2026-12-22: as built, the simulator is not a separate module and is not kept from
loading. Its service and controller are part of the payments module and are always
registered. What protects production is that the configuration refuses to start with
`PAYMENT_SIMULATOR=true` when `NODE_ENV=production`, and the simulator's routes answer 404
unless that flag is on. The simulator is allowed on staging.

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

---

Entries TD-12 to TD-25 were written on 2026-12-22 from the code and SECURITY_FINDINGS.md, after
the decisions had been made during development. Each names where the decision can be seen.

## TD-12 Step-up confirmation for credential changes and account deletion (2026-12-22)
Changing or setting a password, attaching a sign-in phone number and deleting the account need
fresh proof in the same request: the account password, or for an account without one a code
just emailed to it (`AuthService.assertStepUp`, purpose `STEP_UP`). A live session alone is
not enough, because a stolen access token would otherwise be enough to take over or destroy
the account (SF-21, SF-24). Cost: one more step for the customer, and a second emailed code
for Google and code-only accounts. Not applied to staff actions in the admin dashboard, which
rely on the second factor at sign-in.

## TD-13 Two-person rules on money and document decisions (2026-12-22)
A refund cannot be decided or settled by whoever requested it or by the booking's customer;
cash cannot be recorded on one's own booking; recorded cash is reconciled by someone else and
never by the payer; nobody reviews their own identity document; whoever uploaded a vehicle
document cannot approve it. The rules are enforced inside the statement that writes and answer
403 `SEPARATION_OF_DUTIES` (SF-27, SF-28, SF-30, SF-50). Deliberate limit: the same finance
person may approve a refund and then settle it. A third person was judged too much for a
small team, given that the request always comes from someone else. This is an open owner
decision. Cost: a one-person operation cannot complete these flows alone.

## TD-14 Surplus payments are recorded and refunded in full, never credited (2026-12-22)
A successful payment is credited only up to the amount still due on a booking that is waiting
for payment. Anything else, such as a second attempt that also succeeded or money arriving
after the booking was confirmed, cancelled or expired, becomes a refund request flagged
`surplus` for the whole amount. It never enters the booking's paid figure, so it cannot
inflate a later cancellation refund, and staff cannot decline it (SF-17;
`BookingsService.applyPayment`, `Refund.surplus`). Cost: the money is returned by a manual
transfer that staff must record; there is no automatic reversal through the gateway.

## TD-15 Only a confirmed success settles a payment (2026-12-22)
A payment becomes final only when the gateway's validation service reports success with the
expected amount. "Failed", "cancelled" and "expired" are provisional: the customer may still
complete the payment at the bank, so those attempts are asked about again for two hours and a
later success is applied under TD-14. An unreachable gateway leaves the attempt open rather
than failing it. A booking with an attempt still open at the gateway is not expired by the
timer (`PaymentsService.settle`, `reverifyOpen`). Cost: up to five attempts per booking are
polled for two hours each, and an attempt's displayed status can change after the customer has
left. All of this is verified against the simulator only.

## TD-16 Settings cached for 2 seconds per process, no cross-process invalidation (2026-12-22)
Business settings are read on most requests, so each API process caches them, for 2 seconds
(`SETTINGS_TTL_MS`). The first version cached for 10 seconds. The instance that makes a change
drops its copy at once; a generation counter stops a read that began before the change from
being cached after it; the admin settings page always reads fresh. Another instance can lag by
up to 2 seconds. A shared invalidation channel was not built because it would add a moving
part for a bound this short. The website has its own 30-second cache of the public settings;
the API enforces the current values whatever the website shows.

## TD-17 Dependency overrides for Prisma's CLI tooling (2026-12-22)
`pnpm-workspace.yaml` forces `@prisma/config>effect` to 3.22.6 and
`@prisma/config>deepmerge-ts` to 8.0.3, closing two high advisories (GHSA-7589-6fvf-x4pw,
GHSA-ggr8-5vv4-36mx) that every Prisma 6.x release pins. Both packages are used only by the
Prisma command line, not by the running API (SF-41). **Remove the overrides when Prisma ships
patched pins**: delete the two lines, reinstall, and check that
`pnpm audit --prod --audit-level high` still passes and that generate, migrate and the tests
run. Cost: we run Prisma's CLI with versions its authors did not test; `deepmerge-ts` is a
major version ahead.

## TD-18 Mitigate the `file-type` advisory instead of upgrading (2026-12-22)
`file-type` 16 can hang for ever on a crafted file (GHSA-5v7r-6r5c-r473). The fix is only in
an ESM-only major version, which the API, built as CommonJS, cannot load. Instead only buffers
that begin with a JPEG, PNG, WebP or PDF signature are passed to the detector, so its other
parsers are never reached (`looksAccepted` in `storage.service.ts`; SF-40). `pnpm audit` keeps
reporting the advisory as moderate, which the CI threshold (high) allows. Cost: a standing
exception that someone must remember; if the allow-list of types grows, the pre-filter must
grow with it. Revisit when the API moves to ESM.

## TD-19 CI actions pinned to commit SHAs; CI holds no secrets (2026-12-22)
Every third-party action in `.github/workflows/` is referenced by a full commit SHA with the
release in a comment. The CI token is read-only and no job uses a secret. A tag can be moved
to different code; a SHA cannot. Cost: updates are manual.

## TD-20 The website forwards only `/api/v1`; API documentation is development-only (2026-12-22)
The web app's rewrite forwards `/api/v1/*` to the API and nothing else, and the API serves
Swagger only when `NODE_ENV=development`. Earlier the website forwarded all of `/api/*`, which
made the documentation reachable through the site, and the documentation was served on
staging (SF-34, SF-47). The reverse proxy also answers 404 for `/api/docs*`, though that rule
has never run. Cost: no interactive documentation on staging; API_SPECIFICATION.md is the
reference there.

## TD-21 Pricing inside a hold runs on the transaction's own connection (2026-12-22)
The hold transaction takes the vehicle lock and then prices the trip. Pricing used the shared
client, so it needed a second pooled connection. With a small pool, requests queueing for the
same vehicle held every connection, the request with the lock could not get one, and the
losers of the race received 500 instead of 409. Found by the first CI run (SF-49). Pricing now
takes the transaction client; transaction limits are 15 seconds to start and 30 seconds to
finish; a request the database could not serve in time is answered 503 `BUSY` with
`Retry-After`. Rule for new code: nothing called while a lock is held may use a second
connection. Cost: long limits mean a slow request waits rather than fails fast.

## TD-22 Dedicated staff invitations instead of the password-reset link (2026-12-22)
New staff were first invited with the 30-minute reset link. They now get a single-use
invitation valid for 72 hours (purpose `STAFF_INVITE`), token hashed at rest and carried in the
URL fragment. It works only while the account's address is unverified, and is cancelled by
sign-in, a password reset or change, suspension, a role change or a second-factor reset
(SF-43, SF-45). Cost: a longer-lived credential in a mailbox, bounded by those cancellations.

## TD-23 A successful sign-in ends the browser's previous session on the server (2026-12-22)
If a sign-in request carries another session's refresh cookie, that session is revoked. The
website also tries to deliver a sign-out, but that can fail when the browser is offline or the
tab is closed, and a different person may sign in on the same browser (SF-37 to SF-39). Cost:
signing in on a browser always ends whatever session that browser held, even when the same
person signs in again.

## TD-24 Audit log made append-only by a database trigger (2026-12-22)
A trigger refuses UPDATE and DELETE on `AuditLog` for every role, so a bug or a hijacked
request cannot rewrite history through the application's connection. TRUNCATE is left alone
because the test harness uses it, and the table's owner can drop the trigger; closing that
needs a separate owner role, which is deferred to the staging set-up (SF-42).

## TD-25 Only super admins manage staff accounts (2026-12-22)
Creating staff, changing roles, resetting a second factor, and suspending or reactivating a
staff account all need `users.roles`, which only SUPER_ADMIN holds. An admin (`users.manage`)
can suspend and reactivate customers only. Otherwise an admin could lock out a super admin.
The last active super admin cannot be demoted or suspended. Open owner decision: whether
admins should be able to suspend other non-super-admin staff.
