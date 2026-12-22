# Project Status

Updated 2026-12-22.

**Not release-ready.** Roughly the backend half of the booking core exists and is tested;
there is no user interface yet.

- Done: reference investigation and documents; database; authentication; search and pricing;
  booking holds, checkout, promo codes, cancellation; payments against a ConnectIPS simulator; profile, phone verification,
  identity documents and account deletion.
- Tests: 51 unit and 141 integration tests pass against a real PostgreSQL database.
- Security: 20 findings recorded so far, 18 fixed with regression tests, 1 partly open
  (SF-15), 1 accepted as low (SF-11).
- Not started: admin API, web app, admin dashboard, end-to-end tests, CI, deployment.
- Blocked on the owner: payment sandbox credentials, Google client id, email/SMS providers,
  object storage, staging host.

Details: LIVE_PROGRESS.md. Requirement-level status: IMPLEMENTATION_BACKLOG.md (not yet
updated row by row for this session's work; LIVE_PROGRESS.md is the accurate summary).
