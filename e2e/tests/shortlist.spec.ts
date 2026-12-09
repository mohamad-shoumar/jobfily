import { expect, type Page, test } from '@playwright/test';

// The global setup seeds a small made-up catalog (pnpm seed-catalog --jobs 400): the shortlist's
// rules are tested on real postings in the api's integration tests; this drives the whole app.

function webUrl(): string {
  const url = process.env.E2E_WEB_URL;
  if (!url) throw new Error('E2E_WEB_URL is not set; the global setup did not run');
  return url;
}

async function openShortlist(page: Page) {
  await page.goto(`${webUrl()}/shortlist`);
  await expect(page.getByRole('heading', { name: 'Shortlist', level: 1 })).toBeVisible();
}

const jobs = (page: Page) => page.getByRole('list', { name: 'Jobs' }).getByRole('article');

test('searching with no role shows the refusal the api gives (data rule 8)', async ({ page }) => {
  await openShortlist(page);
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('alert')).toHaveText('Pick at least one role.');
  await expect(jobs(page)).toHaveCount(0);
});

test('a role search lists ranked jobs with the day listed and posting links; More jobs adds the next page once', async ({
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
  await expect(first).toContainText(/Listed \d{1,2} [A-Z][a-z]{2} \d{4}/);
  // No reasons line: the role you searched for is not repeated on every row.
  await expect(first.getByRole('list', { name: 'Reasons' })).toHaveCount(0);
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

test('a junior search keeps jobs whose level is not stated, and none of a higher level', async ({
  page,
}) => {
  await openShortlist(page);
  await page.getByRole('checkbox', { name: 'Software engineer' }).check();
  await page.getByRole('checkbox', { name: /^Entry/ }).check();
  await page.getByRole('combobox', { name: 'Listed within' }).selectOption('365');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('status', { name: 'Shortlist results' })).toContainText(
    'listed in the last 365 days',
  );
  await expect(jobs(page).first()).toBeVisible();
  const rows = await jobs(page).count();
  const levels = await jobs(page).locator('.job-level').allTextContents();
  // The levels shown are read below, so the check can fail.
  expect(levels.length).toBeGreaterThan(0);
  for (const text of levels) expect(text).not.toMatch(/Mid|Senior|Staff/);
  // Some rows state no level at all: they are kept, never dropped.
  expect(levels.length).toBeLessThan(rows);
});

test("a job's title opens it in a drawer: its facts, the posting's link, and Next job", async ({
  page,
}) => {
  await openShortlist(page);
  await page.getByRole('checkbox', { name: 'Software engineer' }).check();
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(jobs(page)).toHaveCount(20);

  const first = jobs(page).nth(0);
  const second = jobs(page).nth(1);
  const firstTitle = (await first.getByRole('heading').textContent())!.trim();
  const secondTitle = (await second.getByRole('heading').textContent())!.trim();
  const href = await first.getByRole('link').getAttribute('href');

  await first.getByRole('button', { name: firstTitle, exact: true }).click();
  const drawer = page.getByRole('dialog', { name: firstTitle, exact: true });
  await expect(drawer).toBeVisible();
  await expect(drawer).not.toContainText('Why it is on your list');
  await expect(drawer).not.toContainText('does not state');
  await expect(drawer.getByRole('definition').first()).toHaveText('Software engineer');
  await expect(drawer.getByRole('link', { name: /Open the posting/ })).toHaveAttribute(
    'href',
    href!,
  );
  // Signed out there is nothing to hide.
  await expect(drawer.getByRole('button', { name: 'Not for me' })).toHaveCount(0);

  await drawer.getByRole('button', { name: 'Next job' }).click();
  await expect(page.getByRole('dialog', { name: secondTitle, exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
