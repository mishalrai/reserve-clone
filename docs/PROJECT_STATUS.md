# Project Status

Last updated: 2026-12-22

## Where things stand

- **Phase 1 — reference investigation:** complete for what is observable (see
  `reference-analysis/`). Gaps are listed in REFERENCE_GAPS.md.
- **Phase 2 — architecture and documentation:** complete as design documents.
- **Phase 3 onward — implementation:** starting. **No application feature is implemented
  and no test has been run.**

What exists in the repository besides documents: workspace configuration, API dependencies
installed, and a draft Prisma schema that is being reworked for the narrowed scope. No
migration has been created or applied.

## Scope in one paragraph

Customer booking website plus an internal admin dashboard, on one API and one database,
deployed to staging only. No merchant portal, driver app or native apps. Shared rides, seat
selection, reviews and support tickets are not built because the reference does not have
them. See PROJECT_SCOPE.md and TECHNICAL_DECISIONS.md TD-10.

## Milestones

| # | Milestone | Status |
|---|---|---|
| M0 | Reference investigation and documentation | Done |
| M1 | API foundation: configuration, database, migrations, auth, RBAC, audit, jobs | Not started |
| M2 | Catalogue, search and pricing | Not started |
| M3 | Booking engine: holds, confirmation, state machine, cancellation | Not started |
| M4 | Payments and refunds | Not started |
| M5 | Admin API | Not started |
| M6 | Customer web app | Not started |
| M7 | Admin web app | Not started |
| M8 | End-to-end, responsive, accessibility and load tests | Not started |
| M9 | Security review against the checklist | Not started |
| M10 | CI, containers, staging deployment, backup/restore | Not started (deployment blocked) |

## Blockers

All external, all needing the owner: ConnectIPS UAT credentials, Google OAuth client id,
SMTP and SMS credentials, object storage bucket, staging host and domain, approval to deploy
to staging. Details in RELEASE_CHECKLIST.md. None of them blocks M1–M9.

## Open owner decisions

REFERENCE_GAPS.md G-1 to G-5 (per-person tours, two undefined policy boundaries, advance
percentage, card gateway). Work proceeds on the stated defaults.

## Next action

M1: API foundation. See LIVE_PROGRESS.md.
