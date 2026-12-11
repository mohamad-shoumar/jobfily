import { expect, test } from '@playwright/test';
import { header } from './app.js';
import { linkFromApiLog } from './mail.js';

test('sign in by email link, stay signed in after a reload, log out', async ({ page }) => {
  const webUrl = process.env.E2E_WEB_URL;
  if (!webUrl) throw new Error('E2E_WEB_URL is not set; the global setup did not run');
  // A made-up address, new on every run.
  const email = `e2e-${Date.now()}@example.com`;

  await page.goto(webUrl);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  // Google sign-in is not configured in the e2e run, so its button is not shown.
  await expect(page.getByRole('link', { name: 'Continue with Google' })).toHaveCount(0);

  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Continue with email' }).click();
  await expect(page.getByRole('status', { name: 'Sign-in' })).toContainText('Check your email');

  const link = await linkFromApiLog(email);
  expect(link.startsWith(`${webUrl}/sign-in/email#token=`)).toBe(true);
  await page.goto(link);

  // The token left the address bar once it was used; a new account lands on the welcome steps.
  await expect(page).toHaveURL(`${webUrl}/welcome`);
  await expect(page.getByRole('region', { name: 'Welcome' })).toBeVisible();

  await page.reload();
  await header(page).getByRole('link', { name: 'Account' }).click();
  await expect(page.getByRole('main')).toContainText(`Signed in as ${email}`);

  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(header(page).getByRole('link', { name: 'Account' })).toHaveCount(0);
});

test('an email link works once: opened again, it says so and signs no one in', async ({ page }) => {
  const webUrl = process.env.E2E_WEB_URL!;
  const email = `e2e-once-${Date.now()}@example.com`;
  await page.goto(webUrl);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Continue with email' }).click();
  await expect(page.getByRole('status', { name: 'Sign-in' })).toContainText('Check your email');
  const link = await linkFromApiLog(email);

  await page.goto(link);
  await header(page).getByRole('link', { name: 'Account' }).click();
  await expect(page.getByRole('main')).toContainText(email);
  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();

  await page.goto(link);
  await expect(page.getByRole('alert')).toContainText(
    'This sign-in link has expired or was already used',
  );
  await page.goto(webUrl);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('a newer link pasted into the tab of an old one is used, and one the api could not check can be tried again', async ({
  page,
}) => {
  const webUrl = process.env.E2E_WEB_URL!;
  const email = `e2e-again-${Date.now()}@example.com`;
  await page.goto(webUrl);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Continue with email' }).click();
  await expect(page.getByRole('status', { name: 'Sign-in' })).toContainText('Check your email');
  const link = await linkFromApiLog(email);

  await page.goto(`${webUrl}/sign-in/email#token=old`);
  await expect(page.getByRole('alert')).toContainText('has expired or was already used');

  // The same page with another fragment: the browser loads nothing by itself. The api is down.
  await page.route('**/api/auth/email/verify', (route) => route.fulfill({ status: 503 }));
  await page.goto(link);
  await expect(page.getByRole('alert')).toContainText('not answering right now');
  await expect(page.getByRole('alert')).not.toContainText('expired');
  await expect(page).toHaveURL(`${webUrl}/sign-in/email`);

  await page.unroute('**/api/auth/email/verify');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page).toHaveURL(`${webUrl}/welcome`);
});
