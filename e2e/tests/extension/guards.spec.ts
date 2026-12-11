import { bar, openForm, SITE } from './autofill.js';
import { expect, test } from './fixture.js';
import { NOTICE, onePage, WHY } from './forms.js';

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

test('answers the user turned down are not offered again', async ({
  connected: browser,
  account,
  sites,
}) => {
  sites.serve({ [`${SITE}/one`]: onePage() });
  sites.nextFormsAre(`${SITE}/one`);
  const form = await openForm(browser, account.newJob());
  await expect(bar(form)).toContainText('2 need you');
  await form.getByLabel(NOTICE).fill('4');
  await form.getByLabel(WHY).fill('I use your product.');
  const offer = bar(form).getByRole('region', { name: 'New answers' });
  await expect(offer).toContainText('Save 2 new answers to Jobfily?');
  await offer.getByRole('button', { name: 'Don’t save' }).click();
  await expect(offer).toHaveCount(0);
  // A new answer is offered, and the one turned down does not come back with it.
  await form.getByLabel(NOTICE).fill('6');
  await expect(bar(form)).toContainText('Save 1 new answer to Jobfily?');
  await expect(bar(form)).not.toContainText('I use your product.');
});
