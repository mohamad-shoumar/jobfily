import { expect, type Page, test } from '@playwright/test';
import { header, hideFirst, jobs, onboard, openFilters, signIn } from './app.js';

// A new made-up user signs in by email link, says what they are looking for, and works through the
// shortlist the global setup's made-up catalog gives them (pnpm seed-catalog --jobs 400).

const links = async (page: Page) =>
  Promise.all((await jobs(page).getByRole('link').all()).map((a) => a.getAttribute('href')));

test('sign in by email, onboard, see the shortlist, hide a job, reload: still hidden; log out', async ({
  page,
}) => {
  await signIn(page, `e2e-onboard-${Date.now()}@example.com`);
  await onboard(page);
  await expect(jobs(page)).toHaveCount(20);
  await expect(page.getByRole('status', { name: 'Shortlist results' })).toContainText(
    'listed in the last 30 days',
  );
  await expect(jobs(page).first().getByLabel('Your skills it names')).toContainText(
    /python|postgresql/,
  );

  const { href: hidden } = await hideFirst(page);
  await expect(jobs(page)).toHaveCount(19);
  expect(await links(page)).not.toContain(hidden);

  // A user with saved filters goes straight to the shortlist; the hidden job stays gone.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your shortlist' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Onboarding' })).toHaveCount(0);
  await expect(jobs(page)).toHaveCount(20);
  expect(await links(page)).not.toContain(hidden);
  // The search sentence and the filters drawer show the saved filters.
  await expect(page.getByLabel('Your search')).toContainText('Software engineer jobs');
  await expect(page.getByLabel('Your search')).toContainText('python or postgresql come first');
  const filters = await openFilters(page);
  await expect(filters.getByRole('checkbox', { name: 'Software engineer' })).toBeChecked();
  await expect(filters.getByLabel('Your skills', { exact: true })).toHaveValue(
    'python, postgresql',
  );
  await page.keyboard.press('Escape');
  await expect(filters).toBeHidden();

  await header(page).getByRole('link', { name: 'Account' }).click();
  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your shortlist' })).toHaveCount(0);
});

test('Undo shows a hidden job again, and onboarding asks for a role first', async ({ page }) => {
  await signIn(page, `e2e-undo-${Date.now()}@example.com`);
  const onboarding = page.getByRole('region', { name: 'Onboarding' });
  await onboarding.getByRole('button', { name: 'Show my shortlist' }).click();
  await expect(onboarding.getByRole('alert')).toHaveText('Pick at least one role.');
  await onboard(page);

  const { href: hidden } = await hideFirst(page);
  expect(await links(page)).not.toContain(hidden);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('status', { name: 'Hidden' })).toHaveCount(0);
  await expect.poll(async () => (await links(page))[0]).toBe(hidden);
});

test('when the api cannot answer for the saved filters, it says so and never shows onboarding over them', async ({
  page,
}) => {
  await signIn(page, `e2e-down-${Date.now()}@example.com`);
  await onboard(page);
  await page.route('**/api/me/filters', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ status: 500 }) : route.continue(),
  );
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Could not load your saved filters');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Onboarding' })).toHaveCount(0);
});
