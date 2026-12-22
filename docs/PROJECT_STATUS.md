# Project Status

Updated 2026-12-22.

**Not release-ready**, but the application itself is built: API, customer website and admin
dashboard exist and run together locally.

- API: 75 unit and 706 integration tests pass against a real PostgreSQL database.
- Customer website: 86 end-to-end browser tests pass on Chromium at phone, tablet and desktop
  sizes against a production build. Firefox has never run (it does not launch on the build machine).
- Admin dashboard: exercised by hand in a browser by the agent that built it; no automated tests yet.
- Security: 47 findings recorded; all fixed or mitigated except one accepted as low (SF-11).
  One dependency advisory (moderate) remains, with its exploit path blocked (SF-40).
- Payments are verified only against a local ConnectIPS simulator.
- Infrastructure files exist; no Docker image has been built or run; nothing is deployed.
- CI workflows are committed but have never run on GitHub.
- Blocked on the owner: payment sandbox credentials, Google client id, email/SMS providers,
  object storage, staging host.

Details and next steps: LIVE_PROGRESS.md. IMPLEMENTATION_BACKLOG.md is not yet updated row by row.
