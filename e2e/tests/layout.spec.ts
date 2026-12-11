import { expect, test } from '@playwright/test';
import {
  header,
  hideFirst,
  jobs,
  onboard,
  openConsent,
  scrollsSideways,
  signIn,
  welcome,
} from './app.js';
import { webUrl } from './mail.js';

// A phone's width: no page may scroll sideways, even with long words the user typed or the app
// shows (an email address, a client name with no spaces, the MCP address).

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
  await expect(welcome(page)).toBeVisible();
  expect(await scrollsSideways(page), 'welcome').toBe(false);
  await onboard(page);
  expect(await scrollsSideways(page), 'your shortlist').toBe(false);
  const answered = page.waitForResponse((r) => r.request().method() === 'PUT' && r.ok());
  await jobs(page)
    .first()
    .getByRole('button', { name: /^Save:/ })
    .click();
  await answered;
  await expect(
    jobs(page)
      .first()
      .getByRole('button', { name: /^Saved:/ }),
  ).toBeVisible();
  expect(await scrollsSideways(page), 'your shortlist, a job saved').toBe(false);
  await page.goto(`${webUrl()}/tracker`);
  await expect(page.getByRole('article')).toHaveCount(1);
  expect(await scrollsSideways(page), 'tracker').toBe(false);
  await page.getByRole('article').getByRole('button', { name: /^Move/ }).click();
  expect(await scrollsSideways(page), 'tracker, the Move menu open').toBe(false);
  for (const width of [480, 620, 800, 1024]) {
    await page.setViewportSize({ width, height: 740 });
    expect(await scrollsSideways(page), `the Move menu at ${width} px`).toBe(false);
  }
  await page.setViewportSize({ width: 360, height: 740 });

  await page.goto(`${webUrl()}/shortlist`);
  await hideFirst(page);
  expect(await scrollsSideways(page), 'your shortlist, a job hidden').toBe(false);

  await page.goto(`${webUrl()}/hidden`);
  await expect(page.getByRole('list', { name: 'Hidden jobs' }).getByRole('article')).toHaveCount(1);
  expect(await scrollsSideways(page), 'hidden jobs').toBe(false);

  await header(page).getByRole('link', { name: 'Account' }).click();
  await expect(page.getByRole('main')).toContainText(LONG);
  expect(await scrollsSideways(page), 'account').toBe(false);

  // One unbroken word, as long as a client name may be (100 characters).
  await openConsent(page, 'A'.repeat(100));
  expect(await scrollsSideways(page), 'consent').toBe(false);
});
