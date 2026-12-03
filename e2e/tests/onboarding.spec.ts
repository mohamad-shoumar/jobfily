import { expect, type Page, test } from '@playwright/test';
import { linkFromApiLog, webUrl } from './mail.js';

// A new made-up user signs in by email link, says what they are looking for, and works through the
// shortlist the global setup's made-up catalog gives them (pnpm seed-catalog --jobs 400).

async function signIn(page: Page, email: string) {
  await page.goto(webUrl());
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByRole('status', { name: 'Sign-in' })).toContainText('Check your email');
  await page.goto(await linkFromApiLog(email));
  await expect(page.getByRole('region', { name: 'Account' })).toContainText(email);
}

async function onboard(page: Page) {
  const onboarding = page.getByRole('region', { name: 'Onboarding' });
  await expect(onboarding).toBeVisible();
  await onboarding.getByRole('checkbox', { name: 'Software engineer' }).check();
  await onboarding.getByLabel('Your skills').fill('Python, Postgres');
  await onboarding.getByRole('button', { name: 'Show my shortlist' }).click();
  await expect(page.getByRole('heading', { name: 'Your shortlist' })).toBeVisible();
}

const jobs = (page: Page) => page.getByRole('list', { name: 'Jobs' }).getByRole('article');
const links = async (page: Page) =>
  Promise.all((await jobs(page).getByRole('link').all()).map((a) => a.getAttribute('href')));

async function hideFirst(page: Page): Promise<string> {
  const first = jobs(page).first();
  const href = (await first.getByRole('link').getAttribute('href'))!;
  await first.getByRole('button', { name: 'Not for me' }).click();
  await first.getByRole('combobox', { name: 'Why' }).selectOption({ label: 'Not my stack' });
  await first.getByLabel('Note (optional)').fill('No PHP for me');
  await first.getByRole('button', { name: 'Hide' }).click();
  await expect(page.getByRole('status', { name: 'Hidden' })).toContainText('Hidden:');
  return href;
}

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

  const hidden = await hideFirst(page);
  await expect(jobs(page)).toHaveCount(19);
  expect(await links(page)).not.toContain(hidden);

  // A user with saved filters goes straight to the shortlist; the hidden job stays gone.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your shortlist' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Onboarding' })).toHaveCount(0);
  await expect(jobs(page)).toHaveCount(20);
  expect(await links(page)).not.toContain(hidden);
  // The saved filters fill the form.
  await expect(page.getByRole('checkbox', { name: 'Software engineer' })).toBeChecked();
  await expect(page.getByLabel('Your skills', { exact: true })).toHaveValue('python, postgresql');

  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your shortlist' })).toHaveCount(0);
});

test('Undo shows a hidden job again, and onboarding asks for a role first', async ({ page }) => {
  await signIn(page, `e2e-undo-${Date.now()}@example.com`);
  const onboarding = page.getByRole('region', { name: 'Onboarding' });
  await onboarding.getByRole('button', { name: 'Show my shortlist' }).click();
  await expect(onboarding.getByRole('alert')).toContainText('pick at least one role');
  await onboard(page);

  const hidden = await hideFirst(page);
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
  await expect(page.getByRole('region', { name: 'Onboarding' })).toHaveCount(0);
});
