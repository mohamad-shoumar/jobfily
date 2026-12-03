import { expect, type Page, test } from '@playwright/test';

// The global setup seeds a small made-up catalog (pnpm seed-catalog --jobs 400): the shortlist's
// rules are tested on real postings in the api's integration tests; this drives the whole app.

function webUrl(): string {
  const url = process.env.E2E_WEB_URL;
  if (!url) throw new Error('E2E_WEB_URL is not set; the global setup did not run');
  return url;
}

async function openShortlist(page: Page) {
  await page.goto(`${webUrl()}/#/shortlist`);
  await expect(page.getByRole('heading', { name: 'Shortlist' })).toBeVisible();
}

const jobs = (page: Page) => page.getByRole('list', { name: 'Jobs' }).getByRole('article');

test('searching with no role shows the refusal the api gives (data rule 8)', async ({ page }) => {
  await openShortlist(page);
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('alert')).toContainText('pick at least one role');
  await expect(jobs(page)).toHaveCount(0);
});

test('a role search lists ranked jobs with reasons and posting links; More jobs adds the next page once', async ({
  page,
}) => {
  await openShortlist(page);
  await page.getByRole('checkbox', { name: 'Software engineer' }).check();
  await page.getByRole('button', { name: 'Search' }).click();

  await expect(page.getByRole('status', { name: 'Shortlist results' })).toContainText(
    'listed in the last 30 days',
  );
  await expect(jobs(page)).toHaveCount(20);
  const first = jobs(page).first();
  const reasons = first.getByRole('list', { name: 'Reasons' });
  await expect(reasons).toContainText('role: software_engineer');
  await expect(reasons).toContainText(/listed: \d{4}-\d{2}-\d{2}/);
  await expect(first.getByRole('link')).toHaveAttribute('href', /^https:\/\/example\.com\/jobs\//);

  const links = async () =>
    Promise.all((await jobs(page).getByRole('link').all()).map((a) => a.getAttribute('href')));
  const firstPage = await links();
  await page.getByRole('button', { name: 'More jobs' }).click();
  await expect(jobs(page)).not.toHaveCount(20);
  const both = await links();
  expect(both.slice(0, 20)).toEqual(firstPage);
  expect(new Set(both).size).toBe(both.length);
});

test('your skills rank jobs that name them first, and each says which it names', async ({
  page,
}) => {
  await openShortlist(page);
  await page.getByRole('checkbox', { name: 'Software engineer' }).check();
  await page.getByLabel('Your skills').fill('Python, Postgres');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(jobs(page).first().getByLabel('Your skills it names')).toContainText(
    /python|postgresql/,
  );
});

test('a junior search keeps jobs whose level is not stated, and says so', async ({ page }) => {
  await openShortlist(page);
  await page.getByRole('checkbox', { name: 'Software engineer' }).check();
  await page.getByRole('checkbox', { name: /^Entry/ }).check();
  await page.getByRole('combobox', { name: 'Listed within' }).selectOption('365');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('status', { name: 'Shortlist results' })).toContainText(
    'listed in the last 365 days',
  );
  await expect(
    jobs(page).getByLabel('Not stated').filter({ hasText: 'level' }).first(),
  ).toBeVisible();
  for (const text of await jobs(page).getByRole('list', { name: 'Reasons' }).allTextContents()) {
    expect(text).not.toMatch(/level: (mid|senior|staff_plus)/);
  }
});
