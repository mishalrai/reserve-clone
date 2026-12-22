# Functionality Matrix

Classification of what the reference actually supports, and what we do about it.

- **Verified** — exercised in the UI.
- **Partially verified** — some of it seen (a form, a statement), the rest not.
- **Not publicly accessible** — likely exists but could not be seen.
- **Not supported** — looked for and not present.
- **Proposed functionality** — our own design, with no counterpart observed.

## The twelve booking types

| # | Booking type | Classification | Evidence | Our build |
|---|---|---|---|---|
| 1 | Self-drive rental | Verified | Search, results and price seen; checkout for this service not opened | Build |
| 2 | Chauffeur-driven rental | Verified | Every non-self-drive result carries a "Driver" badge | Build (default for trips, packages, hourly) |
| 3 | One-way booking | Verified | Search → results → vehicle info → checkout screen | Build |
| 4 | Round-trip booking | Partially verified | Form seen with return date/time; search not run | Build |
| 5 | Airport pickup | Partially verified | Airports are selectable locations; described on How it works; no dedicated flow or flight-number field seen | Build as a location type with an optional flight number at checkout |
| 6 | Airport drop-off | Partially verified | As above | Build as above |
| 7 | Hourly rental | Verified | Tours › By The Hour: 4h/40km and 8h/80km plans | Build |
| 8 | Daily rental | Partially verified | Self-drive priced over days; per-day pricing for long rentals is stated, not seen | Build (self-drive per day; long chauffeur rentals per day) |
| 9 | Tour packages | Verified (vehicle-based) / Partially verified (per person) | Packages flow exercised; per-person "Tour Packages" form seen with an empty city list | Build vehicle-based packages; per-person tours await an owner decision |
| 10 | Shared vehicle booking | Not supported | Not present anywhere on the site | Not built |
| 11 | Individual seat selection | Not supported | Not present | Not built |
| 12 | Hotel pickup and drop-off | Partially verified | Hotels are selectable locations; free-text pickup/drop-off points at checkout | Build as a location type plus pickup/drop-off points |

## Other customer functionality

| Function | Classification | Our build |
|---|---|---|
| Location autocomplete (city, airport, hotel, landmark) | Verified | Build |
| Vehicle type selection (five classes) | Verified | Build |
| Results filters (engine) and sorts (year, price) | Verified | Build |
| Vehicle information dialog (gallery, specs, cost breakdown, inclusions) | Verified | Build |
| Supplier logo on vehicle cards | Verified | Build (admin-managed supplier record) |
| Hot deals (home carousel and listing) | Verified (listing) / Partially verified (booking) | Build |
| Multi-city trips | Not supported ("Coming Soon") | Contact prompt only |
| Timed vehicle hold at checkout | Verified | Build |
| Checkout: contact, pickup/drop-off points, payment method, marketing consent | Verified (screen) / Not publicly accessible (submission) | Build |
| Promo code | Partially verified (input seen) | Build |
| Payment by cash, card, ConnectIPS | Partially verified (options seen) | Cash and ConnectIPS built; card behind an interface |
| Advance versus full payment | Partially verified (terms only) | Build, configurable |
| Email + password sign-in and sign-up | Partially verified (forms seen) | Build |
| One-time-code sign-in by email or phone | Partially verified (form seen) | Build |
| Google sign-in | Verified (the owner signed in this way) | Build |
| Forgot password | Partially verified (link seen) | Build |
| Profile, bookings list, notifications, change/set password | Verified | Build |
| Booking detail and cancellation | Not publicly accessible | Build from the stated policy |
| Refunds | Partially verified (terms only) | Build |
| Driver details shared before the trip | Partially verified (stated) | Build |
| Identity / licence verification | Partially verified (terms only) | Proposed: document upload and admin review |
| Newsletter subscription | Partially verified (form seen) | Build |
| Currency selector | Partially verified (NPR only seen) | NPR only |
| Language control | Partially verified (control seen) | English only |
| How it works, Terms, Privacy | Verified | Build with our own copy |
| About, FAQ, Blog | Not publicly accessible on this domain (separate marketing site) | About and FAQ as content pages; no blog |
| Reviews and ratings | Not supported | Not built |
| Support tickets / contact form | Not supported (phone and email only) | Not built; contact details shown |
| Mobile apps | Verified as links | Out of scope |

## Operations

| Function | Classification | Our build |
|---|---|---|
| Admin dashboard and back office | Not publicly accessible | Proposed: internal admin dashboard |
| Supplier / merchant portal | Not publicly accessible | Out of scope; suppliers are admin-managed records |
| Driver application | Not publicly accessible | Out of scope; drivers are admin-managed records |
