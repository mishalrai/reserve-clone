# Project Status

Updated 2026-12-22.

**Not release-ready.** Roughly the backend half of the booking core exists and is tested;
there is no user interface yet.

- Done: reference investigation and documents; database; authentication; search and pricing;
  booking holds, checkout, promo codes, cancellation; payments against a ConnectIPS simulator; profile, phone verification,
  identity documents and account deletion.
- Tests: 51 unit and 669 integration tests pass against a real PostgreSQL database.
- Security: 30 findings recorded so far, 29 fixed with regression tests, 1 accepted as low (SF-11).
- Admin API is complete (fleet, operations, catalogue, promotions, users, reports, content).
- In progress: customer web app, infrastructure and seed data.
- Not started: admin dashboard UI, end-to-end tests, staging deployment.
- Blocked on the owner: payment sandbox credentials, Google client id, email/SMS providers,
  object storage, staging host.

Details: LIVE_PROGRESS.md. Requirement-level status: IMPLEMENTATION_BACKLOG.md (not yet
updated row by row for this session's work; LIVE_PROGRESS.md is the accurate summary).
