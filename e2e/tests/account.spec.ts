import { expect, test } from '@playwright/test';
import { header, signIn } from './app.js';
import { webUrl } from './mail.js';

test('the account page shows who you are and the MCP address, and Delete account deletes it after a second click', async ({
  page,
}) => {
  const email = `e2e-delete-${Date.now()}@example.com`;
  await signIn(page, email);
  await header(page).getByRole('link', { name: 'Account' }).click();
  await expect(page).toHaveURL(`${webUrl()}/account`);
  await expect(page).toHaveTitle('Account · Jobfily');
  await expect(page.getByRole('main')).toContainText(`Signed in as ${email}`);
  await expect(page.getByRole('main').getByLabel('MCP address')).toHaveText(`${webUrl()}/api/mcp`);

  // The first click only asks; Cancel keeps the account.
  await page.getByRole('button', { name: 'Delete account' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  expect((await page.request.get(`${webUrl()}/api/me`)).status()).toBe(200);

  await page.getByRole('button', { name: 'Delete account' }).click();
  await page.getByRole('button', { name: 'Delete my account for good' }).click();
  await expect(page).toHaveURL(`${webUrl()}/`);
  await expect(page.getByRole('status', { name: 'Account deleted' })).toBeVisible();
  await expect(header(page).getByRole('link', { name: 'Sign in' })).toBeVisible();
  expect((await page.request.get(`${webUrl()}/api/me`)).status()).toBe(401);

  // Said once: it is not there again when you come back to the home page.
  await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click();
  await expect(page).toHaveURL(`${webUrl()}/privacy`);
  await header(page).getByRole('link', { name: 'Jobfily' }).click();
  await expect(page).toHaveURL(`${webUrl()}/`);
  await expect(page.getByRole('status', { name: 'Account deleted' })).toHaveCount(0);
});
