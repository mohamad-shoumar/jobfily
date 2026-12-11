/// <reference lib="dom" />
import { expect, type Locator, type Page, test } from '@playwright/test';
import { AUTOFILL_FAILURES, type AutofillFailure } from '../../packages/shared/src/autofill.js';
import type { MyShortlistResponse } from '../../packages/shared/src/me.js';
import type { ApplicationsResponse } from '../../packages/shared/src/tracker.js';
import { header, jobs, onboard, scrollsSideways, signIn } from './app.js';
import {
  answerNext,
  asked,
  installExtension,
  keepAnswer,
  report,
  reportApplied,
} from './autofill-stand-in.js';
import { webUrl } from './mail.js';

// Autofill as the web app shows it: the button, what the extension answers, and how a fill goes, read
// from the api. The api never hears from a real extension here (autofill-stand-in.ts).

const column = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const saved = (page: Page, title: string) =>
  column(page, 'Saved').getByRole('article', { name: title, exact: true });
const button = (within: Locator, name: string | RegExp) => within.getByRole('button', { name });
const announced = (page: Page) => page.getByRole('status', { name: 'Autofill' });

/** Signs a new made-up user in, opens their shortlist and gives back their email. */
async function newUser(page: Page, name: string): Promise<string> {
  const email = `e2e-autofill-${name}-${Date.now()}@example.com`;
  await signIn(page, email);
  await onboard(page);
  return email;
}

const titleOf = async (row: Locator) => (await row.getByRole('heading').textContent())!.trim();

/** Clicks Autofill on the nth row, and waits until its job is on the tracker. */
async function fillNth(page: Page, nth: number) {
  const row = jobs(page).nth(nth);
  const title = await titleOf(row);
  const kept = page.waitForResponse((r) => r.request().method() === 'PUT' && r.ok());
  await button(row, `Autofill: ${title}`).click();
  await expect(button(row, `Filling…: ${title}`)).toBeVisible();
  await kept;
  return { row, title, jobId: (await asked(page)).at(-1)! };
}

const openTracker = (page: Page) => header(page).getByRole('link', { name: 'Tracker' }).click();

/** The user comes back to this tab. */
const lookAgain = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));

test('Autofill on a row saves the job, follows the fill, and lets you mark it applied', async ({
  page,
}) => {
  await installExtension(page);
  const email = await newUser(page, 'row');
  const { row, title, jobId } = await fillNth(page, 0);
  await expect(button(row, `Saved: ${title}`)).toBeVisible();
  expect(await asked(page)).toEqual([jobId]);

  await report(email, jobId, { state: 'filling', filled: 5, total: 17 });
  await expect(row).toContainText('5 of 17 filled so far');
  const left = ['Notice period?', 'Why do you want to work here?', 'Pronouns'];
  await report(email, jobId, { state: 'filled', filled: 14, total: 17, needsYou: left });
  await expect(row).toContainText('14 of 17 filled, 3 need you');
  await expect(announced(page)).toHaveText(`${title}: 14 of 17 filled, 3 need you`);

  // In the drawer too, with the questions left.
  await button(row, title).first().click();
  const drawer = page.getByRole('dialog', { name: title, exact: true });
  await expect(drawer).toContainText('14 of 17 filled, 3 need you');
  await drawer.getByText('3 questions left for you').click();
  await expect(drawer.getByText('Notice period?')).toBeVisible();
  await button(drawer, 'Mark applied').click();
  await expect(drawer).toContainText('Applied');
  await expect(button(drawer, 'Mark applied')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(row).toContainText('Applied');
  await expect(button(row, /Autofill|Fill again/)).toHaveCount(0);

  await openTracker(page);
  await expect(column(page, 'Applied').getByRole('article', { name: title })).toBeVisible();
});

test('from the drawer and from the card: the same button, the same state', async ({ page }) => {
  await installExtension(page);
  const email = await newUser(page, 'drawer');
  const row = jobs(page).nth(1);
  const title = await titleOf(row);
  await button(row, title).first().click();
  const drawer = page.getByRole('dialog', { name: title, exact: true });
  const kept = page.waitForResponse((r) => r.request().method() === 'PUT' && r.ok());
  await button(drawer, 'Autofill').click();
  await expect(button(drawer, 'Filling…')).toBeVisible();
  await kept;
  const [jobId] = await asked(page);
  await page.keyboard.press('Escape');

  // Before the extension has said a word, the tracker knows it is filling.
  await openTracker(page);
  const card = saved(page, title);
  await expect(button(card, 'Filling…')).toBeVisible();
  await report(email, jobId!, { state: 'needs_check' });
  await expect(card).toContainText('Solve the check on the page, then click Continue filling');
  await keepAnswer(email, jobId!, 'Why us?', 'Because of the boats.');
  await report(email, jobId!, { state: 'filled', filled: 3, total: 4, needsYou: ['Pronouns'] });
  await expect(card).toContainText('3 of 4 filled, 1 needs you');
  await expect(card.getByText('Pronouns')).toBeHidden();
  await card.getByText('1 question left for you').click();
  await expect(card.getByText('Pronouns')).toBeVisible();
  await card.getByText(/1 answer for/).click();
  await expect(card.getByText('Because of the boats.')).toBeVisible();
  await expect(button(card, 'Mark applied')).toBeVisible();

  // The same after a reload, from the api alone.
  await page.reload();
  await expect(card).toContainText('3 of 4 filled, 1 needs you');
  await header(page).getByRole('link', { name: 'Shortlist' }).click();
  await expect(jobs(page).nth(1)).toContainText('3 of 4 filled, 1 needs you');
});

test('taking back a saved job that holds answers asks first, from the row and from the drawer', async ({
  page,
}) => {
  await installExtension(page);
  const email = await newUser(page, 'take-back');
  const { row, title, jobId } = await fillNth(page, 0);
  await report(email, jobId, { state: 'filled', filled: 2, total: 2 });
  await expect(row).toContainText('ready for you');
  await keepAnswer(email, jobId, 'Why us?', 'Because of the boats.');
  const read = page.waitForResponse((r) => r.url().endsWith('/api/me/applications') && r.ok());
  await lookAgain(page);
  await read;

  const question = page.getByRole('dialog', {
    name: 'Remove this job and the answers kept for it?',
  });
  const bookmark = button(row, `Saved: ${title}`);
  await bookmark.click();
  await expect(question).toContainText('cannot be undone');
  await page.keyboard.press('Escape');
  await expect(question).toBeHidden();
  await expect(bookmark).toBeFocused();

  await button(row, title).first().click();
  const drawer = page.getByRole('dialog', { name: title, exact: true });
  await button(drawer, 'Saved').click();
  await expect(button(question, 'Keep')).toBeFocused();
  await button(question, 'Keep').click();
  await expect(button(drawer, 'Saved')).toBeVisible();
  await page.keyboard.press('Escape');

  const removed = page.waitForResponse((r) => r.request().method() === 'DELETE' && r.ok());
  await bookmark.click();
  await button(question, 'Yes, remove').click();
  await removed;
  await expect(button(row, `Save: ${title}`)).toBeVisible();
});

test('two jobs at once, each with its own state; nothing is asked once both are done', async ({
  page,
}) => {
  await installExtension(page);
  const email = await newUser(page, 'two');
  const a = await fillNth(page, 0);
  const b = await fillNth(page, 1);
  expect(a.jobId).not.toBe(b.jobId);
  await report(email, a.jobId, { state: 'filled', filled: 6, total: 6 });
  await report(email, b.jobId, { state: 'filling', filled: 1, total: 8 });
  await expect(a.row).toContainText('Filled: ready for you to review and submit');
  await expect(b.row).toContainText('1 of 8 filled so far');
  await report(email, b.jobId, { state: 'filled', filled: 8, total: 8 });
  await expect(b.row).toContainText('Filled: ready for you to review and submit');

  let lists = 0;
  page.on('request', (r) => (lists += r.url().endsWith('/api/me/applications') ? 1 : 0));
  await page.waitForTimeout(5_000);
  expect(lists).toBe(0);
});

test('every failure in plain words; Retry starts again, and never shows the old failure', async ({
  page,
}) => {
  const words: Record<AutofillFailure, string> = {
    job_closed: 'no longer open',
    no_form: 'No application form was found',
    sign_in_needed: 'This site needs an account: not supported yet',
    timed_out: 'took too long',
    no_access: 'may not fill forms on this site',
    tab_closed: 'tab was closed',
    unexpected: 'went wrong',
  };
  await installExtension(page);
  const email = await newUser(page, 'failures');
  const { title, jobId } = await fillNth(page, 0);
  await openTracker(page);
  const card = saved(page, title);
  for (const [i, failure] of AUTOFILL_FAILURES.entries()) {
    await report(email, jobId, { state: 'failed', failure, filled: 1, total: 4 });
    await expect(card, failure).toContainText(words[failure]);
    await expect(button(card, 'Mark applied'), failure).toBeVisible();
    await expect(card.getByRole('link', { name: /^Open the posting/ }), failure).toHaveCount(
      failure === 'no_form' || failure === 'sign_in_needed' ? 1 : 0,
    );
    await expect(button(card, 'Move to Closed'), failure).toHaveCount(
      failure === 'job_closed' ? 1 : 0,
    );
    await button(card, 'Retry').click();
    await expect(button(card, 'Filling…')).toBeVisible();
    expect(await asked(page)).toHaveLength(i + 2);
  }
  // Two rounds of asking the api later, the old failure has not come back.
  await page.waitForTimeout(4_500);
  await expect(button(card, 'Filling…')).toBeVisible();
});

test('a closed job moves to Closed with its reason, from the card and from the shortlist', async ({
  page,
}) => {
  await installExtension(page);
  const email = await newUser(page, 'closed');
  const a = await fillNth(page, 0);
  const b = await fillNth(page, 1);
  for (const { jobId } of [a, b])
    await report(email, jobId, { state: 'failed', failure: 'job_closed' });
  await button(a.row, `Move to Closed: ${a.title}`).click();
  await expect(a.row).toContainText('Closed');

  await openTracker(page);
  await button(saved(page, b.title), 'Move to Closed').click();
  await expect(saved(page, b.title)).toHaveCount(0);
  const closed = column(page, 'Closed');
  await closed.getByRole('button', { name: /^Closed/ }).click();
  for (const { title } of [a, b])
    await expect(closed.getByRole('article', { name: title, exact: true })).toContainText(
      'The job closed',
    );
});

test('a job the extension marked applied moves to Applied when you look at the tracker again', async ({
  page,
}) => {
  await installExtension(page);
  const email = await newUser(page, 'elsewhere');
  const { row, title, jobId } = await fillNth(page, 0);
  await report(email, jobId, { state: 'filled', filled: 2, total: 2 });
  await expect(row).toContainText('ready for you');
  await openTracker(page);
  await expect(saved(page, title)).toContainText('ready for you');
  await button(saved(page, title), 'Fill again').focus();
  await reportApplied(email, jobId);
  await lookAgain(page);
  const applied = column(page, 'Applied').getByRole('article', { name: title, exact: true });
  await expect(applied).toBeVisible();
  await expect(page.getByRole('status', { name: 'Tracker' })).toHaveText(`${title} is in Applied.`);
  await expect(applied, 'the keyboard stays with the card').toBeFocused();

  await header(page).getByRole('link', { name: 'Shortlist' }).click();
  await expect(row).toContainText('Applied');
});

test('a move made while the tracker is being read is not undone by what was read', async ({
  page,
}) => {
  await installExtension(page);
  const email = await newUser(page, 'race');
  const { title, jobId } = await fillNth(page, 0);
  await report(email, jobId, { state: 'filled', filled: 2, total: 2 });
  await openTracker(page);
  await expect(saved(page, title)).toContainText('ready for you');
  let held: (() => void) | undefined;
  const reading = new Promise<void>((reached) => {
    void page.route(
      '**/api/me/applications',
      async (route) => {
        const answer = await route.fetch();
        reached();
        await new Promise<void>((go) => (held = go));
        await route.fulfill({ response: answer });
      },
      { times: 1 },
    );
  });
  await lookAgain(page);
  await reading;
  await button(saved(page, title), 'Mark applied').click();
  const reread = page.waitForResponse((r) => r.url().endsWith('/api/me/applications'));
  held!();
  await reread;
  await expect(saved(page, title)).toHaveCount(0);
  await page.waitForTimeout(500);
  await expect(column(page, 'Applied').getByRole('article', { name: title })).toBeVisible();
});

test('not connected: the job is saved, and Connect starts connecting', async ({ page }) => {
  await installExtension(page, { connected: false, reply: 'not_connected' });
  await newUser(page, 'unconnected');
  const row = jobs(page).first();
  const title = await titleOf(row);
  await button(row, `Autofill: ${title}`).click();
  await expect(row).toContainText('The extension is not connected to your account.');
  await expect(announced(page)).toContainText('not connected');
  await expect(button(row, `Saved: ${title}`)).toBeVisible();
  await button(row, `Connect: ${title}`).click();
  await expect(page).toHaveURL(`${webUrl()}/account?connecting`);
});

test('an extension that could not start, or is at it already, says so', async ({ page }) => {
  await installExtension(page, { reply: 'failed' });
  await newUser(page, 'not-started');
  const row = jobs(page).first();
  const title = await titleOf(row);
  await button(row, `Autofill: ${title}`).click();
  await expect(row).toContainText('could not start');
  await answerNext(page, 'already_filling');
  await button(row, `Retry: ${title}`).click();
  await expect(row).toContainText('already being filled');
  await expect(button(row, `Filling…: ${title}`)).toBeVisible();
});

test('without the extension: the steps to load it, from the keyboard, with this address in them', async ({
  page,
}) => {
  await newUser(page, 'none');
  const row = jobs(page).first();
  const title = await titleOf(row);
  const autofill = button(row, `Autofill: ${title}`);
  await autofill.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Install the extension' });
  await expect(dialog).toContainText('never submits');
  await expect(dialog).toContainText(new RegExp(`JOBFILY_ORIGIN='?${webUrl()}`));
  await expect(dialog).toContainText('Load unpacked');
  await expect(button(row, `Save: ${title}`), 'nothing was saved').toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(autofill).toBeFocused();

  // Installed since: the page has to be loaded again to see it, which the dialog does.
  await page.keyboard.press('Enter');
  await installExtension(page);
  await button(dialog, 'Reload this page').click();
  await fillNth(page, 0);
});

test('only an open tab asks: a hidden one stops, and asks at once when it is back', async ({
  page,
}) => {
  await installExtension(page);
  const email = await newUser(page, 'hidden');
  const { row, jobId } = await fillNth(page, 0);
  const show = (state: 'hidden' | 'visible') =>
    page.evaluate((s) => {
      Object.defineProperty(document, 'visibilityState', { value: s, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await show('hidden');
  let lists = 0;
  page.on('request', (r) => (lists += r.url().endsWith('/api/me/applications') ? 1 : 0));
  await page.waitForTimeout(5_000);
  expect(lists).toBe(0);
  await report(email, jobId, { state: 'filled', filled: 2, total: 2 });
  await show('visible');
  await expect(row).toContainText('ready for you', { timeout: 1_500 });
});

for (const [name, userAgent, words] of [
  [
    'Firefox',
    'Mozilla/5.0 (X11; Linux x86_64; rv:147.0) Gecko/20100101 Firefox/147.0',
    'Autofill needs Chrome',
  ],
  [
    'a phone',
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Mobile Safari/537.36',
    'Autofill needs a computer',
  ],
] as const)
  test.describe(`in ${name}`, () => {
    test.use({ userAgent });

    test('the button says it cannot run here, and why', async ({ page }) => {
      await newUser(page, name.replace(' ', '-').toLowerCase());
      const row = jobs(page).first();
      await button(row, `${words}: ${await titleOf(row)}`).click();
      const dialog = page.getByRole('dialog', { name: words });
      await expect(dialog).toContainText('Chrome, Edge, Brave or Arc on a computer');
      await expect(dialog).not.toContainText('Load unpacked');
      await button(dialog, 'Close').click();
      await expect(dialog).toHaveCount(0);
    });
  });

for (const [width, height] of [
  [360, 740],
  [1280, 860],
] as const)
  test(`at ${width} px the drawer's buttons stay in their lines, and nothing scrolls sideways`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await installExtension(page);
    // The first job has a long title, with a word longer than a phone is wide.
    const long =
      'Senior Staff Engineer, Donaudampfschifffahrtselektrizitätenhauptbetriebswerk (m/f/d) - Remote';
    await page.route('**/api/me/shortlist', async (route) => {
      const answer = await route.fetch();
      const body = (await answer.json()) as MyShortlistResponse;
      body.jobs[0]!.title = long;
      await route.fulfill({ response: answer, json: body });
    });
    await page.route('**/api/me/applications', async (route) => {
      const answer = await route.fetch();
      const body = (await answer.json()) as ApplicationsResponse;
      for (const card of body.applications) card.title = long;
      await route.fulfill({ response: answer, json: body });
    });
    const email = await newUser(page, `layout-${width}`);
    const { row, title, jobId } = await fillNth(page, 0);
    await button(row, title).first().click();
    const drawer = page.getByRole('dialog', { name: title, exact: true });
    const top = async (name: string) => (await button(drawer, name).boundingBox())!.y;
    const oneLine = async () => {
      const line = await top('Saved');
      expect(await top('Not for me')).toBe(line);
      expect(await top('Next job')).toBe(line);
    };
    await oneLine();
    for (const failure of ['sign_in_needed', 'job_closed', 'no_access'] as const) {
      await report(email, jobId, { state: 'failed', failure });
      await expect(button(drawer, 'Retry')).toBeVisible();
      await oneLine();
      expect(await drawer.evaluate((d) => d.scrollWidth - d.clientWidth)).toBe(0);
      await button(drawer, 'Retry').click();
    }
    await report(email, jobId, { state: 'failed', failure: 'job_closed' });
    await expect(button(drawer, 'Retry')).toBeVisible();
    await page.keyboard.press('Escape');
    expect(await scrollsSideways(page), 'the shortlist').toBe(false);
    await openTracker(page);
    await expect(saved(page, title)).toContainText('no longer open');
    expect(await scrollsSideways(page), 'the tracker').toBe(false);
  });
