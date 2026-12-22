# Website Map — reservenepal.com

Investigated 2026-12-22 in a real browser. Evidence labels: **Confirmed** (seen in the
rendered UI or in the site's own published text), **Stated** (claimed by the site's text but
not exercised), **Unknown** (not observable).

How the investigation was done, and its limits:

- Public pages were read without an account. Account pages and the checkout screen were read
  in a customer session the project owner logged into themselves.
- Nothing was submitted on the reference: no bookings, payments, cancellations, profile
  edits, newsletter sign-ups or auth forms.
- Its API was not called directly. It rejects requests that do not come from its own client,
  so only what the rendered UI showed was recorded.
- Selecting a vehicle creates a short server-side hold; one such hold was created while
  reading the checkout screen and left to expire.
- Screenshots are local only, in git-ignored `.playwright-mcp/ref/`.

## Routes (Confirmed)

```
/                                   Home: search widget, hot deals, hourly classes, app, newsletter
├── /hot-deals                      Hot deals listing
├── /trips/list?…                   Results: one-way, round trip, self-drive
├── /tours/list?…                   Results: package, city-by-hour
├── /trips/checkout/:id?key=:uuid   Checkout (signed-in only; created by "Select")
├── /profile                        Account: personal information
├── /bookings                       Account: booking list
├── /notifications                  Account: notifications
├── /change-password                Account: change / set password
├── /how-it-works                   Guide
├── /terms-and-conditions           Terms (includes cancellation and refund rules)
└── /privacy-policy                 Privacy policy (not read)
```

Dialogs rather than routes: sign in, sign in with one-time code, sign up, vehicle information.

## Sitemap file (Confirmed)

`/`, `/terms-and-conditions`, `/privacy-policy`, `/how-it-works`. No listing, vehicle or
account URLs.

## Query strings (Confirmed)

| Flow | Parameters |
|---|---|
| One-way | `serviceType=trips`, `subServiceType=one-way`, `pickupLocationId`, `destinationLocationId`, `pickupDate` (UTC ISO), `vehicleType`, `vehicleTypeName` |
| Self-drive | `serviceType=trips`, `subServiceType=self-drive`, `pickupLocationId`, `pickupDate`, `returnDate`, `vehicleType`, `vehicleTypeName` |
| Package | `serviceType=tours`, `subServiceType=package`, `pickupLocationId`, `package`, `packageName`, `pickupDate`, `vehicleType`, `vehicleTypeName` |
| Hourly | `serviceType=tours`, `subServiceType=city-by-hour`, `pickupLocationId`, `cityByHourId`, `pickupDate`, `vehicleType`, `vehicleTypeName` |

Round trip was not searched; its parameters are Unknown.

## External destinations (Confirmed as links, not followed)

- About us, How it works, FAQ's, Blogs → a separate marketing domain (reserve.com.np).
- App Store and Google Play listings.
- Instagram, Facebook, TikTok, X.

## Platform facts (Confirmed)

| Item | Observation |
|---|---|
| Operator | "Reserve – a product of Everest Pathways Pvt. Ltd.", Bhimsengola, Kathmandu |
| Client | Single-page React app, client-rendered; raw HTML is an empty shell |
| API | Separate host, versioned REST, requires a client-type header |
| Third parties | Google Maps, Google sign-in, Google Analytics, Sentry, Cloudflare |
| Currency | NPR selector in the header (other options not observed) |
| Language | English; a flag control is present (options not observed) |
| Support | Phone in header; support email; office hours 9:00–17:30 |
| robots.txt | Allows general agents; disallows named AI-training crawlers; states `ai-train=no` |

## Not found

No merchant, supplier, driver or admin entry point, sign-up page or documentation.
