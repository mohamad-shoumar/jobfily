import { expect, test } from '@playwright/test';
import { header, hideFirst, jobs, onboard, signIn } from './app.js';
import { linkFromApiLog, webUrl } from './mail.js';

test('a job marked "not for me" is listed from the account page with when it was hidden; Show again puts it back on the shortlist', async ({
  page,
}) => {
  await signIn(page, `e2e-hidden-${Date.now()}@example.com`);
  await onboard(page);
  const hidden = await hideFirst(page);

  await header(page).getByRole('link', { name: 'Account' }).click();
  await page.getByRole('link', { name: 'Jobs you hid' }).click();
  await expect(page).toHaveURL(`${webUrl()}/hidden`);
  await expect(page).toHaveTitle('Jobs you hid · Jobfily');
  const list = page.getByRole('list', { name: 'Hidden jobs' });
  const row = list.getByRole('article', { name: hidden.title });
  await expect(row).toContainText(/Hidden \d{1,2} [A-Z][a-z]{2} \d{4}/);

  await row.getByRole('button', { name: 'Show again' }).click();
  await expect(page.getByRole('status', { name: 'Shown again' })).toContainText(hidden.title);
  await expect(list.getByRole('article')).toHaveCount(0);
  await expect(page.getByText('You have not hidden any jobs.')).toBeVisible();

  await header(page).getByRole('link', { name: 'Shortlist' }).click();
  await expect(page.getByRole('heading', { name: 'Your shortlist' })).toBeVisible();
  await expect
    .poll(async () =>
      Promise.all((await jobs(page).getByRole('link').all()).map((a) => a.getAttribute('href'))),
    )
    .toContain(hidden.href);
});

test('signed out, the page of jobs you hid sends you to sign in and brings you back after the email link', async ({
  page,
}) => {
  await page.goto(`${webUrl()}/hidden`);
  await expect(page).toHaveURL(`${webUrl()}/sign-in`);
  await expect(page.getByRole('main')).toContainText('you will come back');

  const email = `e2e-back-${Date.now()}@example.com`;
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByRole('status', { name: 'Sign-in' })).toContainText('Check your email');
  await page.goto(await linkFromApiLog(email));

  await expect(page).toHaveURL(`${webUrl()}/hidden`);
  await expect(page.getByRole('heading', { name: 'Jobs you hid' })).toBeVisible();
  await expect(page.getByText('You have not hidden any jobs.')).toBeVisible();
});

test('Not for me in the job drawer takes it off the list in one click and shows the next job', async ({
  page,
}) => {
  await signIn(page, `e2e-hide-drawer-${Date.now()}@example.com`);
  await onboard(page);
  const firstTitle = (await jobs(page).nth(0).getByRole('heading').textContent())!.trim();
  const secondTitle = (await jobs(page).nth(1).getByRole('heading').textContent())!.trim();
  await jobs(page).nth(0).getByRole('button', { name: firstTitle, exact: true }).click();
  await page
    .getByRole('dialog', { name: firstTitle, exact: true })
    .getByRole('button', { name: 'Not for me' })
    .click();
  await expect(page.getByRole('dialog', { name: secondTitle, exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(jobs(page).first().getByRole('heading')).toHaveText(secondTitle);
});
