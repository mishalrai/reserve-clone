# Deployment Guide — staging

Target: **staging only**. Production deployment is not authorised and nothing in this
repository deploys anywhere on its own.

What has and has not been exercised is recorded in [DEPLOYMENT_STATUS.md](DEPLOYMENT_STATUS.md).
In short: the scripts, the seed, the build recipe and the configuration files were checked on a
development machine; **no container image has been built or run**, because Docker's daemon was
not available there, and **nothing is deployed anywhere**. Treat the first
`docker compose build` and `up` on a real host as the first real test of the images, and
expect to fix small things. Every command in this guide from section 4 onward is therefore
written from the files, not from having been run.

Revised 2026-12-22 against commit `fe97c60` (configuration in `apps/api/src/config/env.ts`).
Running the applications on a development machine is covered in
[DEVELOPMENT_GUIDE.md](DEVELOPMENT_GUIDE.md).

## 1. What gets deployed

```
internet ──▶ proxy (Caddy: TLS, IP allow-list, basic auth, security headers)   :80 / :443
               ├── /api/*  ──▶ api   (NestJS, :4000, worker loop inside)
               └── the rest ─▶ web   (Next.js, :3000)
                                api ──▶ postgres (PostgreSQL 16; internal network only, no published port)
one-shot: migrate (before api) · seed · backup · verify-restore
```

The proxy sends `/api/*` straight to the API, except `/api/docs*`, which it answers with 404.
The web app has its own forwarding rule for `/api/v1/*` only (used when there is no proxy in
front, as in local development); behind the proxy that rule is not on the request path.

| File | Purpose |
|---|---|
| `infra/Dockerfile.api` | API image (`runtime`) and migration image (`migrate` target) |
| `infra/Dockerfile.web` | Web image |
| `infra/docker-compose.staging.yml` | The stack |
| `infra/docker-compose.connectips.yml` | Overlay that turns on ConnectIPS and mounts its key |
| `infra/Caddyfile` | Reverse proxy |
| `infra/.env.staging.example` | Template for `infra/.env.staging` (which is never committed) |
| `infra/postgres/init/10-app-role.sh` | Creates the application's database role on first start |
| `infra/scripts/backup.sh`, `restore.sh`, `verify-restore.sh` | Backups and the restore drill |
| `.github/workflows/ci.yml` | Checks on every push and pull request |
| `.github/workflows/deploy-staging.yml` | Manual, approval-gated skeleton; deploys nothing yet |

Container hardening: every service runs with a read-only root filesystem, `no-new-privileges`,
all capabilities dropped (the proxy keeps `NET_BIND_SERVICE`; postgres keeps the few its
entrypoint needs to drop to its own user), CPU / memory / process limits, and bounded logs. The
API and web processes run as the unprivileged `node` user. The only writable places are named
volumes (`pgdata`, `api_storage`, `caddy_data`, `caddy_config`) and tmpfs mounts.

## 2. Prerequisites

On the staging host:

- Linux with Docker Engine and the Compose plugin (Compose v2.24 or newer).
- A DNS name pointing at the host, and ports 80 and 443 reachable (from the internet for a
  public certificate; see `STAGING_TLS`).
- A checkout of this repository.
- Disk for the database volume, uploaded files and backups, and somewhere **off the host** to
  copy backups to.

From the owner (section 16 lists everything still outstanding): the host and domain, the
networks allowed to reach staging, and any provider credentials staging should use.

For local work on the scripts: PostgreSQL 16 client tools (`psql`, `pg_dump`, `pg_restore`,
`createdb`, `dropdb`), Node 24 (`.nvmrc`), pnpm 12 (`packageManager`).

## 3. Configuration reference

```
cd infra
cp .env.staging.example .env.staging
chmod 600 .env.staging
```

`infra/.env.staging` is git-ignored. It is passed to Compose with `--env-file`; each container
receives only the variables listed for it in the compose file. Values containing `$` (the
basic-auth hash) must be wrapped in single quotes.

Every command below uses this shorthand:

```
C="docker compose --env-file .env.staging -f docker-compose.staging.yml"
```

### 3.1 API (validated at start-up by `apps/api/src/config/env.ts`)

The API refuses to start if any rule below is broken and prints which variable is wrong.

| Variable | Staging value | Rule |
|---|---|---|
| `NODE_ENV` | `staging` (fixed in compose) | `development`, `test`, `staging` or `production` |
| `PORT` | `4000` (fixed) | |
| `DATABASE_URL` | built in compose from `APP_DB_USER`, `APP_DB_PASSWORD`, `APP_DB_NAME` | required |
| `WEB_ORIGIN` | `https://$STAGING_DOMAIN` (built in compose) | must be `https://` in staging and production |
| `JWT_ACCESS_SECRET` | `openssl rand -base64 48` | at least 32 characters |
| `DATA_ENCRYPTION_KEY` | `openssl rand -base64 48` | at least 32 characters; encrypts second-factor secrets and one-time content in the delivery log, and keys the hashes of one-time codes. Changing it invalidates every enrolled second factor and every outstanding code |
| `ACCESS_TOKEN_TTL_SECONDS` | `900` | 60–3600 |
| `REFRESH_TOKEN_TTL_DAYS` | `30` | 1–90 |
| `WORKER_ENABLED` | `true` | background jobs (notifications, hold expiry, payment re-checks, release of unconfirmed cash bookings, code purge) run inside the API |
| `RATE_LIMIT_DISABLED` | `false` (fixed) | refused in production |
| `LOG_LEVEL` | empty (= `info`) | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`. Default: `debug` in development, `info` on staging and production, `silent` under test |
| `LOG_REQUEST_BODIES` | not passed by the compose file (= `false`) | debugging aid: adds redacted request bodies to request logs. Refused in production. To use it on staging it would have to be added to the compose file deliberately; do not leave it on |
| `EMAIL_DRIVER` | `log` or `smtp` | `smtp` needs `SMTP_URL`; `log` refused in production |
| `SMTP_URL`, `EMAIL_FROM` | provider values | |
| `SMS_DRIVER` | `log` or `http` | `http` needs `SMS_HTTP_URL` and `SMS_HTTP_TOKEN`; `log` refused in production |
| `SMS_HTTP_URL`, `SMS_HTTP_TOKEN`, `SMS_SENDER` | provider values | |
| `STORAGE_DRIVER` | `local` (default) or `s3` | `s3` is implemented for any S3-compatible store but has **only been unit-tested with the SDK mocked; it has never been run against a bucket**. The first staging run with `s3` is its first real test |
| `STORAGE_LOCAL_DIR` | `/data/storage` (fixed; the `api_storage` volume) | used when `STORAGE_DRIVER=local` |
| `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | from the storage provider | all four required when `STORAGE_DRIVER=s3`; the bucket name must be a valid S3 bucket name |
| `S3_ENDPOINT` | empty for AWS; the provider's URL for MinIO, R2, Spaces and the like | must be `https://` on staging and production |
| `S3_FORCE_PATH_STYLE` | empty | `true` or `false`; when empty, path-style is used whenever `S3_ENDPOINT` is set |
| `S3_SERVER_SIDE_ENCRYPTION` | `AES256` | `AES256`, `aws:kms`, or `none` for stores that reject the header |
| `S3_KMS_KEY_ID` | empty | only with `aws:kms`; empty uses the bucket's default key |
| `GOOGLE_CLIENT_ID` | optional | empty disables Google sign-in |
| `CONNECTIPS_ENABLED` | `false`, or `true` through the overlay | when `true`, the five variables below are all required |
| `CONNECTIPS_BASE_URL` | `https://uat.connectips.com` | sandbox |
| `CONNECTIPS_MERCHANT_ID`, `CONNECTIPS_APP_ID`, `CONNECTIPS_APP_NAME`, `CONNECTIPS_APP_PASSWORD` | from NCHL | |
| `CONNECTIPS_PRIVATE_KEY_PATH` | `/run/secrets/connectips_private_key` (set by the overlay) | PEM private key, see section 12 |
| `PAYMENT_SIMULATOR` | `false`, or `true` for flow testing without a bank | refused in production |

With `EMAIL_DRIVER=log` and `SMS_DRIVER=log` nothing is sent: verification codes, reset links
and staff invitations exist only in the `NotificationDelivery` table, so only someone with
database access can complete a sign-up or accept an invitation. That is acceptable for an
internal staging review and is the reason these drivers are refused in production.

With `STORAGE_DRIVER=s3` the bucket must be private: the API writes every object with a private
ACL and serves every download itself, applying the same access rules as for local files.
Nothing should be readable from the bucket directly. Moving between drivers is a plain copy of
the files, because both use the same keys (`purpose/<32 hex>.<ext>`).

For local runs only, the API also reads `apps/api/.env` at start-up when the file exists
(`process.loadEnvFile`). In a container there is no such file and the variables above come
from the compose file.

### 3.2 Proxy, database, web build, jobs

| Variable | Used by | Meaning |
|---|---|---|
| `STAGING_DOMAIN` | proxy, api | public host name, no scheme |
| `STAGING_TLS` | proxy | `acme` (public certificate) or `internal` (Caddy's own CA) |
| `ACME_EMAIL` | proxy | contact address for the certificate authority |
| `STAGING_ALLOW_CIDRS` | proxy | space-separated networks allowed in; all others get 403. Required |
| `STAGING_WEB_AUTH` | proxy | `basic` (default) or `none` |
| `STAGING_BASIC_AUTH_USER`, `STAGING_BASIC_AUTH_HASH` | proxy | hash from `docker run --rm caddy:2.10-alpine caddy hash-password --plaintext '…'` |
| `POSTGRES_USER`, `POSTGRES_PASSWORD` | postgres, backup jobs | cluster superuser; not used by the application |
| `APP_DB_USER`, `APP_DB_PASSWORD`, `APP_DB_NAME` | postgres, migrate, api, seed | the application's role and database. Use a hex password (`openssl rand -hex 32`): it is embedded in a URL |
| `IMAGE_TAG` | build | tag for the three images; use the commit SHA for real releases |
| `PAYMENT_GATEWAY_ORIGINS`, `GOOGLE_CLIENT_ID`, `SUPPORT_PHONE`, `SUPPORT_EMAIL` | web **build** | compiled into the web image; rebuild `web` after changing one. See "Web build-time variables" below |
| `BACKUP_DIR`, `BACKUP_UID`, `BACKUP_GID`, `BACKUP_RETENTION_DAYS`, `BACKUP_MIN_KEEP` | backup job | see section 8 |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME` | seed job | see section 7 |

#### Web build-time variables

The web image is built with these as build arguments (`infra/Dockerfile.web`,
`apps/web/next.config.ts`). They are fixed at build time; changing one means rebuilding `web`.
None is a secret.

| Build argument | Set from | Effect |
|---|---|---|
| `API_ORIGIN` | fixed to `http://api:4000` in the compose file | where the web server fetches public settings and content, and where its `/api/v1/*` rule forwards |
| `PAYMENT_GATEWAY_ORIGINS` | `PAYMENT_GATEWAY_ORIGINS` | origins the checkout may post the payment form to; written into the page CSP (`form-action`). The simulator needs none: it is same-origin |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | `GOOGLE_CLIENT_ID` | shows the Google button and opens the CSP for Google's script; empty hides it |
| `NEXT_PUBLIC_SUPPORT_PHONE`, `NEXT_PUBLIC_SUPPORT_EMAIL` | `SUPPORT_PHONE`, `SUPPORT_EMAIL` | **fallback only.** The site reads the support contact from the API's settings (`supportPhone`, `supportEmail`, changed in Admin → Settings); these are shown only when the API cannot be reached |

`NODE_ENV=production` is set inside the web image regardless of the API's `NODE_ENV=staging`.
That is what removes `unsafe-eval` from the CSP and adds HSTS and `upgrade-insecure-requests`.
`NEXT_DIST_DIR` (an alternative build directory) is a development and test convenience and is
not used in the image.

The business values the site shows (hold minutes, lead time, advance percentage, refund rules,
support contact) are not build-time values: they come from `GET /api/v1/settings/public`,
cached by the web server for 30 seconds.

### 3.3 Keeping staging private

Staging must not be openly reachable. The proxy applies, in this order:

1. **IP allow-list** (`STAGING_ALLOW_CIDRS`) on every request, pages and API alike.
2. **HTTP basic auth** on pages only. `/api/*` cannot be put behind basic auth: the application
   uses the `Authorization` header for its own bearer tokens on those requests, and a browser
   can send only one. The API is covered by the allow-list and its own authentication.
3. `/api/docs*` is answered with 404 at the proxy. The API serves its interactive
   documentation only when `NODE_ENV=development`, so on staging there is nothing behind that
   path anyway; the proxy rule is a second barrier.
4. `X-Robots-Tag: noindex` on everything.

Use a narrow allow-list. Opening the allow-list to `0.0.0.0/0 ::/0` leaves the API protected
only by its own authentication and rate limits, which is not the intent for staging.

If staging sits behind another load balancer, the proxy sees the balancer's address, not the
visitor's; the allow-list (`remote_ip`) and the API's `trust proxy` setting (exactly one hop)
both need revisiting in that case.

## 4. First deploy

```
cd infra
$C config --quiet          # every required variable is set and the files parse
$C build                   # three images: sawari-migrate, sawari-api, sawari-web
$C up -d
$C ps                      # postgres, api, web healthy; migrate exited 0
```

What happens, in order:

1. `postgres` starts on an empty volume and `postgres/init/10-app-role.sh` creates the
   application role (not a superuser) and its database.
2. `migrate` runs `prisma migrate deploy` once and exits. If it fails, `api` does not start.
3. `api` starts and becomes healthy; then `web`; then `proxy`, which obtains a certificate.

Then seed (section 7) and run the checks in section 10.

The init script only runs when the database volume is empty. Changing `APP_DB_PASSWORD`
later means changing it inside PostgreSQL as well (`ALTER ROLE … PASSWORD …`).

## 5. Updating

```
git fetch && git checkout --detach <commit>
$C --profile ops run --rm backup       # restore point first
IMAGE_TAG=<commit> $C build
IMAGE_TAG=<commit> $C up -d            # migrate runs again before the new api starts
```

Keep the previous `IMAGE_TAG` written down: it is what a rollback redeploys.

## 6. Migrations

- Migrations live in `apps/api/prisma/migrations` (eight at `fe97c60`; listed in
  DATABASE_SCHEMA.md) and are applied only by the `migrate` service (`prisma migrate deploy`),
  as the database owner, never by the API at start-up.
- Several rules exist only as SQL in the migrations: the exclusion constraint, the check
  constraints, two lower-case indexes and the audit-log trigger. `prisma db push` would not
  create them.
- In this design the application role is also the owner of the tables. That means it could
  drop the audit-log trigger (finding SF-42). Separating an owner role for migrations from a
  restricted role for the API is not done.
- The first migration runs `CREATE EXTENSION IF NOT EXISTS btree_gist`, needed by the
  `VehicleAllocation_no_overlap` exclusion constraint that prevents double-booking.
  `btree_gist` is a trusted extension in PostgreSQL 13+, so the non-superuser owner can create
  it (checked locally on PostgreSQL 16, see the status document).
- Never use `prisma migrate dev` or `prisma db push` against staging.
- Run by hand: `$C run --rm migrate`. Status: `$C run --rm migrate node_modules/.bin/prisma migrate status`.
- Write migrations so the previous release still works against the new schema (add first,
  remove in a later release). A migration that cannot meet that needs its own plan and a
  backup taken immediately beforehand.

## 7. Seeding

`apps/api/prisma/seed.ts` loads an invented catalogue: 10 cities with 27 airports, hotels and
landmarks; 36 routes with fares for five vehicle classes; 3 suppliers; 26 vehicles; 8 drivers;
hourly plans for Kathmandu and Pokhara; 8 tour packages; 5 hot deals with windows in the next
few days; promo code `WELCOME10`; 5 content pages and 10 FAQs. It leaves settings alone.

```
$C --profile ops run --rm seed
```

- **Idempotent.** Records are matched on natural keys; running it again leaves the same row
  counts. It also moves the hot-deal windows forward, so re-run it when the deals have lapsed.
- **Refuses to run with `NODE_ENV=production`.**
- Content pages and FAQs that already exist are not overwritten (staff may have edited them)
  unless `SEED_OVERWRITE_CONTENT=true`.
- **First administrator.** No credential is built in. Set `SEED_ADMIN_EMAIL` and
  `SEED_ADMIN_PASSWORD` (12+ characters) in `.env.staging`, run the seed once, then delete
  the password from the file. The account is created as `SUPER_ADMIN` with no second factor
  and must enrol MFA at first sign-in before it can use any staff function. An existing
  account is never modified, so re-running cannot reset a password.
- **Every other member of staff is invited**, not seeded: the super admin creates the account
  in Admin → Users, and the API emails a single-use link, valid 72 hours, with which the person
  chooses a password (`/admin/accept-invite`) and then enrols a second factor at first sign-in.
  With `EMAIL_DRIVER=log` no email is sent: the link is only in the newest
  `NotificationDelivery` row for that address, so someone with database access has to pass it
  on. Re-sending the invitation (`POST /admin/users/:id/invite`) issues a new link and the
  old one stops working.
- Locally: `pnpm db:migrate && pnpm db:seed`.

## 8. Backups

`infra/scripts/backup.sh [database]` writes `<db>_<UTC timestamp>.dump` (pg_dump custom
format) and `<file>.sha256` into `BACKUP_DIR`, checks that the dump can be listed, then prunes:
the newest `BACKUP_MIN_KEEP` dumps are never deleted; older ones are deleted once past
`BACKUP_RETENTION_DAYS`. Any failure exits non-zero with `BACKUP FAILED` on stderr and leaves
no partial file.

```
mkdir -p backups && sudo chown 999:999 backups     # once; matches BACKUP_UID/GID
$C --profile ops run --rm backup
```

Schedule it from the host, and alert on a non-zero exit:

```
15 2 * * *  cd /srv/sawari/infra && docker compose --env-file .env.staging -f docker-compose.staging.yml --profile ops run --rm backup >> /var/log/sawari-backup.log 2>&1
```

A backup on the same disk as the database is not a backup. Copy `BACKUP_DIR` off the host
(storage location still to be provided). Dumps contain personal data and password hashes:
restrict access to them. The database dump does **not** include uploaded files; those are in
the `api_storage` volume and need their own copy.

## 9. Restore

### Restore drill (do this regularly, and before ticking the release gate)

```
$C --profile ops run --rm verify-restore
```

`verify-restore.sh <database>` dumps the source, restores into a brand-new scratch database,
and checks: identical row counts in every table; `_prisma_migrations` identical and every
migration finished; the `btree_gist` extension and the `VehicleAllocation_no_overlap`
constraint present with the same definition; the same number of constraints, indexes, enum
types and triggers; and that the restored constraint really rejects an overlapping allocation.
It drops the scratch database and the temporary dump afterwards, pass or fail. Exit 0 means
verified, 1 a failed check, 2 that the source changed during the dump (run it again).

**Who runs what (finding SF-35).** A dump is a program: restoring it runs whatever SQL it
holds. The drill therefore never restores or queries the copy as the administrator.

- The connecting role (the standard `PG*` variables; in the compose file the cluster
  superuser) only reads the source, takes the dump, and creates and drops the drill role.
- The restore, every check on the restored copy and the overlap test run on a separate
  connection as a **drill role** that is not a superuser and has `CREATEDB` and nothing else.
  The script stops if that role is a superuser, can create roles, can replicate, bypasses row
  security or is a member of another role, and it confirms the role cannot read the source.
- By default the drill role is temporary: created for the run with a random one-time password
  and dropped afterwards. This needs the connecting role to be allowed to create roles.
- To use a standing role instead, create it once as an administrator and name it:

  ```
  CREATE ROLE sawari_restore_drill LOGIN NOSUPERUSER CREATEDB
    NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '...';
  ```

  then run with `RESTORE_DRILL_ROLE=sawari_restore_drill` (and `RESTORE_DRILL_PASSWORD` if the
  server asks for one and `~/.pgpass` has none). The script never creates or drops a role named
  this way. The compose job does not set these variables, so in compose the temporary role is
  used; to use a standing role there, add the two variables to the `verify-restore` service.
- `KEEP_SCRATCH=true` leaves the scratch database, its role and the dump in place for
  inspection; remove the database and then the role by hand afterwards.

This drill has been run locally against `sawari_dev` and passed, including the check that the
restored database is owned by the non-superuser role. It has not been run as the compose job.

### Real restore

`restore.sh <dump> <target-db> [--create] [--force] [--owner <role>]`

- Verifies the checksum first.
- **Refuses** a target that already contains anything (exit 3, nothing changed) unless
  `--force`, which drops and recreates the `public` schema before restoring.
- Restores in a single transaction.
- `--owner sawari` makes the application role own the restored objects; needed whenever the
  restore is run as the superuser.

Preferred procedure — restore beside the live database, check, then switch:

```
$C stop api web
$C --profile ops run --rm --entrypoint /scripts/restore.sh -v "$PWD/backups:/backups:ro" \
   backup /backups/<file>.dump sawari_restored --create --owner sawari
# inspect sawari_restored, then point the stack at it: set APP_DB_NAME=sawari_restored
$C up -d
```

Restoring over the live database instead (`… restore.sh /backups/<file>.dump sawari --force
--owner sawari`) destroys what is there; take a fresh backup first.

## 10. Health checks and smoke test

| Check | Expected |
|---|---|
| `GET https://<domain>/api/v1/health/live` | `200 {"status":"ok"}` — process is up. Used by the API container's `HEALTHCHECK` and by the proxy |
| `GET https://<domain>/api/v1/health/ready` | `200 {"status":"ok","jobs":{"failed":0,"overdue":0}}` — database reachable; `503` if not. Non-zero `failed` or `overdue` means the job worker needs attention |
| `$C ps` | `postgres`, `api`, `web` healthy; `migrate` exited with code 0 |
| From an address outside the allow-list | `403` |
| A page without credentials (basic auth on) | `401` |
| `GET https://<domain>/api/docs` | `404` |

After each deploy: sign in, search Kathmandu → Pokhara, hold a vehicle, watch it disappear
from the same search, let the hold lapse (about six minutes) or cancel it.

## 11. Logs

```
$C logs -f api            # one JSON object per line
$C logs -f proxy          # access log, one JSON object per line
$C logs --since 1h migrate
```

The API writes structured JSON lines to standard output (`apps/api/src/common/logging.ts`):
one line per request plus application lines, each with a `requestId`. The same id is returned
to the caller in the `X-Request-Id` header and, for an unexpected error, in the response body,
so a reported failure can be matched to its log line with
`$C logs api | grep <request id>`. An inbound `X-Request-Id` of a sane shape is kept, so an id
set by the proxy would carry through; the Caddyfile does not set one today.

What the request log contains: method, path, status, duration, a short list of headers, and
the client address. What it never contains: request bodies (unless `LOG_REQUEST_BODIES=true`,
and then redacted), the Authorization and Cookie headers (shown only as `[redacted]`), and
query values other than an allow-list of harmless ones (paging, sorting, dates, ids). Health
probes are not logged. Level is `info` unless `LOG_LEVEL` says otherwise.

Container logs are capped at 5 × 10 MB per service; ship them elsewhere if they need to be
kept. There is no log shipping and no error-monitoring service wired up (a DSN is on the
outstanding list). Who did what in the admin area is in the `AuditLog` table, not in the
container logs.

## 12. ConnectIPS key: `.pfx` to PEM

NCHL issues the merchant credential as a password-protected PKCS#12 file (`.pfx`). The API
signs requests with a **PEM private key** read from `CONNECTIPS_PRIVATE_KEY_PATH`. Convert it
on a trusted machine, outside the repository:

```
umask 077
# 1. Private key, unencrypted PEM (PKCS#8). You are asked for the .pfx password.
openssl pkcs12 -in merchant.pfx -nocerts -nodes | openssl pkey -out connectips-key.pem

# 2. Certificate, to confirm the key matches what NCHL has registered.
openssl pkcs12 -in merchant.pfx -clcerts -nokeys | openssl x509 -out connectips-cert.pem

# 3. The two digests must be identical.
openssl pkey -in connectips-key.pem -pubout | openssl sha256
openssl x509 -in connectips-cert.pem -pubkey -noout | openssl sha256
```

If step 1 fails with an "unsupported" or "RC2-40-CBC" error on OpenSSL 3, the file uses old
encryption: add `-legacy` to both `openssl pkcs12` commands.

Then, on the staging host:

```
sudo install -o 1000 -g 1000 -m 400 connectips-key.pem /etc/sawari/connectips-key.pem
# in .env.staging: CONNECTIPS_PRIVATE_KEY_FILE=/etc/sawari/connectips-key.pem and the four CONNECTIPS_* ids
docker compose --env-file .env.staging -f docker-compose.staging.yml -f docker-compose.connectips.yml up -d
```

The key file is the output of step 1 and starts with `-----BEGIN PRIVATE KEY-----`. It is
unencrypted: keep it at mode 400, never in git (`*.pem`, `*.pfx`, `*.p12` are git-ignored and
excluded from the Docker build context), never in an image, and delete the working copies.
Staging uses the UAT key only.

## 13. Rollback

1. **Application only** (the new release misbehaves, the schema is compatible):
   `IMAGE_TAG=<previous> $C up -d`. The previous images are still on the host; if they have
   been pruned, check out the previous commit and build with that tag first. `migrate` runs
   again and finds nothing to do.
2. **A migration has to be undone.** Prisma has no down-migrations. Either ship a new forward
   migration that reverses the change, or restore the pre-deploy backup (section 9) and
   redeploy the previous tag — accepting the loss of everything written since that backup.
   This is why section 5 takes a backup before every update.
3. **Configuration mistake.** Fix `.env.staging`, then `$C up -d`.

After any rollback, run the checks in section 10.

## 14. Never in production

Staging conveniences that must not be carried into a production configuration. The API
enforces the first five itself and refuses to start (`apps/api/src/config/env.ts`); the rest
are procedure. Production deployment is not authorised in any case; this list is here so that
nobody copies a staging file.

| Never | Why |
|---|---|
| `PAYMENT_SIMULATOR=true` | lets anyone "pay" on a test page without a bank (refused when `NODE_ENV=production`) |
| `EMAIL_DRIVER=log` | no email is sent; codes and links sit readable in the database (refused) |
| `SMS_DRIVER=log` | no SMS is sent (refused) |
| `RATE_LIMIT_DISABLED=true` | removes brute-force and abuse limits (refused) |
| `LOG_REQUEST_BODIES=true` | writes request bodies, redacted but still personal data, into the logs (refused) |
| Running the seed | synthetic suppliers, prices and content; it refuses under `NODE_ENV=production`, and the load-test accounts it can create share one password |
| `NODE_ENV=staging`, `development` or anything but `production` | `production` is what switches the five refusals on. `development` additionally serves the API documentation and human-readable logs |
| `STORAGE_DRIVER=local` on more than one host, or without a backup of the volume | not refused by the API; uploads would live on one machine's disk and are not in the database dump |
| `S3_SERVER_SIDE_ENCRYPTION=none`, or an `http://` S3 endpoint | unencrypted storage of identity documents (the `http` endpoint is refused on staging and production) |
| A web image built without `NODE_ENV=production` | the page CSP would allow `unsafe-eval` and websockets, and HSTS would not be sent |
| Test or CI secrets (the values in `e2e/support/env.ts` and `apps/api/test/env.ts`) | they are public in the repository |
| ConnectIPS UAT URL or UAT key | sandbox credentials |
| Staging secrets (`JWT_ACCESS_SECRET`, `DATA_ENCRYPTION_KEY`, database passwords) | every environment gets its own |
| `STAGING_TLS=internal` | not a publicly trusted certificate |
| The load scripts in `load/` | they need rate limiting off and create bookings |
| This compose file as it stands | single host, database in a container beside the application, local-disk file storage |

## 15. Load scripts

`load/search.mjs` and `load/hold-contention.mjs` are plain Node scripts (no dependencies) that
take a base URL and print one JSON report with p50/p95/p99 and error counts. They need an
instance started with `RATE_LIMIT_DISABLED=true` (the normal limit is 300 requests a minute
per client, 10 a minute for sign-in), so they are for a dedicated local or throwaway instance,
not the shared staging stack. Usage is at the top of each file. The contention script needs
verified customers, created by the seed with `SEED_LOAD_USERS` and `SEED_LOAD_PASSWORD`.

## 16. Still needed from the owner

| Item | Needed for |
|---|---|
| Approval to deploy to staging | everything below |
| Staging host (Linux, Docker) and who administers it | first deploy |
| Domain name and DNS record | TLS, `WEB_ORIGIN` |
| Networks (office / VPN ranges) allowed to reach staging; whether basic auth stays on | `STAGING_ALLOW_CIDRS` |
| Off-host backup location and who may read backups | section 8 |
| SMTP credentials and sender address | real email; until then codes are only in the database |
| SMS provider URL, token and sender id | phone verification and SMS notices |
| ConnectIPS UAT merchant id, app id, app name, app password and `.pfx` | online payment against the sandbox |
| Google OAuth client id for the staging domain | Google sign-in |
| Object-storage bucket, region and keys (or a decision to stay on the local volume) | the S3 driver exists but has never run against a bucket; with local storage the volume needs its own backup |
| Error-monitoring DSN, log retention expectations | observability |
| Name and email of the first administrator | seed |
| Real support phone and email | pages and notifications |
| GitHub: an environment named `staging` with required reviewers, and its secrets | `deploy-staging.yml` |
| A Docker host (even a temporary one) | the images have never been built; this can be done before any staging decision |
| Decision on a separate database owner role for migrations | closing SF-42 (audit trigger) |
| Performance targets | the "performance targets met" release gate cannot be judged without them |
