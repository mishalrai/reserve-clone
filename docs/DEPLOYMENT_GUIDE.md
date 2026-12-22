# Deployment Guide

**Draft — not yet verified.** Nothing described here has been built or run. This is the
intended shape of the staging deployment; each section is confirmed and corrected as the
artefacts land. Target: **staging only**. Production deployment is not authorised.

## Environments

| Environment | Purpose | Data | Payments |
|---|---|---|---|
| Local | Development | Synthetic seed | Development gateway simulator |
| Test (CI) | Automated tests | Created and destroyed per run | Simulator |
| Staging | Owner review and release checks | Synthetic only | ConnectIPS UAT (sandbox) |
| Production | Not authorised | — | — |

## Staging requirements

- HTTPS with a valid certificate.
- Access restricted (IP allow-list or HTTP authentication in front of the site); not open to
  the public internet.
- Its own database, its own secrets, sandbox payment credentials.
- Staff accounts created with MFA; no default passwords.
- Error monitoring, structured application logs, health checks.
- Scheduled database backups and a verified restore.

## Planned topology

```
reverse proxy (TLS, access restriction)
  ├── web   (Next.js container)
  ├── api   (NestJS container; worker enabled)
  └── postgres (private network, volume, scheduled dumps)
object storage: S3-compatible bucket
```

## Configuration

Variables are validated at startup; the API refuses to start with missing or weak secrets
outside development. The full list will live in `apps/api/.env.example`. **Pending.**

Secrets are supplied by the host's secret store or environment, never committed.

## Release procedure (planned)

1. CI: lint, type-check, unit tests, integration tests, dependency audit, build.
2. Build and tag container images.
3. Back up the staging database.
4. Apply migrations (`prisma migrate deploy`).
5. Roll out the API, then the web app.
6. Smoke tests against staging: health, sign-in, search, hold.
7. End-to-end regression suite against staging.

## Rollback (planned)

Redeploy the previous image tags. Migrations are written to be backward compatible with the
previous release; a destructive migration needs its own plan and a restore point.

## Backup and restore (planned)

Scheduled `pg_dump` to protected storage; a restore script that loads a dump into a scratch
database and runs sanity queries. Restore must be exercised before the release gate is
ticked.

## Blockers

No staging host, domain, TLS certificate, bucket or provider credentials have been provided,
and Docker is not available in the development environment. See RELEASE_CHECKLIST.md and
DEPLOYMENT_STATUS.md.
