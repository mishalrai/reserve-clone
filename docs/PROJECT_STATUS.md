# Project Status

Updated 2026-12-22, for commit `fe97c60`.

**Not release-ready, not deployed, not approved for production.** The application itself is
built: API, customer website and admin dashboard exist and run together locally and in CI.

- **API**: 75 unit and 726 integration tests pass against a real PostgreSQL database.
- **Customer website and admin dashboard**: 175 end-to-end browser tests pass, none fail.
  On GitHub they run against the development server on Chromium, three screen widths, and
  Firefox and WebKit for the two main journeys (28 skipped by design). Locally they also
  passed against a production build on Chromium and three widths (24 skipped).
- **CI on GitHub**: green at `fe97c60` (run 51028902223): lint, types, unit, integration,
  dependency audit, builds and the browser tests. Also green at `1a68b9c`.
- **Backlog**: 103 rows; 83 Verified, 13 Implemented without a test to name, 7 Blocked.
- **Security**: 50 findings recorded; none open at critical or high. Four carry an accepted
  remainder or stated limit (SF-11, SF-27, SF-40, SF-42). No penetration test, no independent
  review, nothing tested on a deployed system.
- **Payments** are verified only against a local ConnectIPS simulator.
- **Infrastructure** files exist; no Docker image has been built or run; nothing is deployed.
- **Release gates**: 11 of 21 met, all on local and CI evidence. Staging deployment, staging
  smoke tests, payment sandbox verification, performance targets and backup/restore on staging
  are not met and are blocked on the owner.
- **Blocked on the owner**: a Docker host, staging host and domain, ConnectIPS UAT
  credentials, Google client id, email and SMS providers, object storage, performance targets,
  and the open decisions listed in RELEASE_CHECKLIST.md.

## Where to look

| Question | Document |
|---|---|
| What state is the work in, and what is next? | [LIVE_PROGRESS.md](LIVE_PROGRESS.md) |
| Plain summary for the owner | [RELEASE_REPORT.md](RELEASE_REPORT.md) |
| Which release gates are met, with evidence | [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) |
| Every requirement: status, files, tests, gaps | [IMPLEMENTATION_BACKLOG.md](IMPLEMENTATION_BACKLOG.md) |
| What was tested, where, and what was not | [TEST_REPORT.md](TEST_REPORT.md), [TESTING_STRATEGY.md](TESTING_STRATEGY.md) |
| Security position, findings, controls and evidence | [SECURITY_REPORT.md](SECURITY_REPORT.md), [SECURITY_FINDINGS.md](SECURITY_FINDINGS.md), [SECURITY_CHECKLIST.md](SECURITY_CHECKLIST.md), [SECURITY_ARCHITECTURE.md](SECURITY_ARCHITECTURE.md), [SECURITY_THREAT_MODEL.md](SECURITY_THREAT_MODEL.md) |
| How the system is put together | [ARCHITECTURE.md](ARCHITECTURE.md), [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md), [API_SPECIFICATION.md](API_SPECIFICATION.md), [TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md) |
| Running it locally | [DEVELOPMENT_GUIDE.md](DEVELOPMENT_GUIDE.md) |
| Deploying to staging (never done) | [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md), [DEPLOYMENT_STATUS.md](DEPLOYMENT_STATUS.md) |
| Scope and the reference investigation | [PROJECT_SCOPE.md](PROJECT_SCOPE.md), [reference-analysis/](reference-analysis/) |
