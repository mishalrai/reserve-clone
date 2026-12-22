# Live Progress

## Resume here (updated 2026-12-22)

Everything below is committed. Restart the self-paced `/loop` if unattended work is wanted.

Last verified state (form controls were unified after this list was written: every control on the
customer site and in the admin now comes from `apps/web/src/components/ui/controls`, a lint rule
refuses native controls elsewhere, and `/admin/ui-kit` shows them all; the browser suite still
passes 175 / 0 failed / 24 skipped on a production build):
- **API** (`apps/api`): 75 unit + 728 integration tests pass; lint and type-check clean;
  `pnpm audit --prod --audit-level high` passes (one moderate advisory left, mitigated: SF-40).
  The suite also passes with a two-connection database pool.
- **Customer website and admin dashboard** (`apps/web`): lint, typecheck and build pass. The
  website reads live settings from the API (lead time, advance amount, support contact, refund rules).
- **End-to-end suite** (`e2e/`, customer + admin): 175 passed, 0 failed, 24 skipped on Chromium
  plus the 390/768/1280 viewport projects against a production build, run on the merged tree.
  No expected-failure markers remain. WebKit passed both main journeys in dev mode in the
  agent's run. Firefox does not launch on the development machine and has only run on GitHub.
- **CI on GitHub**: green at `1a68b9c` (lint, types, unit, integration, audit, builds, and the
  Playwright job). Also green at `fe97c60` (run 51028902223, checked during the documentation
  update on 2026-12-22): 75 unit, 726 integration, Playwright 175 passed / 0 failed / 28 skipped
  in development mode, including Firefox and WebKit for both journeys. Commits after `fe97c60`:
  check the latest run.
- **Infrastructure**: restore drill passes locally as a non-superuser role; no Docker image has
  ever been built or run (daemon unavailable); nothing is deployed.

Home page, 2026-12-22: the "Booked in four steps" section was briefly drawn as a road with a
driving car and kilometre stones; the owner did not like the road, so it is now four plain
numbered steps on one surface, each keeping its small drawing of the step
(`apps/web/src/components/home/journey.tsx`; the `.journey-*` styles are gone from
`globals.css` and the component is no longer a client component). Checked: web lint and
typecheck, the two home-page tests of `e2e/tests/a11y.spec.ts` (2 passed), and screenshots at
390, 800 and 1440 wide. The full browser suite was not rerun.

Not done:
- Docker images built and run; staging deployment; staging smoke tests; backup/restore on
  staging. All need Docker and a host from the owner.
- Payment verification against the real ConnectIPS UAT (only the local simulator so far);
  Google sign-in, real email/SMS delivery, S3 storage — all need the owner's credentials.
- Performance: only one local single-machine measurement exists (search p95 7.6 ms at 20
  users, 32.8 ms at 100; hold contention correct). No targets have been set or checked on staging.
- Documents: brought up to date with `fe97c60` on 2026-12-22 (backlog row by row, test and
  security reports, checklist, deployment and development guides, release checklist), and
  DATABASE_SCHEMA.md, API_SPECIFICATION.md and RELEASE_REPORT.md were added. Index in
  PROJECT_STATUS.md. Still not possible: DEPLOYMENT_GUIDE.md from "First deploy" onward has
  never been followed on a real host. SECURITY_FINDINGS.md was left as it was; four of its rows
  have out-of-date wording (SF-37, SF-38, SF-39, SF-50; see SECURITY_REPORT.md).
- Small known gaps: no delete endpoint for vehicle documents; approving a vehicle document
  does not affect listing; double-clicking "Approve" closes the confirm dialog without acting;
  search prices at most 500 candidate vehicles per query; local file storage is not refused
  in production; reading a private file is not audited.
- The audit-log trigger does not bind the table owner (SF-42); S3 driver never run against a
  real bucket.
- Open owner decisions: REFERENCE_GAPS.md G-1 to G-5; whether one finance person may both
  approve and settle a refund (currently yes); whether admins may suspend other staff
  (currently super admins only); whether suppliers should get their own login (currently no:
  out of scope per the brief).
- `sawari_dev` and `sawari_demo` hold test accounts and leftovers. Never seed staging from them.

Working agreements from the owner: several agents may run in parallel on this project; keep
going without waiting for prompts; staging only; the owner's reservenepal.com session was used
read-only and nothing may be submitted there.

---

> **Historical.** Everything from here down to "Next tasks, in order" is the snapshot written
> at the end of session 1 and is out of date: the web app, admin dashboard, end-to-end suites,
> CI, seed, S3 driver, audit trigger and invitations it lists as missing all exist now; the
> counts (51 unit, 669 integration, 30 findings) and the 10-second settings cache are old. It is
> kept as a record. The current state is "Resume here" above and PROJECT_STATUS.md.

Updated 2026-12-22 (end of session 1). Counts are from IMPLEMENTATION_BACKLOG.md; a
requirement is "Verified" only when its automated tests ran and passed.

## Phase

Phase 3/4 in progress: API. Web app, admin API, admin UI, E2E, CI and deployment not started.

## What exists and is tested (API only)

| Area | State | Evidence |
|---|---|---|
| Reference investigation | Done for observable parts | `docs/reference-analysis/` |
| Database schema, migrations, constraints | Implemented, tested | exclusion-constraint test in `bookings.int-spec` |
| Auth: register, verify, password, emailed/SMS code, Google (stubbed verifier in tests), sessions, staff TOTP | Implemented, tested | `auth.int-spec` (51 tests) |
| Job queue, notifications (in-app + email/SMS log driver) | Implemented, tested | `jobs.int-spec`, parts of `auth.int-spec` |
| Catalogue reads, search with availability and pricing | Implemented, tested | `bookings.int-spec` › search |
| Holds, expiry, checkout, promo codes, customer cancellation, hot deals | Implemented, tested | `bookings.int-spec` |
| Profile, phone verification, identity documents (private storage), account deletion | Implemented, tested | `users.int-spec` |
| Admin: suppliers, drivers, vehicles, photos, fares, availability blocks; booking approve/reject/cancel/driver/start/complete/no-show; cash; refunds; reconciliation; document review | Implemented, tested incl. a permission matrix over every route | `admin.int-spec` |
| Admin part 2: catalogue, promotions, users and roles, audit viewer, settings, reports with CSV, dashboard; public content pages, FAQs, newsletter | Implemented, tested incl. a 58-route permission matrix | `manage-*.int-spec`, `content.int-spec` |
| Payments: ConnectIPS client, simulator, verification, late/duplicate handling | Implemented, tested against the simulator only | `connectips.spec`, `payments.int-spec` |

Last full run: **51 unit, 669 integration, all passing**; lint and type-check clean.

## Not started

- API: S3 storage driver (local disk only so far), content pages, newsletter, every admin endpoint (vehicles, suppliers, drivers, bookings, cash payments,
  refunds, promotions, catalogue management, users, reports, audit viewer, settings), seed data.
- Web app (customer site and admin dashboard) — nothing exists.
- Playwright E2E, responsive and accessibility checks, load tests.
- Dockerfiles, CI pipeline, backup/restore scripts, staging deployment.

## Failed tests

None in the last run.

## Open security findings

- SF-11 (Low, accepted): the daily cap on wrong one-time-code guesses can be used to pause
  code sign-in for a known address for a day; the emailed reset link stays available.
- 29 other findings fixed and covered by regression tests (SECURITY_FINDINGS.md).
- Not yet reviewed: search/catalogue, storage, admin part 2 (catalogue, users, reports, content).
- Known gaps noted by the admin work, not yet addressed: the audit log is append-only by convention only (no database rule); settings are cached per process for 10 s; new staff are invited through the 30-minute password-reset link.

## Blocked (needs the owner)

ConnectIPS UAT credentials, Google OAuth client id, SMTP, SMS provider, object storage,
staging host. See RELEASE_CHECKLIST.md.

## Next tasks, in order

1. Done 2026-12-22: documents brought up to date and RELEASE_REPORT.md written. Things noticed
   in the code while doing it are listed at the end of this file.
2. Fix the small known gaps listed above.
3. Set performance targets and re-measure once a staging-like environment exists.
4. Everything else is blocked on the owner: Docker host, staging host and domain, ConnectIPS
   UAT credentials, Google client id, SMTP/SMS, storage bucket.

## Noticed in the code during the documentation update (2026-12-22); not fixed, not confirmed by tests

Read in the source while writing the documents. Each needs a look before it is called a
defect.

The documents describe the committed code at `fe97c60`. While they were being written, the
working tree also held uncommitted changes from other work (`bookings.service.ts`,
`common/errors.filter.ts` and two integration test files) that appear to address two of the
small known gaps above (the lapsed hold shown as reserved; `null` answered with 500). Those
changes are not described anywhere in the documents, because they were neither committed nor
run as part of this update. When they land, update the backlog rows BKG-03, ADM-11 and ADM-13,
API_SPECIFICATION.md (a new 400 `INVALID_VALUE`) and the known-gaps lists.

1. A declined refund notifies `refund.requestedById`. After a staff cancellation or rejection
   that is the member of staff, so the customer is not told the refund was declined
   (`admin/operations.service.ts` `decideRefund`; `bookings/bookings.service.ts` `close`).
2. The deadline for unconfirmed cash bookings is measured from `Booking.updatedAt`, so any
   update while it waits (assigning a driver, recording cash) restarts the clock
   (`releaseUnconfirmed`).
3. Search loads at most 500 candidate vehicles with no ordering before pricing and paging
   (`search/search.service.ts`); beyond 500 eligible vehicles in a city some would be left out
   silently.
4. The payment simulator's controller and service are always registered; the comment in
   `payments.controller.ts` says "Registered only when the simulator is switched on", and
   TD-08 says the module refuses to load in production. In fact the routes answer 404 unless
   `PAYMENT_SIMULATOR=true`, the configuration refuses that flag in production, and a key
   pair is still generated at every start.
5. `STORAGE_DRIVER=local` is not refused in production, although the old development guide
   listed local storage among drivers that could not be enabled there.
6. Reading a private file (`storage/files.controller.ts`) writes no audit entry; the old
   threat model said document access was audited.
7. Ordinary JSON responses carry no `Cache-Control`; only files and CSV exports send
   `no-store`.
8. The flight-number field is shown at every checkout, not only for airports (G-13 said
   airports only).
9. The admin dashboard summary has no customer figures (ADM-01 asked for them).
10. `DELETE /admin/vehicles/:id/fares/:routeId` answers 200 with a body; the other fare and
    price deletions answer 204.
11. Ids are Prisma `cuid()` (version 1); the old security architecture said cuid2.
12. Stale comments: `apps/web/.env.example` says the web server forwards `/api/*` (it is
    `/api/v1/*`); the headers of `e2e/tests/a11y.spec.ts` and
    `e2e/tests/admin/responsive/admin-pages.spec.ts` describe known accessibility bugs whose
    lists are now empty.
13. `package.json` allows Node 22 or newer; `.nvmrc`, CI and the Dockerfiles use 24.
14. Only one of the five production configuration refusals has a test (`LOG_REQUEST_BODIES`).
15. CI never runs the Playwright suite with `E2E_WEB_MODE=prod`, so the four production-build
    security checks run only when someone runs them locally.
16. SF-50 in SECURITY_FINDINGS.md cites the admin end-to-end suite, but no browser test
    touches vehicle documents.
