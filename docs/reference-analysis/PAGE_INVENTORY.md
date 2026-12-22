# Page Inventory — reservenepal.com

All entries Confirmed at 1200px width unless marked otherwise.

## Header (every page)

Logo · phone number button · currency selector (NPR) · flag control · signed out: "Sign in",
"Register" · signed in: notification bell and an avatar with initials. A hamburger icon is
present in the markup (small-screen behaviour not investigated).

Avatar menu: My Profile, My Bookings, Change Password, Logout.

## Footer (every page)

Logo and one-line vision statement · card-scheme badge · **Socials**: Instagram, Facebook,
Tiktok, X · **About**: About us, How it works, FAQ's, Blogs (marketing domain) · copyright ·
Privacy Policy · Terms and Conditions.

## Home `/`

1. Hero: headline, sub-headline, vehicle image on a blue patterned background.
2. Search card overlapping the hero. Tabs **Trips** / **Tours**.
   - Trips chips: One Way, Round Trip, Self Drive, Multi City.
   - Tours chips: Packages, Tour Packages, By The Hour.
   - Fields change per chip (see BOOKING_WORKFLOWS.md). Button "Search Vehicle"
     ("Search Tours" for Tour Packages).
3. "Hot Deals – Limited Offers": carousel of deal cards, "Explore Deals" → `/hot-deals`.
4. "By the Hour (Inside City)": city selector and a carousel of vehicle classes
   (Car/SUV, Scorpio, Hiace, Mini-Bus, Bus) with fuel letter, year, seat range, "Search Now".
5. "Download mobile app" block with QR code.
6. Newsletter banner: email input, "Subscribe".

## Results `/trips/list`, `/tours/list`

- Summary bar: service type, from → to (or package / hourly plan), date and time, return
  date, vehicle type; "Change".
- Left column: **Engine** (Petrol, Diesel, Electric) · **Sort by year** (Newest First,
  Oldest First) · **Price** (Low to High, High to Low). A "Filter" button exists for small
  screens.
- Vehicle card: name, vehicle type, image, supplier logo, badges ("Fuel", "Driver", or
  "Self Drive"), engine, year, seats, price, struck-through original price when discounted,
  "View Info", "Select".
- 1–4 results per search; no pagination seen.

## Vehicle information dialog

- Header: service type, route or package, date/time, badges, price, "Select".
- Tab **Vehicle Information**: image gallery (4 images), name, engine, gear, seats,
  manufacture date.
- Tab **Cost Breakdown**: Transport Cost, Pickup/Dropoff Charge, Discount, Total Price.
- Tab **Inclusion/Exclusion**: fixed lists (see PRICING_RULES.md).
- There is no separate vehicle detail page and no reviews or ratings.

## Hot deals `/hot-deals`

Filters: pickup location, destination location, pickup date; engine; year and price sorts.
"Popular Routes" chips with counts ("Kathmandu → Pokhara (4)", "+ 1 more routes").
Deal card: "Hot Deals" badge, vehicle, from → to, Available From / Available Upto
(date | time), engine, seats, price, "Limited time offer", "Select".

## Auth dialogs

- **Sign in**: email, password (visibility toggle), "Forgot Password?", "Sign in",
  "Sign In with Google", "Sign In With OTP", link to Sign Up.
- **Sign in with OTP**: toggle Email Address / Phone Number, one input, "Continue",
  "Sign In with Password", Google.
- **Sign up**: full name, email, password, consent text linking Terms and Privacy,
  "Sign up", Google, link to Sign in.
- Forgot-password screen: not opened (Unknown).

## Checkout `/trips/checkout/:id`

Left: Contact Information (full name, phone with country code, email) · Pickup and drop-off
point (two inputs) · Payment Method (Cash, Pay By Card, Connect IPS) · Confirmation
(marketing-email checkbox, "Book Now") · "All your data are safe" note.

Right: "Vehicle Reserved — Complete booking within time limit" with countdown · Booking
Summary (date, from and time, to and ETA, vehicle) · Transport Cost, Pickup/Dropoff Charge,
Discount · Promo code input ("e.g. RES-12343") and "Apply" · Total Price.

## Account

Side navigation: Notifications, My Profile, My Bookings, Change Password, Logout.

| Page | Content |
|---|---|
| `/profile` | "Personal Information": Full Name, Email Address, Mobile Number |
| `/bookings` | "My Bookings", switch "Show cancelled trips", empty state "No bookings found." |
| `/notifications` | "All Notifications", "Unread (0)", empty state |
| `/change-password` | One password field and "Set Password" (account created through Google) |

Booking detail, cancellation and invoice screens: Unknown (the account had no bookings).

## Information pages

- `/how-it-works`: seven numbered steps (choose service, enter details, select vehicle,
  review pricing, confirm, enjoy, payment and cancellation), closing call to action.
- `/terms-and-conditions`: long-form terms, last updated 2026-04-04.
- `/privacy-policy`: exists; text not read.
