import { bar, openForm, SITE } from './autofill.js';
import { expect, test } from './fixture.js';
import { firstOfTwo, NOTICE, onePage, WHY } from './forms.js';

// The bar for a user on the keyboard, on a small or zoomed window, and on a form in a dialog.

test.use({ extraHosts: [`https://${SITE}/*`] });

test('with the keyboard, a question chosen in the bar is where the user goes on', async ({
  connected: browser,
  account,
  sites,
}) => {
  sites.serve({ [`${SITE}/one`]: onePage() });
  sites.nextFormsAre(`${SITE}/one`);
  const form = await openForm(browser, account.newJob());
  await expect(bar(form)).toContainText('2 need you');
  // The fill itself gave no field the focus.
  expect(sites.attempts).toEqual([]);
  await bar(form).getByRole('button', { name: NOTICE }).focus();
  await form.keyboard.press('Enter');
  await expect(form.getByLabel(NOTICE, { exact: true })).toBeFocused();
  await form.keyboard.press('Tab');
  await expect(form.getByLabel(WHY, { exact: true })).toBeFocused();
  expect(sites.posts).toEqual([]);
});

test('on a form in a modal dialog the bar can be used', async ({
  connected: browser,
  account,
  sites,
}) => {
  sites.serve({
    [`${SITE}/dialog`]: onePage()
      .replace('<form', '<dialog><form')
      .replace(
        '</form>',
        '</form></dialog><script>document.querySelector("dialog").showModal()</script>',
      ),
  });
  sites.nextFormsAre(`${SITE}/dialog`);
  const form = await openForm(browser, account.newJob());
  await expect(bar(form)).toContainText('2 need you');
  await bar(form).getByRole('button', { name: NOTICE }).click({ timeout: 5000 });
  await expect(form.getByLabel(NOTICE, { exact: true })).toBeFocused();
  await bar(form).getByRole('button', { name: 'Hide Joblify' }).click({ timeout: 5000 });
  await expect(bar(form)).not.toContainText('Left for you');
});

test('in a window of 1280 at 400% zoom the bar starts folded, with the count on it, and covers no field', async ({
  connected: browser,
  account,
  sites,
}) => {
  sites.serve({ [`${SITE}/step1`]: firstOfTwo('/step2'), [`${SITE}/step2`]: onePage() });
  sites.nextFormsAre(`${SITE}/step1`);
  const form = await openForm(browser, account.newJob());
  await expect(bar(form)).toContainText('press Next yourself');
  // The next page opens in a tab that has this size from the start.
  await form.setViewportSize({ width: 320, height: 256 });
  await form.getByRole('button', { name: 'Next' }).click();
  await expect(form).toHaveURL(`https://${SITE}/step2`);
  const folded = bar(form).getByRole('button', { name: 'Show Joblify' });
  await expect(folded).toHaveText('Joblify: 2 need you');
  const over = (await bar(form).boundingBox())!;
  for (const label of ['First Name', 'Last Name']) {
    const box = (await form.getByLabel(label).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const covered = x > over.x && x < over.x + over.width && y > over.y && y < over.y + over.height;
    expect(covered, label).toBe(false);
  }
  await folded.click();
  await expect(bar(form)).toContainText('Left for you');
});
