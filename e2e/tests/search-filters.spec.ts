import { oneWay, searchUrl } from '../support/api';
import { expect, test } from '../support/fixtures';
import { pickupFor } from '../support/time';

const SLOT = 50;

/**
 * APPLICATION BUG (apps/web/src/components/search/search-results.tsx, `update`): each filter
 * change builds the next address from the search state parsed out of the *current* address.
 * Until the navigation for one change has finished, the address is still the old one, so a second
 * change made in that window is built without the first and overwrites it. A customer who ticks
 * "Electric" and then picks a sort order before the list has refreshed ends up with the sort
 * order only: the engine filter silently disappears (the checkbox un-ticks itself).
 *
 * The test makes the window deterministic by holding the navigation requests until both controls
 * have been used. First seen as an intermittent failure of the mobile filter-drawer test.
 */
test('two filter changes made in quick succession are both kept', async ({ page }, testInfo) => {
  test.fail(true, 'Application bug: the second filter change overwrites the first while its navigation is still in flight');
  await page.goto(searchUrl(await oneWay('Kathmandu', 'Pokhara', pickupFor(testInfo, SLOT))));
  const filters = page.getByTestId('desktop-filters');
  await expect(page.getByTestId('vehicle-card').first()).toBeVisible();

  // Hold the router's own requests (not the API) so the address cannot change yet.
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route(
    (url) => url.pathname === '/search' && url.searchParams.has('_rsc'),
    async (route) => {
      await gate;
      await route.continue();
    },
  );

  await filters.getByTestId('filter-engine-electric').check();
  await filters.getByTestId('sort-price_desc').check();
  release();

  await expect(page).toHaveURL(/sort=price_desc/);
  await expect(page).toHaveURL(/engine=ELECTRIC/, { timeout: 8_000 });
  await expect(filters.getByTestId('filter-engine-electric')).toBeChecked();
  await expect(page.getByTestId('vehicle-card')).toHaveCount(3);
});

test('filter changes made one after the other are both kept, and survive a reload', async ({ page }, testInfo) => {
  await page.goto(searchUrl(await oneWay('Kathmandu', 'Pokhara', pickupFor(testInfo, SLOT))));
  const filters = page.getByTestId('desktop-filters');
  await filters.getByTestId('filter-engine-electric').check();
  await expect(page).toHaveURL(/engine=ELECTRIC/);
  await filters.getByTestId('filter-engine-diesel').check();
  await expect(page).toHaveURL(/engine=ELECTRIC%2CDIESEL/);
  await filters.getByTestId('sort-year_asc').check();
  await expect(page).toHaveURL(/sort=year_asc/);
  await expect(page).toHaveURL(/engine=ELECTRIC%2CDIESEL/);
  const years = async () => (await page.getByTestId('vehicle-card').allInnerTexts()).map((t) => Number(/\b(20\d\d)\b/.exec(t)![1]));
  await expect(page.getByTestId('vehicle-card')).toHaveCount(9);
  expect(await years()).toEqual([...(await years())].sort((a, b) => a - b));
  for (const c of await page.getByTestId('vehicle-card').all()) await expect(c).toContainText(/Electric|Diesel/);

  await page.reload();
  await expect(filters.getByTestId('filter-engine-electric')).toBeChecked();
  await expect(filters.getByTestId('filter-engine-diesel')).toBeChecked();
  await expect(filters.getByTestId('filter-engine-petrol')).not.toBeChecked();
  await expect(filters.getByTestId('sort-year_asc')).toBeChecked();
  await expect(page.getByTestId('vehicle-card')).toHaveCount(9);
});
