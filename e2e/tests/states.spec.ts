import { expect, test } from '@playwright/test';
import { jobs, signIn } from './app.js';
import { webUrl } from './mail.js';

// Empty, error and waiting states. The empty list is a real query on the seeded catalog; the api
// being down and the sign-in limit are played by the browser (page.route), since stopping the
// shared api or using up the shared per-IP limit would break the other tests.

test('no jobs match: the shortlist says so and names the filters to loosen', async ({ page }) => {
  await page.goto(`${webUrl()}/shortlist`);
  await page.getByRole('checkbox', { name: 'Engineering manager' }).check();
  await page.getByRole('checkbox', { name: /^Entry/ }).check();
  await page.getByLabel('Countries').fill('JP');
  await page.getByRole('checkbox', { name: 'On-site' }).check();
  await page.getByRole('combobox', { name: 'Listed within' }).selectOption('7');
  await page.getByRole('button', { name: 'Search' }).click();

  const empty = page.getByRole('region', { name: 'No jobs match' });
  await expect(empty).toBeVisible();
  await expect(jobs(page)).toHaveCount(0);
  await expect(empty).toContainText('Listed within: pick a longer time');
  await expect(empty).toContainText('Levels:');
  await expect(empty).toContainText('Countries:');
  await expect(empty).toContainText('Arrangement:');
});

test('a refused search shows the app\'s own words, not the api\'s', async ({ page }) => {
  await page.goto(`${webUrl()}/shortlist`);
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('alert')).toHaveText('Pick at least one role.');
  await expect(page.getByRole('alert')).not.toContainText('data rule');
});

test('the api down: the shortlist says so plainly, with no error text, and Try again loads it once the api is back', async ({
  page,
}) => {
  await page.goto(`${webUrl()}/shortlist`);
  await page.getByRole('checkbox', { name: 'Software engineer' }).check();
  await page.route('**/api/shortlist?**', (route) =>
    route.fulfill({ status: 502, contentType: 'text/html', body: '<h1>502 Bad Gateway</h1>' }),
  );
  await page.getByRole('button', { name: 'Search' }).click();
  const alert = page.getByRole('alert');
  await expect(alert).toHaveText(/Jobfily is not answering right now/);
  await expect(alert).not.toContainText('502');

  await page.unroute('**/api/shortlist?**');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(jobs(page)).toHaveCount(20);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('the api unreachable on a signed-in page: a plain message and Try again', async ({ page }) => {
  await signIn(page, `e2e-down-hidden-${Date.now()}@example.com`);
  await page.route('**/api/me/jobs/hidden', (route) => route.abort('connectionrefused'));
  await page.goto(`${webUrl()}/hidden`);
  await expect(page.getByRole('alert')).toHaveText(/Jobfily is not answering right now/);
  await page.unroute('**/api/me/jobs/hidden');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('You have not hidden any jobs.')).toBeVisible();
});

test('a session that ends while you use the app sends you to sign in, to come back', async ({
  page,
}) => {
  await signIn(page, `e2e-expired-${Date.now()}@example.com`);
  await page.route('**/api/me/connections', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: '{"error":"signed_out"}',
    }),
  );
  await page.goto(`${webUrl()}/account`);
  await expect(page).toHaveURL(`${webUrl()}/sign-in`);
  await expect(page.getByRole('main')).toContainText('you will come back');
});

test('too many sign-in links: the page says to wait, from the Retry-After the api sends', async ({
  page,
}) => {
  await page.route('**/api/auth/email/start', (route) =>
    route.fulfill({
      status: 429,
      headers: { 'retry-after': '300', 'content-type': 'application/json' },
      body: '{"error":"rate_limited"}',
    }),
  );
  await page.goto(`${webUrl()}/sign-in`);
  await page.getByLabel('Email').fill('e2e-wait@example.com');
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByRole('status', { name: 'Sign-in' })).toHaveText(
    'Too many tries. Please wait 5 minutes and try again.',
  );
});
