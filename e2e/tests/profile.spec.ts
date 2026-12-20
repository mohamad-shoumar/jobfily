import { expect, type Locator, type Page, test } from '@playwright/test';
import { header, scrollsSideways, signIn } from './app.js';
import { webUrl } from './mail.js';

// The profile page: the jobs and schools forms ask for, written by hand, and the saved answers.
// One sign-in a test (the api's limit on links, tests/app.ts).

const history = (page: Page) => page.getByRole('region', { name: 'Work history' });
const entry = (page: Page, name: string) => history(page).getByRole('group', { name, exact: true });

async function pickMonth(scope: Locator, name: 'Start' | 'End', month: string, year: string) {
  await scope.getByRole('combobox', { name: `${name} month` }).selectOption(month);
  await scope.getByRole('combobox', { name: `${name} year` }).selectOption(year);
}

/** Saves an answer as the page's own origin would. */
async function saveAnswer(page: Page, question: string, answer: string) {
  const res = await page.request.put(`${webUrl()}/api/me/answers`, {
    headers: { origin: webUrl() },
    data: { question, answer },
  });
  expect(res.status()).toBe(200);
}

test('a work history written by hand is saved whole, reads back after a reload, and can be edited, reordered and removed', async ({
  page,
}) => {
  await signIn(page, `e2e-history-${Date.now()}@example.com`);
  await header(page).getByRole('link', { name: 'Account' }).click();
  await page.getByRole('link', { name: 'Work history and saved answers' }).click();
  await expect(page).toHaveURL(`${webUrl()}/profile`);
  await expect(page).toHaveTitle('Your profile · Joblify');
  const work = history(page);
  await expect(work).toContainText('No jobs yet');
  await expect(page.getByRole('main')).toContainText(
    'Read my CV on Joblify and fill in my work history and education. Show me what you will save first.',
  );

  // What is wrong shows next to the field, and the first such field gets the keyboard.
  await work.getByRole('button', { name: 'Add a job' }).click();
  const first = entry(page, 'Job 1');
  await first.getByLabel('Company').fill('Example Labs');
  await pickMonth(first, 'Start', 'March', '2022');
  await pickMonth(first, 'End', 'February', '2022');
  await work.getByRole('button', { name: 'Save work history' }).click();
  await expect(first.getByLabel('Job title')).toBeFocused();
  await expect(first.getByLabel('Job title')).toHaveAccessibleDescription('Enter the job title.');
  await expect(first).toContainText('This is before the start.');

  await first.getByLabel('Job title').fill('Developer');
  await first.getByLabel('I work here now').check();
  await expect(first.getByRole('combobox', { name: 'End year' })).toHaveCount(0);
  await first.getByLabel('What you did').fill('Built the booking service.\nKept it running.');
  await work.getByRole('button', { name: 'Add a job' }).click();
  const second = entry(page, 'Job 2');
  await second.getByLabel('Company').fill('Sample Systems');
  await second.getByLabel('Job title').fill('Intern');
  await work.getByRole('button', { name: 'Add a school' }).click();
  await entry(page, 'School 1').getByLabel('School').fill('University of Example');
  await work.getByRole('button', { name: 'Save work history' }).click();
  await expect(work.getByRole('status')).toContainText('Saved');

  await page.reload();
  await expect(entry(page, 'Job 1')).toContainText('Developer, Example Labs');
  await expect(entry(page, 'Job 1')).toContainText('Mar 2022 – now');
  await expect(entry(page, 'Job 2')).toContainText('Intern, Sample Systems');
  await expect(entry(page, 'School 1')).toContainText('University of Example');

  // Edit one, put the second first, remove the school; nothing is saved until Save.
  await entry(page, 'Job 1').getByRole('button', { name: /^Edit/ }).click();
  await expect(entry(page, 'Job 1').getByLabel('What you did')).toHaveValue(
    'Built the booking service.\nKept it running.',
  );
  await entry(page, 'Job 1').getByLabel('Job title').fill('Senior developer');
  await entry(page, 'Job 2')
    .getByRole('button', { name: /^Move up/ })
    .click();
  await entry(page, 'School 1')
    .getByRole('button', { name: /^Remove/ })
    .click();
  await expect(work).toContainText('Unsaved changes');

  // Leaving by a link asks first.
  page.once('dialog', (dialog) => void dialog.dismiss());
  await header(page).getByRole('link', { name: 'Shortlist' }).click();
  await expect(page).toHaveURL(`${webUrl()}/profile`);

  await work.getByRole('button', { name: 'Save work history' }).click();
  await expect(work.getByRole('status')).toContainText('Saved');
  await page.reload();
  await expect(entry(page, 'Job 1')).toContainText('Intern, Sample Systems');
  await expect(entry(page, 'Job 2')).toContainText('Senior developer, Example Labs');
  await expect(work).toContainText('No schools yet');

  // Filled in by an assistant while the page is open: it shows when you come back to the tab.
  const res = await page.request.put(`${webUrl()}/api/me/work-history`, {
    headers: { origin: webUrl() },
    data: { work: [{ company: 'Third Example', title: 'Engineer' }], education: [] },
  });
  expect(res.status()).toBe(200);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(entry(page, 'Job 1')).toContainText('Engineer, Third Example');
});

test('the browser’s Back and Forward ask before they drop what is not saved', async ({ page }) => {
  await signIn(page, `e2e-back-${Date.now()}@example.com`);
  await header(page).getByRole('link', { name: 'Account' }).click();
  await page.getByRole('link', { name: 'Work history and saved answers' }).click();
  await history(page).getByRole('button', { name: 'Add a job' }).click();
  const company = entry(page, 'Job 1').getByLabel('Company');
  await company.fill('Example Labs');

  const asked: string[] = [];
  let leave = false;
  page.on('dialog', (dialog) => {
    asked.push(dialog.message());
    void (leave ? dialog.accept() : dialog.dismiss());
  });
  await page.goBack();
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0]).toContain('not saved');
  await expect(page).toHaveURL(`${webUrl()}/profile`);
  await expect(company).toHaveValue('Example Labs');

  leave = true;
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Account', level: 1 })).toBeVisible();
  expect(asked).toHaveLength(2);
});

test('a work history saved by an assistant while you write is not replaced before the page says so', async ({
  page,
}) => {
  await signIn(page, `e2e-history-both-${Date.now()}@example.com`);
  await page.goto(`${webUrl()}/profile`);
  await history(page).getByRole('button', { name: 'Add a job' }).click();
  await entry(page, 'Job 1').getByLabel('Company').fill('Example Labs');
  await entry(page, 'Job 1').getByLabel('Job title').fill('Developer');
  const theirs = { work: [{ company: 'From Assistant', title: 'Engineer' }], education: [] };
  const res = await page.request.put(`${webUrl()}/api/me/work-history`, {
    headers: { origin: webUrl() },
    data: theirs,
  });
  expect(res.status()).toBe(200);
  const save = history(page).getByRole('button', { name: 'Save work history' });
  const stored = async () =>
    (
      (await (await page.request.get(`${webUrl()}/api/me/work-history`)).json()) as typeof theirs
    ).work.map((job) => job.company);

  await save.click();
  await expect(history(page).getByRole('alert')).toContainText('saved somewhere else');
  expect(await stored()).toEqual(['From Assistant']);
  await save.click();
  await expect(history(page).getByRole('status')).toContainText('Saved');
  expect(await stored()).toEqual(['Example Labs']);
});

test('saved answers are listed, changed and deleted; with none, the page says where they come from', async ({
  page,
}) => {
  await signIn(page, `e2e-answers-${Date.now()}@example.com`);
  await page.goto(`${webUrl()}/profile`);
  const answers = page.getByRole('region', { name: 'Saved answers' });
  await expect(answers).toContainText('No answers for all jobs yet');
  await expect(answers).toContainText('browser extension');

  await saveAnswer(page, 'What is your notice period?', 'Two weeks');
  await saveAnswer(page, 'How did you hear about the job?', 'A job board');
  await page.reload();
  const notice = answers.getByRole('listitem').filter({ hasText: 'notice period' });
  await expect(notice).toContainText('Two weeks');
  await notice.getByRole('button', { name: /^Edit/ }).click();
  const box = notice.getByRole('textbox', { name: 'What is your notice period?' });
  await expect(box).toBeFocused();
  await box.fill(' ');
  await notice.getByRole('button', { name: 'Save' }).click();
  await expect(box).toHaveAccessibleDescription('Enter an answer, or delete it instead.');
  await box.fill('One month');
  await notice.getByRole('button', { name: 'Save' }).click();
  await expect(notice).toContainText('One month');

  const heard = answers.getByRole('listitem').filter({ hasText: 'hear about' });
  await heard.getByRole('button', { name: /^Delete/ }).click();
  await expect(heard).toHaveCount(0);
  await answers.getByRole('button', { name: 'Undo' }).click();
  await expect(heard).toContainText('A job board');
  await heard.getByRole('button', { name: /^Delete/ }).click();
  await expect(heard).toHaveCount(0);

  await page.reload();
  await expect(answers.getByRole('listitem')).toHaveCount(1);
  await expect(answers).toContainText('One month');

  // A phone's width, with one entry open and long words in both lists.
  await page.setViewportSize({ width: 360, height: 740 });
  await saveAnswer(page, `Link ${'x'.repeat(200)}`, 'y'.repeat(300));
  await page.reload();
  await history(page).getByRole('button', { name: 'Add a job' }).click();
  await entry(page, 'Job 1').getByLabel('Company').fill('z'.repeat(140));
  await expect(answers).toContainText('yyy');
  expect(await scrollsSideways(page)).toBe(false);
});

test('the profile needs a session: signed out, it asks to sign in', async ({ page }) => {
  await page.goto(`${webUrl()}/profile`);
  await expect(page).toHaveURL(`${webUrl()}/sign-in`);
});
