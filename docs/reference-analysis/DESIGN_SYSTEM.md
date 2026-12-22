# Design System — observed on reservenepal.com

Computed styles read at a 1200px viewport (Confirmed). We reproduce the layout patterns and
interaction behaviour with our own name, logo, copy and imagery.

## Typography

- Family: Plus Jakarta Sans (variable, 200–800), system sans-serif fallback. The typeface is
  under the SIL Open Font License.
- Body 16px / 400. Hero heading 40px / 700, white. Buttons 12–16px / 600–700.
- Filter group labels: small, uppercase, letter-spaced, muted.

## Colour

| Role | Value |
|---|---|
| Text | `#1A202C` |
| Muted text | `#90A3BF` |
| Secondary text | `#596780` |
| Page background | `#F6F7F9` |
| Surface | `#FFFFFF` |
| Primary | `rgb(38, 75, 200)` |
| Primary tint (chips, summary bar) | `#D6E4FD` |
| Border / divider | `#C3D4E9` |
| Danger / hot-deal accent | `rgb(219, 39, 25)` |
| Inclusion badge "Fuel" | light green chip |
| Inclusion badge "Driver" | light blue chip |

## Shape and spacing

- Buttons: 4px radius by default; 13px × 16–24px padding. Hero search button is a 50px pill.
- Trips / Tours tabs: 10px radius, 13px × 24px padding; active is primary with white text.
- Service chips: pill-shaped, primary when active, tint when inactive.
- Cards: white, small radius, soft or no shadow, generous internal padding.
- Inputs: filled light-grey background, no visible border, leading icon.
- Header: white, about 52px side padding. Footer: white, 80px top and 60px side padding.

## Layout patterns

- Hero: blue chevron-patterned band with a centred vehicle image; the search card overlaps
  its lower edge.
- Search card: chips row, then a two-column grid (pickup | destination, pickup date/time |
  return date/time), vehicle type full width, centred pill button hanging off the bottom.
- Carousels: four cards across with a round "next" arrow at the right edge.
- Results: summary bar under the header; fixed filter column on the left; card grid right.
- Checkout: two columns, form sections left, hold banner and summary right.
- Account: left navigation list, content panel right.
- Newsletter banner: full-width blue rounded panel with image left, form right.

## Components seen

Buttons (contained, outlined, text) · tabs · chips · autocomplete with name + district rows ·
select · calendar popover · time list popover · checkbox · radio cards (payment methods) ·
switch · modal dialog with tabs · image gallery · countdown banner · empty states ·
avatar menu.

## States

- Validation messages appear under the field in red ("… is required").
- Disabled inputs are greyed with "N/A" or "No Destination".
- Empty states are a single line of text ("No bookings found.").
- Loading and error states: not specifically observed.

## Not investigated

Tablet and mobile layouts. Only the presence of a hamburger icon and a "Filter" button was
noted. Responsive behaviour in our build is our own design and is verified against our own
breakpoints (390 / 768 / 1280 px).
