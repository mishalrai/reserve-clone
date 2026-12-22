# Project Status

Updated 2026-12-22.

**Not release-ready**, but the application itself is built: API, customer website and admin
dashboard exist and run together locally.

- API: 75 unit and 726 integration tests pass against a real PostgreSQL database.
- Customer website and admin dashboard: 175 end-to-end browser tests pass on Chromium at phone,
  tablet and desktop sizes against a production build (24 skipped, none failing).
- Security: 50 findings recorded; all fixed or mitigated except one accepted as low (SF-11).
  One dependency advisory (moderate) remains, with its exploit path blocked (SF-40).
- Payments are verified only against a local ConnectIPS simulator.
- Infrastructure files exist; no Docker image has been built or run; nothing is deployed.
- CI on GitHub is green as of `1a68b9c`, including the browser tests.
- Blocked on the owner: payment sandbox credentials, Google client id, email/SMS providers,
  object storage, staging host.

Details and next steps: LIVE_PROGRESS.md. IMPLEMENTATION_BACKLOG.md is not yet updated row by row.
