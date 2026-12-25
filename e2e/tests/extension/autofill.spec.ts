import type { Page } from '@playwright/test';
import {
  autofill,
  bar,
  clickNotice,
  frontTab,
  keptRuns,
  listenToNotices,
  openForm,
  shown,
  SITE,
  timePasses,
} from './autofill.js';
import { type Account, expect, test } from './fixture.js';
import { realForm } from './real-forms.js';
import {
  botCheck,
  closedJob,
  easyPage,
  firstOfTwo,
  hiddenBoxes,
  inPopUp,
  noForm,
  NOTICE,
  onePage,
  secondOfTwo,
  sent,
  signIn,
  traps,
  WHY,
} from './forms.js';

// The real extension in Chromium, and the real api and database. The forms are pages on this computer
// under the job sites' own names (job-sites.ts): no outside site is read or written.

/** A page without a form gets some seconds to show one, before it counts as a bot check. */
const SOON = { timeout: 15_000 };

test.use({ extraHosts: [`https://${SITE}/*`] });

/** How the job's last run went, as its card shows it. */
const run = async (account: Account, jobId: string) => (await account.card(jobId))?.autofill;

test('a form is filled from the profile and the CV, and waits for the user to submit it', async ({
  connected: browser,
  account,
  sites,
}) => {
  const job = account.newJob();
  const said = await listenToNotices(browser);
  sites.serve({ [`${SITE}/one`]: onePage() });
  sites.nextFormsAre(`${SITE}/one`);

  const form = await openForm(browser, job);
  await expect(bar(form)).toContainText('filled, 2 need you');
  await expect(form.getByLabel('First Name')).toHaveValue('Sam');
  await expect(form.getByLabel('Email')).toHaveValue(/e2e-autofill/);
  const cv = await form
    .getByLabel('Resume/CV')
    .evaluate(async (input: HTMLInputElement) => [
      input.files![0]!.name,
      await input.files![0]!.text(),
    ]);
  expect(cv).toEqual(['Sam_Example.pdf', expect.stringContaining('made-up CV')]);
  expect(await frontTab(browser)).toBe(`https://${SITE}/one`);

  await expect
    .poll(() => run(account, job))
    .toMatchObject({ state: 'filled', filled: 4, total: 6, needsYou: [NOTICE, WHY] });
  expect((await said()).map((n) => n.title)).toEqual(['4 of 6 filled, 2 need you']);
  // The form's address came from the job, and was opened once.
  expect(sites.asked).toHaveLength(1);
  expect(sites.posts).toEqual([]);
});

test('the web app shows how a fill goes when the extension says so, without waiting to ask', async ({
  connected: browser,
  account,
  sites,
}) => {
  const job = account.newJob();
  sites.serve({ [`${SITE}/one`]: onePage() });
  sites.nextFormsAre(`${SITE}/one`);
  await account.api('PUT', `/me/applications/${job}`);
  const app = browser.context.pages()[0]!;
  await app.clock.install();
  await account.openTracker(browser);
  const { company } = (await account.card(job))!;
  const card = app.getByRole('article').filter({ hasText: company });
  await expect(card.getByRole('button', { name: 'Autofill' })).toBeVisible();
  // No timer of the page ends from here on.
  await app.clock.pauseAt(Date.now() + 60_000);
  const opened = browser.context.waitForEvent('page');
  await card.getByRole('button', { name: 'Autofill' }).click();
  await expect(bar(await opened)).toContainText('2 need you');
  await expect(card).toContainText('4 of 6 filled, 2 need you');
});

test('a click on a question left scrolls to it, and the bar keeps off the submit button', async ({
  connected: browser,
  account,
  sites,
}) => {
  sites.serve({
    [`${SITE}/long`]: onePage().replace(
      '<p><label for="notice"',
      '<div style="height:3000px"></div>$&',
    ),
    [`${SITE}/narrow`]: onePage().replace(
      '<button type="submit"',
      '<button style="position:fixed;top:20px;right:20px" type="submit"',
    ),
  });
  sites.nextFormsAre(`${SITE}/long`, `${SITE}/narrow`);
  const form = await openForm(browser, account.newJob());
  await expect(bar(form)).toContainText('2 need you');
  await expect(form.getByLabel(NOTICE, { exact: true })).not.toBeInViewport();
  await bar(form).getByRole('button', { name: NOTICE }).click();
  await expect(form.getByLabel(NOTICE, { exact: true })).toBeInViewport();
  await expect(form.getByLabel(NOTICE, { exact: true })).toBeFocused();

  const other = await openForm(browser, account.newJob());
  await expect(bar(other)).toContainText('2 need you');
  const box = (await bar(other).boundingBox())!;
  const submit = (await other.getByRole('button', { name: 'Submit application' }).boundingBox())!;
  expect(box.x + box.width < submit.x || box.y > submit.y + submit.height).toBe(true);
  await bar(other).getByRole('button', { name: 'Hide Joblify' }).click();
  // Folded, it still says how much is left.
  await expect(bar(other)).toHaveText('Joblify: 2 need you');
});

test('in a window of 1280 the bar lies beside a form as wide as the job sites make it', async ({
  connected: browser,
  account,
  sites,
}) => {
  // Lever's: 684 wide, in the middle.
  const wide = 'width:684px;margin:0 auto';
  sites.serve({
    [`${SITE}/wide`]: onePage()
      .replace('<form', `<form style="${wide}"`)
      .replace('</head>', '<style>input { width: 100%; box-sizing: border-box }</style></head>'),
  });
  sites.nextFormsAre(`${SITE}/wide`);
  const form = await openForm(browser, account.newJob());
  await form.setViewportSize({ width: 1280, height: 800 });
  await expect(bar(form)).toContainText('2 need you');
  const email = (await form.getByLabel('Email').boundingBox())!;
  expect(email.width).toBeGreaterThan(600);
  expect((await bar(form).boundingBox())!.x).toBeGreaterThan(email.x + email.width);
});

test('a form with more pages: the user presses Next, and the page that opens is filled', async ({
  connected: browser,
  account,
  sites,
}) => {
  const job = account.newJob();
  sites.serve({ [`${SITE}/step1`]: firstOfTwo('/step2'), [`${SITE}/step2`]: secondOfTwo });
  sites.nextFormsAre(`${SITE}/step1`);
  const form = await openForm(browser, job);
  await expect(bar(form)).toContainText(
    'This page is filled' +
      'Check it and press Next yourself; the next page is filled when it opens.',
  );
  // Its card does not call it ready.
  await expect
    .poll(() => run(account, job))
    .toMatchObject({ state: 'filled', needsYou: ['The next page of the form'] });
  await expect(form).toHaveURL(`https://${SITE}/step1`);
  await form.getByRole('button', { name: 'Next' }).click();
  await expect(form).toHaveURL(`https://${SITE}/step2`);
  await expect(bar(form)).toContainText('Ready for you to review and submit');
  await expect
    .poll(() => run(account, job))
    .toMatchObject({ state: 'filled', filled: 4, total: 4, needsYou: [] });
  expect(sites.posts).toEqual([]);
});

test('boxes that nobody sees stay empty, and one to scroll to is filled', async ({
  connected: browser,
  account,
  sites,
}) => {
  const job = account.newJob();
  sites.serve({ [`${SITE}/form`]: hiddenBoxes });
  sites.nextFormsAre(`${SITE}/form`);
  const form = await openForm(browser, job);
  await expect.poll(() => run(account, job)).toMatchObject({ state: 'filled', filled: 5 });
  const filled = await form
    .locator('input[type="text"]')
    .evaluateAll((all) => all.filter((box) => (box as HTMLInputElement).value).map(({ id }) => id));
  expect(filled).toEqual(['first_name', 'last_name', 'email', 'scrolled_to']);
});

test('a form in a pop-up that closes on a click outside it stays open', async ({
  connected: browser,
  account,
  sites,
}) => {
  const job = account.newJob();
  sites.serve({ [`${SITE}/form`]: inPopUp });
  sites.nextFormsAre(`${SITE}/form`);
  const form = await openForm(browser, job);
  await expect
    .poll(() => run(account, job))
    .toMatchObject({ state: 'filled', filled: 4, needsYou: ['Where did you hear of us?'] });
  await expect(form.getByLabel('First Name')).toHaveValue('Sam');
  await expect(form.getByRole('listbox')).toBeHidden();
});

test('a closed job is said to be closed, and nothing is opened', async ({
  connected: browser,
  account,
  sites,
}) => {
  const said = await listenToNotices(browser);
  const job = account.closedJob();
  expect(await autofill(browser, job)).toBe('started');
  await expect
    .poll(() => run(account, job))
    .toMatchObject({ state: 'failed', failure: 'job_closed' });
  expect((await said()).map((n) => n.title)).toEqual(['This job is closed']);
  expect(sites.asked).toEqual([]);
  expect(browser.context.pages()).toHaveLength(1);
});

for (const [what, html, failure, words] of [
  ['the site says the job is closed', closedJob, 'job_closed', 'This job is closed'],
  ['the page has no form', noForm, 'no_form', 'No application form found'],
  ['the site wants a sign-in', signIn, 'sign_in_needed', 'This site wants you to sign in'],
] as const)
  test(`${what}: the card and the page say so`, async ({ connected: browser, account, sites }) => {
    const job = account.newJob();
    sites.serve({ [`${SITE}/page`]: html });
    sites.nextFormsAre(`${SITE}/page`);
    const form = await openForm(browser, job);
    await expect(bar(form)).toContainText(words, { timeout: 30_000 });
    await expect.poll(() => run(account, job)).toMatchObject({ state: 'failed', failure });
    expect(sites.attempts).toEqual([]);
  });

test('a site the extension may not use: nothing is read, and the options page is offered', async ({
  connected: browser,
  account,
  sites,
}) => {
  const job = account.newJob();
  const said = await listenToNotices(browser);
  sites.serve({ 'careers.example.net/one': onePage() });
  sites.nextFormsAre('careers.example.net/one');
  const form = await openForm(browser, job);
  await expect
    .poll(() => run(account, job))
    .toMatchObject({ state: 'failed', failure: 'no_access' });
  await expect(form.getByLabel('First Name')).toHaveValue('');
  const options = browser.context.waitForEvent('page');
  await clickNotice(browser, (await said())[0]!.id, 0);
  await expect(
    (await options).getByRole('button', { name: 'Allow on other job sites' }),
  ).toBeVisible();
});

test('a bot check is the user’s: the form behind it is filled after they pass it', async ({
  connected: browser,
  account,
  sites,
}) => {
  const job = account.newJob();
  const said = await listenToNotices(browser);
  let human = false;
  sites.serve({ [`${SITE}/checked`]: () => (human ? onePage() : botCheck) });
  sites.nextFormsAre(`${SITE}/checked`);
  const form = await openForm(browser, job);
  await expect(bar(form)).toContainText('Solve the check, then click Continue filling', SOON);
  await expect.poll(() => run(account, job)).toMatchObject({ state: 'needs_check' });
  expect((await said())[0]?.message).toContain('Solve the check, then click Continue filling');

  // Not solved yet: it asks again, and still presses nothing.
  await bar(form).getByRole('button', { name: 'Continue filling' }).click();
  await expect(bar(form)).toContainText('Solve the check', SOON);
  expect(sites.attempts).toEqual([]);

  human = true;
  await form.getByRole('button', { name: 'I am human' }).click();
  await expect(bar(form)).toContainText('2 need you');
  await expect.poll(() => run(account, job)).toMatchObject({ state: 'filled', filled: 4 });
});

test('a check that goes away without a new page: Continue filling, from the notification', async ({
  connected: browser,
  account,
  sites,
}) => {
  sites.serve({ [`${SITE}/checked`]: botCheck });
  sites.nextFormsAre(`${SITE}/checked`);
  const form = await openForm(browser, account.newJob());
  await expect(bar(form)).toContainText('Solve the check', SOON);
  await form.evaluate((html) => {
    document.body.innerHTML = /<body>(.*)<\/body>/s.exec(html)![1]!;
  }, onePage());
  await browser.context.pages()[0]!.bringToFront();
  await clickNotice(browser, (await shown(browser))[0]!, 0);
  await expect(bar(form)).toContainText('2 need you');
  expect(await frontTab(browser)).toBe(`https://${SITE}/checked`);
});

test('a page that never gets ready ends as "took too long" after a minute, also when Chrome stopped the extension', async ({
  connected: browser,
  account,
  sites,
}) => {
  const job = account.newJob();
  sites.serve({
    [`${SITE}/never`]: noForm
      .replace('<html', '<html data-never')
      .replace('We make things.', 'Loading the application form…'),
  });
  sites.nextFormsAre(`${SITE}/never`);
  const form = await openForm(browser, job);
  await expect(bar(form)).toContainText('Filling the form');
  await timePasses(browser, 1000);
  await browser.stopWorker();
  await expect(bar(form)).toContainText('the page took too long');
  await expect
    .poll(() => run(account, job))
    .toMatchObject({ state: 'failed', failure: 'timed_out' });
  await expect(bar(form).getByRole('button', { name: 'Continue filling' })).toBeVisible();
});

test('the tab is closed in the middle: the card says so, and nothing is kept', async ({
  connected: browser,
  account,
  sites,
}) => {
  const job = account.newJob();
  sites.serve({ [`${SITE}/checked`]: botCheck });
  sites.nextFormsAre(`${SITE}/checked`);
  const form = await openForm(browser, job);
  await expect(bar(form)).toContainText('Solve the check', SOON);
  await form.close();
  await expect
    .poll(() => run(account, job))
    .toMatchObject({ state: 'failed', failure: 'tab_closed' });
  await expect.poll(() => keptRuns(browser)).toEqual([]);
});

test('Chrome stops the extension between two pages of a form: it goes on', async ({
  connected: browser,
  account,
  sites,
}) => {
  const job = account.newJob();
  let load = (): void => {};
  const loading = new Promise<void>((go) => (load = go));
  let ask = (): void => {};
  const step2 = new Promise<void>((asked) => (ask = asked));
  sites.serve({
    [`${SITE}/step1`]: firstOfTwo('/step2'),
    [`${SITE}/step2`]: () => {
      ask();
      return loading.then(() => secondOfTwo);
    },
  });
  sites.nextFormsAre(`${SITE}/step1`);
  const form = await openForm(browser, job);
  await expect(bar(form)).toContainText('press Next yourself');
  await form.getByRole('button', { name: 'Next' }).click({ noWaitAfter: true });
  await step2;
  await browser.stopWorker();
  load();
  await expect(bar(form)).toContainText('Ready for you to review and submit');
  await expect.poll(() => run(account, job)).toMatchObject({ state: 'filled', filled: 4 });
});

test('Autofill again goes back to the form still open, and keeps what the user typed there', async ({
  connected: browser,
  account,
  sites,
}) => {
  const job = account.newJob();
  sites.serve({ [`${SITE}/one`]: onePage() });
  sites.nextFormsAre(`${SITE}/one`);
  const form = await openForm(browser, job);
  await expect(bar(form)).toContainText('2 need you');
  await form.getByLabel(NOTICE, { exact: true }).fill('4');
  await form.getByLabel(NOTICE, { exact: true }).press('Tab');
  await expect(bar(form)).toContainText('Saved · Undo');
  expect(await autofill(browser, job)).toBe('started');
  await expect(bar(form)).toContainText('1 needs you');
  await expect(form.getByLabel(NOTICE, { exact: true })).toHaveValue('4');
  expect(await account.jobAnswers(job)).toMatchObject([{ question: NOTICE, answer: '4' }]);
  expect(await frontTab(browser)).toBe(`https://${SITE}/one`);
  expect(browser.context.pages()).toHaveLength(2);
});

test('two jobs at once: each form, its card and its answers stay its own', async ({
  connected: browser,
  account,
  sites,
}) => {
  const [one, two] = [account.newJob(), account.newJob()];
  sites.serve({ [`${SITE}/one`]: onePage(), [`${SITE}/easy`]: easyPage });
  sites.nextFormsAre(`${SITE}/one`, `${SITE}/easy`);
  const formOne = await openForm(browser, one);
  const formTwo = await openForm(browser, two);
  await expect(bar(formOne)).toContainText('4 of 6 filled');
  await expect(bar(formTwo)).toContainText('Ready for you to review and submit');
  await expect
    .poll(() => run(account, one))
    .toMatchObject({ state: 'filled', filled: 4, total: 6 });
  await expect
    .poll(() => run(account, two))
    .toMatchObject({ state: 'filled', filled: 4, total: 4 });
  // Submitting one says nothing of the other.
  sites.serve({ [`${SITE}/sent`]: sent });
  await formTwo.getByRole('button', { name: 'Submit application' }).click();
  await expect.poll(async () => (await account.card(two))?.stage).toBe('applied');
  expect((await account.card(one))?.stage).toBe('saved');
});

test('an answer saves itself as the user leaves its field, and Undo takes it back', async ({
  connected: browser,
  account,
  sites,
}) => {
  const job = account.newJob();
  sites.serve({ [`${SITE}/one`]: onePage() });
  sites.nextFormsAre(`${SITE}/one`);
  const form = await openForm(browser, job);
  await expect(bar(form)).toContainText('2 need you');
  await form.getByLabel(NOTICE, { exact: true }).fill('4');
  await form.getByLabel(NOTICE, { exact: true }).press('Tab');
  await expect
    .poll(() => account.jobAnswers(job))
    .toMatchObject([{ question: NOTICE, answer: '4' }]);
  await expect(bar(form)).toContainText('Saved · Undo');
  await form.getByLabel(WHY, { exact: true }).fill('I use your product.');
  await form.getByLabel(WHY, { exact: true }).press('Tab');
  await expect.poll(() => account.jobAnswers(job)).toHaveLength(2);
  // Neither is the same at every company: both are kept for this job only.
  const mine = (await (await account.api('GET', '/me/answers')).json()) as { answers: unknown[] };
  expect(mine.answers).toEqual([]);

  await bar(form)
    .getByRole('button', { name: /^Undo saving/ })
    .click();
  await expect.poll(() => account.jobAnswers(job)).toMatchObject([{ question: NOTICE }]);
  await expect(bar(form)).not.toContainText('Saved · Undo');
  // Left again as it is, it is not saved again; changed, it is.
  await form.getByLabel(WHY, { exact: true }).focus();
  await form.getByLabel(WHY, { exact: true }).press('Tab');
  await form.waitForTimeout(1500);
  expect(await account.jobAnswers(job)).toHaveLength(1);
  await form.getByLabel(WHY, { exact: true }).fill('I use it every day.');
  await form.getByLabel(WHY, { exact: true }).press('Tab');
  await expect
    .poll(() => account.jobAnswers(job))
    .toMatchObject([{ question: NOTICE }, { question: WHY, answer: 'I use it every day.' }]);
});

test('submitted at once: applied is marked, and what the user typed was saved on the way', async ({
  connected: browser,
  account,
  sites,
}) => {
  const job = account.newJob();
  sites.serve({ [`${SITE}/one`]: onePage(), [`${SITE}/sent`]: sent });
  sites.nextFormsAre(`${SITE}/one`);
  const form = await openForm(browser, job);
  await expect(bar(form)).toContainText('2 need you');
  expect((await account.card(job))?.stage).toBe('saved');
  // The extension is asleep while the user reads and types.
  await browser.stopWorker();
  await form.getByLabel(NOTICE, { exact: true }).fill('4');
  await form.getByLabel(WHY, { exact: true }).fill('I use your product.');
  await form.getByRole('button', { name: 'Submit application' }).click();

  await expect(form).toHaveURL(`https://${SITE}/sent`);
  await expect
    .poll(() => account.card(job))
    .toMatchObject({ stage: 'applied', appliedHow: 'extension' });
  await expect(bar(form)).toContainText('marked this job as applied');
  await expect
    .poll(() => account.jobAnswers(job))
    .toMatchObject([
      { question: NOTICE, answer: '4' },
      { question: WHY, answer: 'I use your product.' },
    ]);
});

test('a submit click with no success page: "Did it go through?", and only the user’s Yes marks it applied', async ({
  connected: browser,
  account,
  sites,
}) => {
  const job = account.newJob();
  sites.serve({ [`${SITE}/one`]: onePage(), [`${SITE}/sent`]: onePage() });
  sites.nextFormsAre(`${SITE}/one`);
  const form = await openForm(browser, job);
  await expect(bar(form)).toContainText('2 need you');
  await form.getByLabel(NOTICE, { exact: true }).fill('4');
  await form.getByLabel(WHY, { exact: true }).fill('I use your product.');
  const submit = form.getByRole('button', { name: 'Submit application' });
  await submit.click();
  await expect(form).toHaveURL(`https://${SITE}/sent`);
  const ask = bar(form).getByRole('region', { name: 'Your application' });
  await expect(ask).toHaveCount(0);
  await timePasses(browser);
  await expect(ask).toContainText('Did it go through?');
  await ask.getByRole('button', { name: 'No' }).click();
  await expect(ask).toHaveCount(0);
  expect((await account.card(job))?.stage).toBe('saved');

  // They try again, and close the tab: the question waits in a notification and on the options page.
  await form.getByLabel('First Name').fill('Sam');
  await form.evaluate(() => document.querySelector('form')!.setAttribute('novalidate', ''));
  await submit.click();
  await form.waitForLoadState();
  await form.close();
  await expect.poll(() => shown(browser)).toEqual([expect.stringMatching(/^ask:/)]);
  const options = await browser.open('options.html');
  const open = options.getByRole('region', { name: 'Your application' });
  await expect(open).toContainText('Did it go through?');
  await open.getByRole('button', { name: 'Yes' }).click();
  await expect
    .poll(() => account.card(job))
    .toMatchObject({ stage: 'applied', appliedHow: 'extension' });
  await expect.poll(() => keptRuns(browser)).toEqual([]);
});

test('a thank-you page where the extension may not go: the options page asks instead', async ({
  connected: browser,
  account,
  sites,
}) => {
  const job = account.newJob();
  const elsewhere = 'thanks.example.org/sent';
  sites.serve({ [`${SITE}/one`]: onePage(`https://${elsewhere}`), [elsewhere]: sent });
  sites.nextFormsAre(`${SITE}/one`);
  const form = await openForm(browser, job);
  await expect(bar(form)).toContainText('2 need you');
  await form.getByLabel(NOTICE, { exact: true }).fill('4');
  await form.getByLabel(WHY, { exact: true }).fill('I use your product.');
  await form.getByRole('button', { name: 'Submit application' }).click();
  await expect(form).toHaveURL(`https://${elsewhere}`);
  // Saved as they were typed: nothing waits to be saved.
  await expect
    .poll(() => account.jobAnswers(job))
    .toMatchObject([{ question: NOTICE }, { question: WHY }]);
  await timePasses(browser);
  await expect.poll(() => shown(browser)).toContainEqual(expect.stringMatching(/^ask:/));
  const [ask] = (await shown(browser)).filter((id) => id.startsWith('ask:'));
  const opened = browser.context.waitForEvent('page');
  await clickNotice(browser, ask!);
  const options = (await opened).getByRole('region', { name: / at / });
  await expect(options).toContainText('Did it go through?');
  await options.getByRole('button', { name: 'No' }).click();
  await expect(options).toHaveCount(0);
  // Answered once, it is not asked again when the tab is closed.
  await form.close();
  await expect.poll(() => keptRuns(browser)).toEqual([]);
  expect(await shown(browser)).toEqual([]);
});

test('once the account is disconnected, nothing typed under it is kept', async ({
  connected: browser,
  account,
  sites,
}) => {
  sites.serve({ [`${SITE}/one`]: onePage() });
  sites.nextFormsAre(`${SITE}/one`);
  const form = await openForm(browser, account.newJob());
  await form.getByLabel(NOTICE, { exact: true }).fill('4');
  await expect(bar(form)).toContainText('1 needs you');
  await browser.worker.evaluate(() => chrome.storage.local.remove('connection'));
  await expect.poll(() => keptRuns(browser)).toEqual([]);
  await expect(bar(form)).toHaveCount(0);
});

test('a click on Submit made by a script is not the user’s: nothing is marked applied', async ({
  connected: browser,
  account,
  sites,
}) => {
  const job = account.newJob();
  sites.serve({ [`${SITE}/easy`]: easyPage, [`${SITE}/sent`]: sent });
  sites.nextFormsAre(`${SITE}/easy`);
  const form = await openForm(browser, job);
  await expect(bar(form)).toContainText('Ready for you');
  await form.evaluate(() => document.getElementById('send')!.click());
  await expect(form).toHaveURL(`https://${SITE}/sent`);
  await form.waitForTimeout(500);
  expect((await account.card(job))?.stage).toBe('saved');
});

test('not connected: the web app hears it at once, and nothing is opened', async ({
  extension,
}) => {
  expect(await autofill(extension, '1')).toBe('not_connected');
  expect(extension.context.pages()).toHaveLength(1);
});

test('a copy of a real Lever form, from the click on Autofill to Applied', async ({
  connected: browser,
  account,
  sites,
}) => {
  const copy = realForm('lever', 'skaylink');
  const job = await account.jobOf(copy);
  const { address, pages } = copy;
  const thanks = realForm('lever', 'thanks');
  // The site's own script checks the form and sends it.
  const sends = `<script>{
    const button = document.querySelector('#btn-submit');
    button.type = 'button';
    button.addEventListener('click', () => document.querySelector('#application-form').submit());
  }</script>`;
  sites.serve({
    [address]: () =>
      sites.posts.length === 0 ? pages[address] + sends : thanks.pages[thanks.address]!,
  });
  sites.nextFormsAre(address);
  const form = await openForm(browser, job);
  await expect(bar(form)).toContainText(/\d+ of 16 filled/);
  await expect(form.locator('[name=name]')).toHaveValue('Sam Example');
  await expect(form.locator('[name=email]')).toHaveValue(/e2e-autofill/);
  expect(
    await form.locator('[name=resume]').evaluate((e: HTMLInputElement) => e.files?.[0]?.name),
  ).toBe('Sam_Example.pdf');
  expect(sites.posts).toEqual([]);

  await form
    .locator('[name="cards[f41cc26d-5eba-4924-8920-9e14e35f68ac][field0]"]')
    .fill('1. März');
  await form.locator('#btn-submit').click();
  await expect
    .poll(() => account.card(job))
    .toMatchObject({ stage: 'applied', appliedHow: 'extension' });
  expect(sites.posts).toHaveLength(1);
  await expect
    .poll(() => account.jobAnswers(job))
    .toEqual([expect.objectContaining({ answer: '1. März' })]);
});

const attached = (form: Page) =>
  form.locator('[name=resume]').evaluate((box: HTMLInputElement) => box.files?.length);

/** A Lever form that reads the CV for half a minute: the fill is at work that long. */
function slowForm() {
  const copy = realForm('lever', 'skaylink');
  const html = copy.pages[copy.address]!;
  const script = `<script>{
    const show = (how) => document.querySelectorAll('.resume-upload-working').forEach((e) => (e.style.display = how));
    document.querySelector('#resume-upload-input').addEventListener('change', ({ target }) => {
      show(target.files.length ? 'block' : 'none');
      setTimeout(show, 30_000, 'none');
    });
  }</script>`;
  return {
    ...copy,
    pages: { [copy.address]: html.slice(0, html.lastIndexOf('<script>{')) + script },
  };
}

test('the tab is led to another job’s form while the first is filled: that one gets nothing', async ({
  connected: browser,
  account,
  sites,
}) => {
  const copy = slowForm();
  const other = realForm('lever', 'keyloop');
  const job = await account.jobOf(copy);
  sites.serve({ ...copy.pages, ...other.pages });
  sites.nextFormsAre(copy.address);
  const form = await openForm(browser, job);
  await expect.poll(() => attached(form)).toBe(1);
  await expect(bar(form)).toContainText('Filling the form');
  await form.goto(`https://${other.address}`);
  await expect
    .poll(() => run(account, job))
    .toMatchObject({ state: 'failed', failure: 'tab_closed' });
  await form.waitForTimeout(2000);
  await expect(bar(form)).toHaveCount(0);
  await expect(form.locator('[name=name]')).toHaveValue('');
  await expect(form.locator('[name=email]')).toHaveValue('');
  expect(await attached(form)).toBe(0);
  // Back on the first one, they can go on.
  await form.goto(`https://${copy.address}`);
  await expect(bar(form)).toContainText('you left the form');
  await expect(bar(form).getByRole('button', { name: 'Continue filling' })).toBeVisible();
});

test('another job applied to by hand in the same tab: the first one is not marked as applied', async ({
  connected: browser,
  account,
  sites,
}) => {
  const copy = realForm('lever', 'skaylink');
  const other = realForm('lever', 'keyloop');
  const thanks = realForm('lever', 'thanks');
  const job = await account.jobOf(copy);
  const sends = `<script>{
    const button = document.querySelector('#btn-submit');
    button.type = 'button';
    button.addEventListener('click', () => document.querySelector('#application-form').submit());
  }</script>`;
  sites.serve({
    ...copy.pages,
    [other.address]: () =>
      sites.posts.length === 0 ? other.pages[other.address] + sends : thanks.pages[thanks.address]!,
  });
  sites.nextFormsAre(copy.address);
  const form = await openForm(browser, job);
  await expect(bar(form)).toContainText(/\d+ of 16 filled/);
  await form.goto(`https://${other.address}`);
  await form.locator('[name=name]').fill('Sam');
  await form.locator('#btn-submit').click();
  await expect.poll(() => sites.posts.length).toBe(1);
  await form.waitForTimeout(2000);
  expect((await account.card(job))?.stage).toBe('saved');
  await expect(bar(form)).toHaveCount(0);
});

test('a click on Submit while the form is filled is the user’s too early: the bar says to wait', async ({
  connected: browser,
  account,
  sites,
}) => {
  const copy = slowForm();
  sites.serve(copy.pages);
  sites.nextFormsAre(copy.address);
  const form = await openForm(browser, await account.jobOf(copy));
  await expect(bar(form)).toContainText('Filling the form');
  await form.evaluate(() => {
    document.querySelector<HTMLFormElement>('#application-form')!.noValidate = true;
  });
  await form.locator('#btn-submit').click();
  await expect(bar(form)).toContainText('Still filling. Go on or submit when it is done.');
  // Nothing waits for a thank-you page.
  const alarms = await browser.worker.evaluate(() => chrome.alarms.getAll());
  expect(alarms.filter(({ name }) => name.startsWith('sent:'))).toEqual([]);
  expect(sites.posts).toEqual([]);
});

test('a submit the browser refused, as an answer is missing, is not asked about', async ({
  connected: browser,
  account,
  sites,
}) => {
  sites.serve({ [`${SITE}/one`]: onePage() });
  sites.nextFormsAre(`${SITE}/one`);
  const form = await openForm(browser, account.newJob());
  await expect(bar(form)).toContainText('2 need you');
  await form.getByRole('button', { name: 'Submit application' }).click();
  await form.waitForTimeout(300);
  await timePasses(browser);
  await form.waitForTimeout(1000);
  await expect(bar(form)).not.toContainText('Did it go through?');
});

test('a filled form that was loaded again is empty: the bar says so and fills it on a click', async ({
  connected: browser,
  account,
  sites,
}) => {
  sites.serve({ [`${SITE}/one`]: onePage() });
  sites.nextFormsAre(`${SITE}/one`);
  const form = await openForm(browser, account.newJob());
  await expect(bar(form)).toContainText('2 need you');
  await form.reload();
  await expect(bar(form)).toContainText('This page was loaded again');
  await expect(form.getByLabel('First Name')).toHaveValue('');
  await bar(form).getByRole('button', { name: 'Continue filling' }).click();
  await expect(bar(form)).toContainText('2 need you');
  await expect(form.getByLabel('First Name')).toHaveValue('Sam');
});

test('a form that turns its page without opening a new one: the next page is filled after the click', async ({
  connected: browser,
  account,
  sites,
}) => {
  const last = /<body>(.*)<\/body>/s.exec(secondOfTwo)![1]!;
  sites.serve({
    [`${SITE}/app`]: firstOfTwo('#2').replace(
      '</body>',
      `<template>${last}</template><script>addEventListener('hashchange', () => {
        document.body.innerHTML = document.querySelector('template').innerHTML;
      })</script></body>`,
    ),
  });
  sites.nextFormsAre(`${SITE}/app`);
  const form = await openForm(browser, account.newJob());
  await expect(bar(form)).toContainText('press Next yourself');
  await form.getByRole('button', { name: 'Next' }).click();
  await expect(bar(form)).toContainText('Ready for you to review and submit');
  await expect(bar(form)).toContainText('4 of 4 filled');
});

for (const [how, page] of [
  ['a new page', traps.continueSubmits],
  [
    'the same page',
    traps.nextFetches.replace(
      'new FormData(this.form) })',
      "new FormData(this.form) }).then(() => (document.body.innerHTML = '<h1>Thank you for applying</h1>'))",
    ),
  ],
] as const)
  test(`the user's Continue or Next was the send button, thanks on ${how}: the job is applied to`, async ({
    connected: browser,
    account,
    sites,
  }) => {
    const job = account.newJob();
    sites.serve({ [`${SITE}/app`]: page, [`${SITE}/sent`]: sent });
    sites.nextFormsAre(`${SITE}/app`);
    const form = await openForm(browser, job);
    await expect(bar(form)).toContainText('press Next yourself');
    await form.getByRole('button', { name: /^(Next|Continue)$/ }).click();
    await expect(bar(form)).toContainText('Applied');
    await expect.poll(async () => (await account.card(job))?.stage).toBe('applied');
  });

test('what the user typed is saved, and not shown on another site the tab is led to', async ({
  connected: browser,
  account,
  sites,
}) => {
  sites.serve({
    [`${SITE}/one`]: onePage(),
    'job-boards.greenhouse.io/example': noForm,
  });
  sites.nextFormsAre(`${SITE}/one`);
  const job = account.newJob();
  const form = await openForm(browser, job);
  await expect(bar(form)).toContainText('2 need you');
  await form.getByLabel(NOTICE, { exact: true }).fill('4');
  await form.getByLabel(WHY, { exact: true }).fill('I use your product.');
  await form.getByLabel(WHY, { exact: true }).press('Tab');
  await expect(bar(form)).toContainText('Saved · Undo');
  await form.goto('https://job-boards.greenhouse.io/example');
  await form.waitForTimeout(2000);
  await expect(bar(form)).toHaveCount(0);
  expect(await account.jobAnswers(job)).toMatchObject([
    { question: NOTICE, answer: '4' },
    { question: WHY, answer: 'I use your product.' },
  ]);
  // Nothing is asked: the answers are saved, and the form was not sent.
  expect(await shown(browser)).not.toContainEqual(expect.stringMatching(/^ask:/));
});

test('the extension is updated while it fills: the page says so once', async ({
  connected: browser,
  account,
  sites,
}) => {
  const copy = slowForm();
  sites.serve(copy.pages);
  sites.nextFormsAre(copy.address);
  const form = await openForm(browser, await account.jobOf(copy));
  await expect.poll(() => attached(form)).toBe(1);
  await expect(bar(form)).toContainText('Filling the form');
  await browser.worker.evaluate(() => chrome.runtime.reload()).catch(() => undefined);
  await expect(bar(form)).toContainText('The Joblify extension was updated', { timeout: 50_000 });
});
