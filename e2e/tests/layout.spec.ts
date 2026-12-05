import { expect, test } from '@playwright/test';
import { header, hideFirst, jobs, onboard, openConsent, scrollsSideways, signIn } from './app.js';
import { webUrl } from './mail.js';

// A phone's width: no page may scroll sideways, even with long words the user typed or the app
// shows (an email address, a note with no spaces, the MCP address).

test.use({ viewport: { width: 360, height: 740 } });

const LONG = `e2e-${'x'.repeat(60)}-${Date.now()}@example.com`;

test('at 360 px no page scrolls sideways, signed out or signed in', async ({ page }) => {
  const publicPages: [string, () => Promise<void>][] = [
    ['/', () => expect(page.getByRole('heading', { level: 1 })).toBeVisible()],
    ['/privacy', () => expect(page.getByRole('heading', { name: 'Privacy' })).toBeVisible()],
    ['/sign-in', () => expect(page.getByLabel('Email')).toBeVisible()],
    ['/no-such-page', () => expect(page.getByText('Page not found')).toBeVisible()],
    [
      '/oauth/consent?error=client',
      () => expect(page.getByRole('alert')).toContainText('cannot be used'),
    ],
    ['/sign-in/email', () => expect(page.getByRole('alert')).toContainText('expired')],
  ];
  for (const [path, ready] of publicPages) {
    await page.goto(`${webUrl()}${path}`);
    await ready();
    expect(await scrollsSideways(page), path).toBe(false);
  }

  await page.goto(`${webUrl()}/shortlist`);
  await page.getByRole('checkbox', { name: 'Software engineer' }).check();
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(jobs(page)).toHaveCount(20);
  expect(await scrollsSideways(page), 'public shortlist').toBe(false);

  await signIn(page, LONG);
  await expect(page.getByRole('region', { name: 'Onboarding' })).toBeVisible();
  expect(await scrollsSideways(page), 'onboarding').toBe(false);
  await onboard(page);
  expect(await scrollsSideways(page), 'your shortlist').toBe(false);
  await hideFirst(page, 'n'.repeat(400));
  expect(await scrollsSideways(page), 'your shortlist, a job hidden').toBe(false);

  await page.getByRole('link', { name: 'Jobs you hid' }).click();
  await expect(page.getByRole('list', { name: 'Hidden jobs' }).getByRole('article')).toHaveCount(1);
  expect(await scrollsSideways(page), 'hidden jobs').toBe(false);

  await header(page).getByRole('link', { name: 'Account' }).click();
  await expect(page.getByRole('main')).toContainText(LONG);
  expect(await scrollsSideways(page), 'account').toBe(false);

  // One unbroken word, as long as a client name may be (100 characters).
  await openConsent(page, 'A'.repeat(100));
  expect(await scrollsSideways(page), 'consent').toBe(false);
});
