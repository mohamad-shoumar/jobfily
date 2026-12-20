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
  await expect(page).toHaveTitle('Account · Joblify');
  await expect(page.getByRole('main')).toContainText(`Signed in as ${email}`);
  await expect(page.getByRole('main').getByLabel('MCP address')).toHaveText(`${webUrl()}/api/mcp`);

  // What goes is named in full, and the extension with the assistants.
  const main = page.getByRole('main');
  await expect(
    main.getByRole('heading', { name: 'Connected assistants and extension' }),
  ).toBeVisible();
  await expect(main).toContainText('disconnects every assistant and the extension');
  await main.getByRole('button', { name: 'Delete account' }).click();
  const asked = main.getByRole('group', { name: 'Delete account' });
  for (const kept of ['tracker', 'saved answers', 'work history', 'CV', 'extension'])
    await expect(asked).toContainText(kept);
  await asked.getByRole('button', { name: 'Cancel' }).click();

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
  await header(page).getByRole('link', { name: 'Joblify' }).click();
  await expect(page).toHaveURL(`${webUrl()}/`);
  await expect(page.getByRole('status', { name: 'Account deleted' })).toHaveCount(0);
});
