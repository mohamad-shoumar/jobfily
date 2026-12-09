import { expect, type Page, test } from '@playwright/test';
import { checkedValues, jobs, onboard, signIn } from './app.js';
import { webUrl } from './mail.js';

// The list comes first: on a phone, once there are jobs, the filters live in a drawer behind a
// "Filters" button that says how many are set; a wide screen shows them beside the list. The public shortlist starts with the filters on the page,
// since there is nothing to show before the first search.

test.use({ viewport: { width: 360, height: 740 } });

const filtersButton = (page: Page) => page.getByRole('button', { name: /^Filters/ });
const drawer = (page: Page) => page.getByRole('dialog', { name: 'Filters' });
const filters = (page: Page) => page.getByRole('form', { name: 'Filters' });

/** Whether the element starts inside the first screen, with the page not scrolled. */
async function onFirstScreen(page: Page, top: () => Promise<number>): Promise<boolean> {
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  return (await top()) < page.viewportSize()!.height;
}

test('your shortlist at 360 px: the first job shows on the first screen, the filters open in a drawer, save, and a refused save keeps the drawer open', async ({
  page,
}) => {
  await signIn(page, `e2e-phone-filters-${Date.now()}@example.com`);
  await onboard(page);
  await expect(jobs(page)).toHaveCount(20);
  await page.evaluate(() => window.scrollTo(0, 0));

  await expect(filters(page)).toBeHidden();
  const button = filtersButton(page);
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(button).toHaveAttribute('aria-haspopup', 'dialog');
  // Onboarding saved the starting roles.
  await expect(button).toHaveAccessibleName('Filters, 1 set');
  const first = jobs(page).first();
  await expect(first).toBeVisible();
  expect(
    await onFirstScreen(page, async () => (await first.boundingBox())!.y),
    'the first job starts on the first screen',
  ).toBe(true);

  // Opened from the keyboard.
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(drawer(page)).toBeVisible();
  await expect(filters(page)).toBeVisible();

  // A save the api refuses keeps the drawer open, with the reason in it.
  const roles = filters(page).getByRole('group', { name: 'Roles' });
  for (const value of await checkedValues(roles))
    await roles.locator(`input[value="${value}"]`).uncheck();
  await filters(page).getByRole('button', { name: 'Save filters' }).click();
  await expect(drawer(page).getByRole('alert')).toHaveText('Pick at least one role.');
  await expect(filters(page)).toBeVisible();
  await filters(page).getByRole('checkbox', { name: 'Software engineer' }).check();

  await filters(page).getByRole('checkbox', { name: 'Remote', exact: true }).check();
  await filters(page).getByRole('button', { name: 'Save filters' }).focus();
  await page.keyboard.press('Enter');
  // Saving closes the drawer, with the new count, and shows the jobs; the keyboard's focus goes
  // back to the Filters button instead of the top of the page.
  await expect(drawer(page)).toBeHidden();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(button).toBeFocused();
  await expect(button).toHaveAccessibleName('Filters, 2 set');
  await expect(jobs(page).first()).toBeVisible();

  await page.reload();
  await expect(filtersButton(page)).toHaveAccessibleName('Filters, 2 set');
  await filtersButton(page).click();
  await expect(filters(page).getByRole('checkbox', { name: 'Remote', exact: true })).toBeChecked();
  await expect(filters(page).getByRole('checkbox', { name: 'Software engineer' })).toBeChecked();

  // Escape closes it without saving.
  await page.keyboard.press('Escape');
  await expect(drawer(page)).toBeHidden();
  await expect(filtersButton(page)).toBeFocused();
});

test('the public shortlist at 360 px starts with its filters on the page, and puts them behind a button once you search', async ({
  page,
}) => {
  await page.goto(`${webUrl()}/shortlist`);
  await expect(filters(page)).toBeVisible();
  await expect(filtersButton(page)).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Software engineer' }).check();
  await page.getByRole('button', { name: 'Search' }).click();

  await expect(jobs(page)).toHaveCount(20);
  const button = filtersButton(page);
  await expect(button).toHaveAccessibleName('Filters, 1 set');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(filters(page)).toBeHidden();
  await expect(button).toBeFocused();
  await page.evaluate(() => window.scrollTo(0, 0));
  const first = jobs(page).first();
  expect(await onFirstScreen(page, async () => (await first.boundingBox())!.y)).toBe(true);
});

test('on a wide screen the filters sit beside the list, with no Filters button, and a new search there updates it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`${webUrl()}/shortlist`);
  await page.getByRole('checkbox', { name: 'Software engineer' }).check();
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(jobs(page)).toHaveCount(20);

  await expect(filtersButton(page)).toBeHidden();
  const beside = page
    .getByRole('region', { name: 'Filters' })
    .getByRole('form', { name: 'Filters' });
  await expect(beside).toBeVisible();
  await expect(beside.getByRole('checkbox', { name: 'Software engineer' })).toBeChecked();
  await beside.getByRole('combobox', { name: 'Listed within' }).selectOption('365');
  await beside.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('status', { name: 'Shortlist results' })).toContainText(
    'listed in the last 365 days',
  );
  await expect(jobs(page).first()).toBeVisible();
});

test('at 360 px a search the api refuses keeps the filters open, to fix', async ({ page }) => {
  await page.goto(`${webUrl()}/shortlist`);
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('alert')).toHaveText('Pick at least one role.');
  await expect(filters(page)).toBeVisible();
});
