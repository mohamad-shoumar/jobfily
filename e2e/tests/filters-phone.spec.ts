import { expect, type Page, test } from '@playwright/test';
import { jobs, onboard, signIn } from './app.js';
import { webUrl } from './mail.js';

// On a phone the filters would fill the first screen before any job, so below the layout's
// breakpoint they fold behind a "Filters" button that says how many are set and opens them in place.

test.use({ viewport: { width: 360, height: 740 } });

const filtersButton = (page: Page) => page.getByRole('button', { name: /^Filters/ });
const filters = (page: Page) => page.getByRole('form', { name: 'Filters' });

/** Whether the element starts inside the first screen, with the page not scrolled. */
async function onFirstScreen(page: Page, top: () => Promise<number>): Promise<boolean> {
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  return (await top()) < page.viewportSize()!.height;
}

test('your shortlist at 360 px: the first job shows on the first screen, the filters fold behind a button, and they still save', async ({
  page,
}) => {
  await signIn(page, `e2e-phone-filters-${Date.now()}@example.com`);
  await onboard(page);
  await expect(jobs(page)).toHaveCount(20);
  await page.evaluate(() => window.scrollTo(0, 0));

  await expect(filters(page)).toBeHidden();
  const button = filtersButton(page);
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  // Onboarding saved a role and skills.
  await expect(button).toHaveAccessibleName('Filters, 2 set');
  const first = jobs(page).first();
  await expect(first).toBeVisible();
  expect(
    await onFirstScreen(page, async () => (await first.boundingBox())!.y),
    'the first job starts on the first screen',
  ).toBe(true);

  // Opened from the keyboard, in place.
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(filters(page)).toBeVisible();
  await expect(button).toHaveAttribute('aria-controls', (await filters(page).getAttribute('id'))!);

  await filters(page).getByRole('checkbox', { name: 'Remote', exact: true }).check();
  await filters(page).getByRole('button', { name: 'Save filters' }).focus();
  await page.keyboard.press('Enter');
  // Saving folds them again, with the new count, and shows the jobs; the keyboard's focus goes back
  // to the Filters button instead of the top of the page.
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(button).toBeFocused();
  await expect(button).toHaveAccessibleName('Filters, 3 set');
  await expect(jobs(page).first()).toBeVisible();

  await page.reload();
  await expect(filtersButton(page)).toHaveAccessibleName('Filters, 3 set');
  await filtersButton(page).click();
  await expect(filters(page).getByRole('checkbox', { name: 'Remote', exact: true })).toBeChecked();
  await expect(filters(page).getByRole('checkbox', { name: 'Software engineer' })).toBeChecked();

  // Closed again with the same button.
  await filtersButton(page).click();
  await expect(filters(page)).toBeHidden();
});

test('the public shortlist at 360 px opens with its filters, and folds them once you search', async ({
  page,
}) => {
  await page.goto(`${webUrl()}/shortlist`);
  const button = filtersButton(page);
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(button).toHaveAccessibleName('Filters, none set');
  await page.getByRole('checkbox', { name: 'Software engineer' }).check();
  await expect(button).toHaveAccessibleName('Filters, 1 set');
  await page.getByRole('button', { name: 'Search' }).click();

  await expect(jobs(page)).toHaveCount(20);
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(filters(page)).toBeHidden();
  await expect(button).toBeFocused();
  const first = jobs(page).first();
  expect(await onFirstScreen(page, async () => (await first.boundingBox())!.y)).toBe(true);
});

test('on a wide screen the filters always show and there is no Filters button', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`${webUrl()}/shortlist`);
  await page.getByRole('checkbox', { name: 'Software engineer' }).check();
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(jobs(page)).toHaveCount(20);
  await expect(filters(page)).toBeVisible();
  await expect(filtersButton(page)).toBeHidden();
});

test('at 360 px a search the api refuses keeps the filters open, to fix', async ({ page }) => {
  await page.goto(`${webUrl()}/shortlist`);
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('alert')).toHaveText('Pick at least one role.');
  await expect(filtersButton(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(filters(page)).toBeVisible();
});
