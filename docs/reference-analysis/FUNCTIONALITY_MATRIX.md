# Functionality Matrix

Classification of what the reference actually supports, and what we do about it.

- **Verified** — exercised in the UI.
- **Partially verified** — some of it seen (a form, a statement), the rest not.
- **Not publicly accessible** — likely exists but could not be seen.
- **Not supported** — looked for and not present.
- **Proposed functionality** — our own design, with no counterpart observed.

Those five words describe the **reference** (the Classification and Evidence columns), and
have not been changed since the investigation.

The last column describes **our implementation** as of 2026-12-22 (commit `fe97c60`) and uses
the backlog's words: **Verified** (automated tests named in IMPLEMENTATION_BACKLOG.md ran and
passed locally and in GitHub CI; never on staging), **Implemented** (built, no passing test to
name), **Blocked** (needs something from the owner), **Not built**. The backlog row is given
in brackets.

## The twelve booking types

| # | Booking type | Classification | Evidence | Our implementation (2026-12-22) |
|---|---|---|---|---|
| 1 | Self-drive rental | Verified | Search, results and price seen; checkout for this service not opened | Verified: search, per-day price, booking refused without an approved licence (CAT-04, BKG-13) |
| 2 | Chauffeur-driven rental | Verified | Every non-self-drive result carries a "Driver" badge | Verified: the default for trips, packages, hourly and hot deals; staff assign a driver (CAT-03, ADM-05) |
| 3 | One-way booking | Verified | Search → results → vehicle info → checkout screen | Verified, through to payment and cancellation (CAT-03, BKG-01 to BKG-10) |
| 4 | Round-trip booking | Partially verified | Form seen with return date/time; search not run | Verified (CAT-03, BKG-05) |
| 5 | Airport pickup | Partially verified | Airports are selectable locations; described on How it works; no dedicated flow or flight-number field seen | Verified as a location type with its own pickup charge (CAT-01, CAT-03). The optional flight number is Implemented: it is shown at every checkout, not only for airports, and no test sends one (BKG-06) |
| 6 | Airport drop-off | Partially verified | As above | As above |
| 7 | Hourly rental | Verified | Tours › By The Hour: 4h/40km and 8h/80km plans | Verified (CAT-06) |
| 8 | Daily rental | Partially verified | Self-drive priced over days; per-day pricing for long rentals is stated, not seen | Verified: self-drive per day; chauffeur round trips beyond the lump-sum limit per day (BKG-05) |
| 9 | Tour packages | Verified (vehicle-based) / Partially verified (per person) | Packages flow exercised; per-person "Tour Packages" form seen with an empty city list | Vehicle-based packages Verified (CAT-05). Per-person tours Not built; awaiting the owner (G-1) |
| 10 | Shared vehicle booking | Not supported | Not present anywhere on the site | Not built |
| 11 | Individual seat selection | Not supported | Not present | Not built |
| 12 | Hotel pickup and drop-off | Partially verified | Hotels are selectable locations; free-text pickup/drop-off points at checkout | Verified: hotels as a location type, pickup and drop-off points captured at checkout (CAT-01, BKG-06) |

## Other customer functionality

| Function | Classification | Our implementation (2026-12-22) |
|---|---|---|
| Location autocomplete (city, airport, hotel, landmark) | Verified | Verified (CAT-01) |
| Vehicle type selection (five classes) | Verified | Verified; the classes are data that staff manage (CAT-02, ADM-13) |
| Results filters (engine) and sorts (year, price) | Verified | Verified (CAT-07) |
| Vehicle information dialog (gallery, specs, cost breakdown, inclusions) | Verified | Verified for layout and automated accessibility; tab contents not asserted one by one (CAT-08) |
| Supplier logo on vehicle cards | Verified | Implemented: staff can upload a logo (tested through the API, ADM-03); its display on cards is not traced to a test, and the seed data has no logos |
| Hot deals (home carousel and listing) | Verified (listing) / Partially verified (booking) | Verified, including booking a deal (CAT-09) |
| Multi-city trips | Not supported ("Coming Soon") | Implemented: a contact prompt only; no test (CAT-11) |
| Timed vehicle hold at checkout | Verified | Verified (BKG-01, BKG-03) |
| Checkout: contact, pickup/drop-off points, payment method, marketing consent | Verified (screen) / Not publicly accessible (submission) | Verified (BKG-06) |
| Promo code | Partially verified (input seen) | Verified (BKG-07) |
| Payment by cash, card, ConnectIPS | Partially verified (options seen) | Cash Verified (PAY-06). ConnectIPS Blocked: built and tested against our own simulator only; needs UAT credentials (PAY-03). Card Not built and not offered (PAY-01, G-5) |
| Advance versus full payment | Partially verified (terms only) | Verified; 20% by default, configurable (PAY-02, G-4) |
| Email + password sign-in and sign-up | Partially verified (forms seen) | Verified (AUTH-01 to AUTH-03) |
| One-time-code sign-in by email or phone | Partially verified (form seen) | Verified with messages captured in the database; delivery by a real email or SMS provider Blocked (AUTH-04, CUS-02) |
| Google sign-in | Verified (the owner signed in this way) | Blocked: built, tested with a stand-in for Google only; needs an OAuth client id (AUTH-05) |
| Forgot password | Partially verified (link seen) | Verified (AUTH-06) |
| Profile, bookings list, notifications, change/set password | Verified | Profile and bookings list Verified (AUTH-11, BKG-14). Change or set password Verified through the API; its screen has no browser test (AUTH-07). Notifications Implemented: no test operates the routes or the screen (CUS-01) |
| Booking detail and cancellation | Not publicly accessible | Verified, built from the stated policy (BKG-10, BKG-14) |
| Refunds | Partially verified (terms only) | Verified as request, approval and recorded settlement; the money itself is sent by hand (PAY-07) |
| Driver details shared before the trip | Partially verified (stated) | Verified: name and phone appear on the booking once it is confirmed (BKG-14, ADM-05) |
| Identity / licence verification | Partially verified (terms only) | Verified: document upload and staff review (CUS-04, ADM-21) |
| Newsletter subscription | Partially verified (form seen) | Verified: collects addresses; nothing sends a newsletter (CUS-03) |
| Currency selector | Partially verified (NPR only seen) | Not built: NPR only, no selector |
| Language control | Partially verified (control seen) | Not built: English only, no control |
| How it works, Terms, Privacy | Verified | Verified as editable content pages with our own text, which the owner has not reviewed (CUS-06) |
| About, FAQ, Blog | Not publicly accessible on this domain (separate marketing site) | About and FAQ Verified as content pages (CUS-06); no blog |
| Reviews and ratings | Not supported | Not built |
| Support tickets / contact form | Not supported (phone and email only) | Not built; a contact page shows the support phone and email from settings |
| Mobile apps | Verified as links | Out of scope |

## Operations

| Function | Classification | Our implementation (2026-12-22) |
|---|---|---|
| Admin dashboard and back office | Not publicly accessible | Built. API Verified for every route and role (ADM-01 to ADM-24). Screens Verified for sign-in, bookings, fleet, finance, verification, promotions, settings, content pages, users, reports and audit; the six catalogue screens, suppliers, FAQs, newsletter and vehicle paperwork are Implemented without a browser test (UI-01 to UI-10) |
| Supplier / merchant portal | Not publicly accessible | Out of scope; suppliers are admin-managed records. Open owner decision whether to add supplier logins |
| Driver application | Not publicly accessible | Out of scope; drivers are admin-managed records |
