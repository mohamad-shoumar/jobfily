import { expect, test } from '@playwright/test';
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
    'Connected assistants',
  ])
    await expect(main).toContainText(stored);
  await expect(main).toContainText('tell you once when that field opens');
  await expect(main).toContainText('only when an assistant you connected asks for it');
  await expect(main).toContainText('An assistant never gets your voluntary answers');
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
