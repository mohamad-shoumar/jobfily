import { expect, test } from '@playwright/test';
import { scrollsSideways } from './app.js';
import { webUrl } from './mail.js';

test('the privacy page is linked from the footer and the sign-in page, and says what is stored, for how long, and how to delete it', async ({
  page,
}) => {
  await page.goto(webUrl());
  await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click();
  await expect(page).toHaveURL(`${webUrl()}/privacy`);
  await expect(page).toHaveTitle('Privacy · Jobfily');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible();

  // The deploy fills in the host; until then the page says so.
  await expect(main.getByRole('note', { name: 'Hosting' })).toContainText('filled in at deploy');
  for (const stored of [
    'email address',
    'Google account',
    'Sessions',
    'Saved filters',
    'Hidden jobs',
    'Your field and answers',
    'Voluntary answers',
    'Your CV',
    'Your work history',
    'Saved answers',
    'Your tracker',
    'Autofill runs',
    'Connected assistants',
  ])
    await expect(main).toContainText(stored);
  await expect(main).toContainText('tell you once when that field opens');
  await expect(main).toContainText('only when an assistant you connected asks for it');
  await expect(main).toContainText('An assistant never gets your voluntary answers');
  await expect(main).toContainText('moves it to Closed');
  await expect(main).toContainText('comes back when you show it again');

  const extension = main.getByRole('region', { name: 'The browser extension' });
  await expect(extension).toContainText('only in the tabs it opens itself');
  await expect(extension).toContainText('before you press Submit');
  await expect(extension).toContainText('never what is written in the form');
  for (const permission of ['storage', 'scripting', 'notifications', 'alarms', 'other job sites'])
    await expect(extension).toContainText(permission);
  await expect(extension).toContainText('It never submits');
  await expect(extension).toContainText('Removing it from your browser does not disconnect it');

  await expect(main).toContainText('never sold');
  await expect(main).toContainText('Delete account');
  await expect(main.getByRole('link', { name: 'privacy@jobfily.example' })).toHaveAttribute(
    'href',
    'mailto:privacy@jobfily.example',
  );

  await page.goto(`${webUrl()}/sign-in`);
  await page
    .getByRole('main')
    .getByRole('link', { name: /privacy/i })
    .click();
  await expect(page).toHaveURL(`${webUrl()}/privacy`);
});

test('the privacy page reads at every width: nothing scrolls sideways, and each text has room', async ({
  page,
}) => {
  await page.goto(`${webUrl()}/privacy`);
  for (const width of [360, 700, 1280, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await scrollsSideways(page), `at ${width}`).toBe(false);
    for (const text of await page.getByRole('definition').all())
      expect((await text.boundingBox())!.width, `at ${width}`).toBeGreaterThan(200);
  }
});
