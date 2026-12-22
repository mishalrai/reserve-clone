# Release Checklist — staging

Revised 2026-12-22 for commit `fe97c60`.

Each gate needs evidence: a recorded test run, a report section, or a named approval. A gate
is ticked only where that evidence exists; next to each gate is the evidence, or exactly what
is missing. Production release is a separate decision that needs the owner's explicit approval
and is not covered by these gates.

**Outcome today: the staging release criteria are not met.** 11 of 21 gates are met, all of
them by local and CI evidence. Staging deployment, staging smoke tests, payment sandbox
verification, performance targets and backup/restore on staging are not met, and each is
blocked on something only the owner can provide. Nothing has been deployed.

Evidence referred to below:

- **CI** = GitHub Actions run 51028902223 at `fe97c60`: lint, type-check, 75 unit tests,
  726 integration tests, dependency audit, both builds, and the Playwright suite in
  development mode (175 passed, 0 failed, 28 skipped) on Chromium, three viewports, and
  Firefox and WebKit for the two journey tests.
- **Local production-build run** = the Playwright suite against a production build of the web
  app on Chromium and three viewports: 175 passed, 0 failed, 24 skipped (LIVE_PROGRESS.md).

## Final staging release criteria

| Met | Gate | Evidence, or what is missing |
|---|---|---|
| [x] | Reference investigation completed | `docs/reference-analysis/` (observable parts only; what could not be seen is in REFERENCE_GAPS.md) |
| [ ] | All verified requirements implemented | IMPLEMENTATION_BACKLOG.md: 83 rows Verified, 13 Implemented, 7 Blocked, 0 Not started. Missing: the Implemented rows have no passing test to name (among them the notifications screen and routes, multi-city prompt, booking reference, catalogue admin screens, OpenAPI document, backup scripts, load scripts), and there are seven Blocked rows (Google sign-in, card and ConnectIPS, email/SMS delivery, container images, staging, S3) |
| [ ] | Customer-facing website fully functional | Works locally and in CI for every journey tested (CI; local production-build run). Missing: it has never run on staging; online payment is simulator only; Google sign-in and real email/SMS never exercised; some screens have no test (TEST_REPORT.md, Gaps) |
| [ ] | Booking backend fully functional | 726 integration tests pass (CI). Missing: the same external integrations; never run outside a developer machine and CI |
| [x] | Booking availability verified (integration and concurrency) | `apps/api/test/bookings.int-spec.ts` (holds, eight simultaneous customers, the database constraint itself), `e2e/tests/negative.spec.ts` (CI). Also one manual contention measurement locally |
| [x] | Pricing calculations verified (unit suite) | `apps/api/src/pricing/pricing.spec.ts`, `bookings/booking-rules.spec.ts` (CI). Open owner decisions G-2, G-3, G-4 change the configured numbers, not the mechanism |
| [x] | Customer authentication tested | `apps/api/test/auth.int-spec.ts`, `users.int-spec.ts`; `e2e/tests/auth.spec.ts`, `session-safety.spec.ts` (CI). Not covered: Google sign-in against Google; delivery of codes by a real provider |
| [ ] | Admin dashboard functional | Works locally and in CI for the journeys tested (`e2e/tests/admin/`). Missing: never run on staging; ten screens are only opened, not operated, by a test (the six catalogue screens, suppliers, FAQs, newsletter, vehicle documents); a known double-click defect on "Approve" |
| [ ] | Payment sandbox integration verified | **Blocked on the owner.** Missing: ConnectIPS UAT credentials. Every payment test runs against the project's own simulator; the bank's sandbox has never been called |
| [x] | No unresolved critical or high security vulnerabilities | SECURITY_FINDINGS.md: 0 open critical or high among 50 findings; one high advisory mitigated in code (SF-40). `pnpm audit --prod --audit-level high` passes (CI). This is the result of an internal automated review, not of a penetration test (SECURITY_REPORT.md) |
| [x] | Authorisation tests passed | `apps/api/test/admin.int-spec.ts`, `manage-authz.int-spec.ts`, `admin-gaps.int-spec.ts` (every admin route × every role); `e2e/tests/admin/roles.spec.ts` (CI) |
| [x] | Unit tests passed | 75 passed (CI; also run locally for this revision) |
| [x] | Integration tests passed | 726 passed, PostgreSQL 16 (CI) |
| [x] | End-to-end regression tests passed | 175 passed, 0 failed, 28 skipped (CI, development mode); 175 passed, 0 failed, 24 skipped (local production-build run). Not on staging |
| [x] | Responsive behaviour verified (390 / 768 / 1280 px) | `e2e/tests/responsive/pages.spec.ts`, `e2e/tests/admin/responsive/admin-pages.spec.ts` (CI). Chromium with a resized window, not real devices; seven admin screens, not all |
| [ ] | Performance targets met | **Blocked on the owner.** Missing: no targets have been set, and there is no staging-like environment to measure on. One informal local measurement exists (TEST_REPORT.md) |
| [ ] | Staging deployment successful | **Blocked on the owner.** Missing: a host, a domain, approval, and a Docker daemon. No image has ever been built |
| [ ] | Staging smoke tests passed | **Blocked**: there is no staging |
| [ ] | Backup and restoration verified | The restore drill passed locally against `sawari_dev` as a non-superuser role. Missing: a run on staging (**blocked**: no staging); the compose jobs have never run; uploaded files are not in the dump |
| [ ] | Documentation complete | Brought up to date on 2026-12-22. Missing: nothing in DEPLOYMENT_GUIDE.md from "First deploy" onward has been followed on a real host, so it cannot be called complete; terms and privacy text need the owner's copy |
| [x] | Release report generated | RELEASE_REPORT.md (2026-12-22). It reports that the release criteria are not met |

## External blockers (need the owner)

| Item | Needed for | Status |
|---|---|---|
| ConnectIPS UAT merchant id, app id, app name, password, signing certificate (`.pfx`) | Payment sandbox verification | Not provided |
| Bank card gateway sandbox | Card payments | Not provided |
| Google OAuth client id | Live Google sign-in | Not provided |
| SMTP credentials | Real email delivery | Not provided |
| SMS provider URL, token, sender id | Real SMS delivery | Not provided |
| S3-compatible bucket and keys | Verifying the S3 storage driver; staging file storage | Not provided |
| A machine with Docker (any) | Building and running the images for the first time | Not available |
| Staging host, domain, TLS, allowed networks | Deployment gates | Not provided |
| Off-host backup location | Backups worth the name | Not provided |
| Performance targets | The performance gate | Not set |
| Approval to deploy to staging | Any exposure | Not given |

## Open owner decisions

| # | Decision | Current behaviour |
|---|---|---|
| G-1 | Per-person tour packages | Not built |
| G-2 | Refund for a full payment cancelled between 48 and 24 hours before pickup | 50% from 48 hours down to 12 hours; configurable |
| G-3 | Pricing at exactly 5 days | Lump sum up to 4 days, per day from 5; configurable |
| G-4 | Advance payment amount | 20%; configurable |
| G-5 | Card payments | Not offered |
| D-1 | Should suppliers get their own login? | No. Out of scope unless the owner asks; suppliers are records managed by staff |
| D-2 | May one finance person both approve and settle a refund? | Yes (SF-27). The requester and the booking's customer can do neither |
| D-3 | May admins suspend other staff? | No. Only super admins suspend, reactivate or change the role of staff; admins can suspend customers |
| D-4 | Should the audit table be owned by a separate database role? | No; the application role owns it and could drop the trigger (SF-42) |
| D-5 | Is the payment simulator acceptable on a staging system others can reach? | Allowed by configuration |
| D-6 | Is a penetration test wanted before staging is opened beyond an allow-list? | None planned |
