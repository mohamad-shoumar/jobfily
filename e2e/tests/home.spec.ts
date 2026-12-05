import { expect, test } from '@playwright/test';
import { header } from './app.js';
import { webUrl } from './mail.js';

test('the home page says what Jobfily does, offers sign-in and the public shortlist, and shows the MCP address from its own origin', async ({
  page,
}) => {
  await page.goto(webUrl());
  await expect(page).toHaveTitle('Jobfily');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Greenhouse');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();

  const mcp = page.getByRole('region', { name: 'Add Jobfily to Claude or ChatGPT' });
  await expect(mcp.getByLabel('MCP address')).toHaveText(`${webUrl()}/api/mcp`);
  await expect(mcp).toContainText(`claude mcp add --transport http jobfily ${webUrl()}/api/mcp`);
  await expect(mcp.getByRole('link', { name: /connectors/i })).toHaveAttribute(
    'href',
    'https://claude.ai/customize/connectors',
  );

  // No developer pages in the navigation.
  await expect(page.getByRole('button', { name: 'Ping worker' })).toHaveCount(0);
  await expect(page.getByText('Database:')).toHaveCount(0);

  await page.getByRole('link', { name: 'Browse the public shortlist' }).click();
  await expect(page).toHaveURL(`${webUrl()}/shortlist`);
  await expect(page).toHaveTitle('Shortlist · Jobfily');
  await expect(page.getByRole('heading', { name: 'Shortlist', level: 1 })).toBeVisible();
});

test('the header leads to the shortlist and sign-in; signed out, it offers no Hidden or Account', async ({
  page,
}) => {
  await page.goto(`${webUrl()}/privacy`);
  const nav = header(page);
  await expect(nav.getByRole('link', { name: 'Hidden' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Account' })).toHaveCount(0);
  await nav.getByRole('link', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(`${webUrl()}/sign-in`);
  await expect(page).toHaveTitle('Sign in · Jobfily');
  await nav.getByRole('link', { name: 'Shortlist' }).click();
  await expect(page).toHaveURL(`${webUrl()}/shortlist`);
  await nav.getByRole('link', { name: 'Jobfily' }).click();
  await expect(page).toHaveURL(`${webUrl()}/`);
});

test('an address the app does not have is a not-found page with a way home', async ({ page }) => {
  await page.goto(`${webUrl()}/no-such-page`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await expect(page).toHaveTitle('Page not found · Jobfily');
  await page.getByRole('main').getByRole('link', { name: 'Go to the home page' }).click();
  await expect(page).toHaveURL(`${webUrl()}/`);
});

test('an old #/shortlist address opens the shortlist', async ({ page }) => {
  await page.goto(`${webUrl()}/#/shortlist`);
  await expect(page).toHaveURL(`${webUrl()}/shortlist`);
  await expect(page.getByRole('heading', { name: 'Shortlist', level: 1 })).toBeVisible();
});
