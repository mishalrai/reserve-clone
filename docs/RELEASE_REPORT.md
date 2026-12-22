# Release Report

For the owner. Written 2026-12-22 for the code at commit `fe97c60`.

## The short version

**Sawari is not approved for production, and it has not been deployed to staging.** It has not
been deployed anywhere. No container image has been built.

The application itself is built and works on a development machine and in automated checks on
GitHub: a customer can search, reserve, pay through a simulated bank and cancel; staff can run
the fleet, bookings, cash, refunds and the catalogue from an admin dashboard. What is missing
is everything that needs the outside world: a server, a real payment sandbox, real email and
SMS, and the decisions listed at the end. Until those exist, the staging release criteria
cannot be met, and 10 of the 21 release gates remain open (RELEASE_CHECKLIST.md).

## What was built

- **Customer website**: home and search for one-way, round-trip, self-drive, tour-package and
  hourly bookings; results with filters and sorting; vehicle details; hot deals; a timed
  reservation; checkout with promo codes; payment by cash or connectIPS; registration,
  sign-in by password or emailed code, password reset; profile, phone verification, identity
  documents; booking history, booking detail and cancellation with the refund the policy
  allows; notifications; content pages.
- **Booking backend**: the API behind all of that, with availability enforced by the database
  so that one vehicle cannot be booked twice for overlapping times, server-side pricing,
  a booking state machine, cancellation and refund rules, background jobs, and an audit trail.
- **Admin dashboard**: staff sign-in with a mandatory authenticator app; five staff roles;
  bookings (approve, reject, assign driver, start, complete, no-show, cancel with refund);
  cash recording and reconciliation; refunds; customer document review; vehicles, photos,
  fares, availability blocks and vehicle paperwork; suppliers and drivers; locations, routes,
  vehicle categories, hourly plans, tour packages, hot deals; promotions; content; users,
  staff invitations and roles; reports with CSV export; audit log; settings.
- **Supporting work**: 8 database migrations; automated checks on every push; deployment
  files for a single-host staging stack; backup and restore scripts; synthetic seed data;
  this documentation.

Not built, by agreed scope: supplier or driver logins, native apps, shared rides, seat
selection, reviews, support tickets, per-person tours, card payments, multi-city trips
(a contact prompt only).

## What is verified, and how

"Verified" here means: automated tests exist, were run, and passed in the place named.

| What | How | Where it ran |
|---|---|---|
| Business rules: pricing, refunds, booking states | 75 unit tests | GitHub, and locally |
| The API end to end against a real PostgreSQL database, including every admin route for every role, and races for one vehicle, one promo code and one payment | 726 integration tests | GitHub, and locally |
| The website and admin dashboard in a real browser | 175 browser tests passed, none failed (28 skipped by design) | GitHub: Chrome engine, three screen widths, and the two main journeys also on Firefox and Safari's engine |
| The same browser tests against a production build of the website | 175 passed, none failed (24 skipped by design) | One development machine, Chrome engine only |
| Known-vulnerability check of dependencies | Passes at the "high" threshold | GitHub |
| Automated accessibility scan of key customer and admin screens | No serious or critical finding | GitHub |

The backlog has 103 requirement rows: 83 verified in this sense, 13 built but without a
passing test to point to, 7 blocked, none unstarted (IMPLEMENTATION_BACKLOG.md).

## What is not verified

- **Anything on a server.** No staging deployment, no smoke test, no test behind HTTPS or the
  access restrictions written for staging.
- **Real payments.** Every payment test uses a simulator written by this project from
  connectIPS's published format. The bank's sandbox has never been contacted. Differences
  between the simulator and the real gateway are to be expected and will only show up then.
- **Real email and SMS.** No message has ever been sent. Codes and links are read from the
  database in tests.
- **Google sign-in.** Built; never run against Google.
- **Cloud file storage (S3).** Built; never run against a bucket. Files are stored on local
  disk in every test.
- **The container images and the staging stack.** Written and checked for syntax; never built
  or started, because no machine with Docker was available.
- **Performance.** One informal measurement on a laptop (search answered in 7.6 ms at the
  95th percentile with 20 simultaneous users and 32.8 ms with 100; 25 customers racing for one
  vehicle, five times, produced exactly one booking each time). No targets have been set and
  nothing has been measured on realistic hardware or data.
- **Backups on staging.** The restore drill passes locally; it has not run anywhere else.
- **Browsers other than Chrome's engine** beyond the two main journeys; real phones and
  tablets; accessibility by hand or with a screen reader.
- **Security by an outside party.** See below.

## Known defects and gaps

Small, known, not yet fixed:

- Double-clicking "Approve" on a booking in the admin dashboard closes the confirmation
  without acting; a single click works.
- A reservation that has just run out can show as "reserved" to the customer for up to 20
  seconds before it is marked expired. The vehicle is already available to others.
- Vehicle paperwork can be uploaded and reviewed but not deleted, and approving it does not
  affect whether the vehicle is listed.
- Some admin forms answer with a server error instead of a validation message when a required
  field is sent as empty in a particular way (`null`).
- The admin dashboard summary has no customer figures.
- Ten admin screens (the six catalogue and pricing screens, suppliers, FAQs, newsletter,
  vehicle paperwork) were checked by hand but are not operated by any automated browser test.
  The API behind them is tested.
- The customer notifications screen, the account security screen and the multi-city prompt
  have no automated test.
- Refund settlement records a manual bank transfer; the system does not send money back.
- Uploaded files on local disk are not included in the database backup.
- There is no monitoring, alerting or log collection.
- Terms, privacy and other page text were written for this project and need the owner's
  review before any real use.

## Security position

- A security review ran alongside development: every commit was reviewed automatically and
  the test suites include security cases. 50 findings were recorded, 8 of them high. All were
  fixed or mitigated; **none is open at critical or high**.
- Four items carry a stated remainder: a way to pause one sign-in method for a known email
  address for a day (accepted as low); one finance person being able to both approve and
  settle a refund (a decision for the owner); a known weakness in a file-detection library
  that is fenced off rather than upgraded; and an audit-log protection that the database
  owner could remove.
- **There has been no penetration test and no independent security review.** Nothing has been
  security-tested on a deployed system, because none exists. Payment security is verified
  against the simulator only.
- Details, including the full list of what has not been tested: SECURITY_REPORT.md.

## What is blocked, and on whom

Everything below is waiting on the owner. Nothing in this list can be worked around by the
development side.

| Needed | Unblocks |
|---|---|
| A machine with Docker (even a temporary one) | Building and running the images for the first time |
| A staging host, a domain, the networks allowed to reach it, and approval to deploy | Staging deployment, smoke tests, backup and restore on staging |
| connectIPS UAT merchant id, app id, app name, password and signing certificate | Payment sandbox verification |
| SMTP credentials and a sender address; an SMS provider | Real email and SMS |
| A Google OAuth client id for the staging domain | Google sign-in |
| A storage bucket and keys, or a decision to stay on local disk | File storage on staging |
| An off-host location for backups | Backups |
| Performance targets | Judging performance at all |

Decisions also waiting on the owner:

1. Per-person tour packages: build them or not (currently not).
2. The refund for a fully paid booking cancelled between 48 and 24 hours before pickup
   (currently 50%).
3. Pricing at exactly five days (currently per day from five days).
4. The advance payment share (currently 20%).
5. Card payments (currently not offered).
6. Supplier logins: out of scope unless the owner asks for them.
7. Whether one finance person may both approve and settle a refund (currently yes).
8. Whether admins, not only super admins, may suspend other staff (currently only super admins).
9. Whether a penetration test should be commissioned before staging is opened to anyone
   outside an allow-list.

## Statement

On the evidence available on 2026-12-22, Sawari meets 11 of its 21 staging release gates. It
does **not** meet the criteria for a staging release, has **not** been deployed to staging,
and is **not** approved for production. The next step that would change this is access to a
Docker host and the connectIPS sandbox credentials.
