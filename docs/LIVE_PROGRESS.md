# Live Progress

## Resume here (updated 2026-12-22)

Everything below is committed. The self-paced `/loop` may or may not be running; restart it
if unattended work is wanted.

Last verified state:
- **API** (`apps/api`): complete. 75 unit + 706 integration tests pass; lint and type-check
  clean; `pnpm audit --prod --audit-level high` passes (one moderate advisory left, mitigated: SF-40).
- **Customer website** (`apps/web`): complete for the observed reference flows. Lint, typecheck,
  build pass.
- **Admin dashboard** (`apps/web/src/app/admin`): built by a parallel agent, which reported
  exercising every section in headless Chromium against the real API (sign-in with second
  factor, role-based navigation, booking lifecycle, two-person refund, fleet, reports with
  CSV, verification, settings, invitations) and no horizontal overflow on 27 pages at
  390/768/1280 px. Verified here: lint, typecheck, build. **It has no committed automated
  tests yet.**
- **Customer end-to-end suite** (`e2e/`): 86 tests pass on Chromium plus the three viewport
  projects against a production build of the website (run here after the last website fixes).
  WebKit passed the main journey in dev mode in the agent's run. **Firefox does not launch on
  this machine**, so it has never run. No expected-failure markers remain.
- **Infrastructure**: restore drill passes locally as a non-superuser role; no Docker image has
  ever been built or run (daemon unavailable).
- **CI workflows**: committed. Linted with actionlint and every command run locally in order,
  but **never executed on GitHub** — check the first run.

Not done:
- Playwright tests for the admin dashboard (the agent's `data-testid` list is in the admin
  components; journeys needed: sign-in with second factor, add vehicle, pricing, availability
  block, booking approve → driver → cash → complete, payment review, report CSV).
- The customer website still hard-codes advance %, lead time and support contact instead of
  reading `GET /settings/public`; it does not use `GET /locations/:id` or the new booking fields.
- API gaps found by the admin UI: no admin endpoint to list or review *vehicle* documents
  although the dashboard counts them; optional fields (supplier phone/email, driver supplier
  and licence expiry) cannot be cleared once set; `GET /admin/drivers` needs `drivers.manage`,
  which a bookings-only role would lack; duplicate route returns a generic message.
- S3 driver never run against a real bucket. Audit-log trigger does not bind the table owner.
- Docker images, staging deployment, staging smoke tests: need Docker and a host from the owner.
- IMPLEMENTATION_BACKLOG.md has not been updated row by row; TEST_REPORT.md, SECURITY_REPORT.md
  and the release report are not written.
- The dev database (`sawari_dev`) holds test leftovers, including staff accounts
  `admin.*@example.test` created by the admin UI agent. Do not seed staging from it.

Working agreements from the owner: several agents may run in parallel on this project; keep
going without waiting for prompts; staging only; the owner's reservenepal.com session was used
read-only and nothing may be submitted there.

---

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

1. Check the first CI run on GitHub and fix what it shows.
2. Playwright suite for the admin dashboard; add it to the regression run.
3. Wire the customer website to the public settings, location lookup and new booking fields.
4. Close the API gaps listed above (vehicle document review, clearing optional fields, driver picker permission).
5. Bring IMPLEMENTATION_BACKLOG.md, TEST_REPORT.md, SECURITY_REPORT.md, SECURITY_CHECKLIST.md and the deployment docs up to date; write the release report.
6. Build and run the Docker images where Docker is available; staging deployment once the owner provides a host and credentials.
