import { bar, openForm, SITE } from './autofill.js';
import { expect, test } from './fixture.js';
import { NOTICE, onePage } from './forms.js';

// What keeps the user's account, and their say, apart from the pages the extension is on.

test.use({ extraHosts: [`https://${SITE}/*`] });

test('a script in the form’s page cannot read the connection’s tokens, not even as the extension’s own', async ({
  connected: browser,
  account,
  sites,
}) => {
  sites.serve({ [`${SITE}/one`]: onePage() });
  sites.nextFormsAre(`${SITE}/one`);
  const form = await openForm(browser, account.newJob());
  await expect(bar(form)).toContainText('2 need you');
  // The worker can read them: there is something to keep from the page.
  const kept = await browser.worker.evaluate(async () =>
    Object.keys(await chrome.storage.local.get(null)),
  );
  expect(kept).toContain('connection');
  const read = await browser.worker.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url });
    const [done] = await chrome.scripting.executeScript({
      target: { tabId: tab!.id! },
      func: () =>
        chrome.storage.local.get(null).then(
          (found) => Object.keys(found),
          () => 'refused',
        ),
    });
    return done!.result;
  }, `https://${SITE}/one`);
  expect(read).toBe('refused');
});

test('an answer taken back with Undo is not saved again until the user changes it', async ({
  connected: browser,
  account,
  sites,
}) => {
  sites.serve({ [`${SITE}/one`]: onePage() });
  sites.nextFormsAre(`${SITE}/one`);
  const job = account.newJob();
  const form = await openForm(browser, job);
  await expect(bar(form)).toContainText('2 need you');
  await form.getByLabel(NOTICE, { exact: true }).fill('4');
  await form.getByLabel(NOTICE, { exact: true }).press('Tab');
  await expect.poll(() => account.jobAnswers(job)).toHaveLength(1);
  await bar(form)
    .getByRole('button', { name: /^Undo saving/ })
    .click();
  await expect.poll(() => account.jobAnswers(job)).toEqual([]);
  await form.getByLabel(NOTICE, { exact: true }).focus();
  await form.getByLabel(NOTICE, { exact: true }).press('Tab');
  await form.waitForTimeout(1500);
  expect(await account.jobAnswers(job)).toEqual([]);
  await form.getByLabel(NOTICE, { exact: true }).fill('6');
  await form.getByLabel(NOTICE, { exact: true }).press('Tab');
  await expect
    .poll(() => account.jobAnswers(job))
    .toMatchObject([{ question: NOTICE, answer: '6' }]);
});
