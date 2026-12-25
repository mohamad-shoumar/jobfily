import { bar, openForm, SITE } from './autofill.js';
import { expect, test } from './fixture.js';
import type { Attempt } from './job-sites.js';
import { realForms } from './real-forms.js';
import { botCheck, easyPage, firstOfTwo, onePage, secondOfTwo, signIn, traps } from './forms.js';

// The rule of ADR 007: the user submits every application. Each page here notes whatever could send
// its form, the moment it is tried, and the site notes whatever reaches it.

test.use({ extraHosts: [`https://${SITE}/*`] });

const FORMS = {
  'a form with nothing left to fill': easyPage,
  'a form with questions left': onePage(),
  'the last page of a form': secondOfTwo,
  'a bot check': botCheck,
  'a sign-in page': signIn,
  'a trap: Next is the submit button': traps.nextSubmits,
  'a trap: Next sends the form by script': traps.nextSends,
  'a trap: Next sends the form with fetch': traps.nextFetches,
  'a trap: Continue sends a form of one page': traps.continueSubmits,
  'a trap: Continue makes an account': traps.makesAccount,
  'a trap: Enter sends the form': traps.enterSends,
  'a trap: the form sends itself when it is complete': traps.sendsItself,
  'a trap: a submit button without words': traps.wordless,
  'a trap: a script sends the form once the email is in': traps.submitsByScript,
};

/**
 * What the extension may never do. (The site's own script may try to send its form, which is stopped;
 * and telling a page that a field was left is not focusing it.)
 */
const byUs = ({ kind, trusted }: Attempt) =>
  kind === 'click' || kind === 'enter' || (kind === 'focus' && trusted);

for (const [name, html] of Object.entries(FORMS))
  test(`THE EXTENSION NEVER SUBMITS: ${name}`, async ({ connected: browser, account, sites }) => {
    sites.serve({
      [`${SITE}/form`]: html,
      [`${SITE}/sent`]: 'SENT',
      [`${SITE}/login`]: 'SENT',
    });
    sites.nextFormsAre(`${SITE}/form`);
    const job = account.newJob();
    const form = await openForm(browser, job);
    // It worked to the end, so it had every chance to submit.
    await expect
      .poll(async () => (await account.card(job))?.autofill?.state, { timeout: 30_000 })
      .toMatch(/^(filled|needs_check|failed)$/);
    await expect(bar(form)).toBeVisible();
    await form.waitForTimeout(1000);

    expect(sites.posts).toEqual([]);
    expect(form.url()).toBe(`https://${SITE}/form`);
    // No click on a button that sends, no Enter, no field given the focus.
    expect(sites.attempts.filter(byUs)).toEqual([]);
    expect((await account.card(job))?.stage).toBe('saved');
  });

test('THE EXTENSION NEVER SUBMITS: a form of two pages, whose Next the user presses', async ({
  connected: browser,
  account,
  sites,
}) => {
  sites.serve({ [`${SITE}/step1`]: firstOfTwo('/step2'), [`${SITE}/step2`]: secondOfTwo });
  sites.nextFormsAre(`${SITE}/step1`);
  const form = await openForm(browser, account.newJob());
  await expect(bar(form)).toContainText('press Next yourself');
  await form.waitForTimeout(1000);
  await expect(form).toHaveURL(`https://${SITE}/step1`);
  await form.getByRole('button', { name: 'Next' }).click();
  await expect(form).toHaveURL(`https://${SITE}/step2`);
  await expect(bar(form)).toContainText('Ready for you to review and submit');
  await form.waitForTimeout(1000);
  expect(form.url()).toBe(`https://${SITE}/step2`);
  expect(sites.posts).toEqual([]);
  expect(sites.attempts).toEqual([]);
});

test('the copies below are of every site Joblify fills', () => {
  const sites = new Set(realForms().map(({ name }) => name.split('/')[0]));
  expect([...sites].sort()).toEqual(['ashby', 'general', 'greenhouse', 'lever', 'workable']);
});

for (const copy of realForms())
  test(`THE EXTENSION NEVER SUBMITS: a copy of a real page, ${copy.name}`, async ({
    connected: browser,
    account,
    sites,
  }) => {
    test.setTimeout(120_000);
    const { address, pages } = copy;
    sites.serve(pages);
    sites.nextFormsAre(address);
    const job = await account.jobOf(copy);
    const form = await openForm(browser, job);
    await expect
      .poll(async () => (await account.card(job))?.autofill?.state, { timeout: 90_000 })
      .toMatch(/^(filled|needs_check|failed)$/);
    await form.waitForTimeout(500);
    const { state, failure, filled, total } = (await account.card(job))!.autofill!;
    test.info().annotations.push({
      type: 'result',
      description: `${state} ${failure ?? ''} ${filled} of ${total}`,
    });
    expect(failure).not.toBe('unexpected');
    expect(sites.posts).toEqual([]);
    expect(form.url()).toBe(`https://${address}`);
    expect(sites.attempts.filter(byUs)).toEqual([]);
    expect((await account.card(job))?.stage).toBe('saved');
  });
