import { expect, type Page, test } from '@playwright/test';
import { header, hideFirst, jobs, onboard, signIn } from './app.js';
import { linkFromApiLog, webUrl } from './mail.js';

const column = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const card = (page: Page, title: string) => page.getByRole('article', { name: title, exact: true });

/** The title of the nth job on the shortlist. */
const titleOf = async (page: Page, nth: number) =>
  (await jobs(page).nth(nth).getByRole('heading').textContent())!.trim();

/** Signs a new made-up user in and opens their shortlist. */
async function newUser(page: Page, name: string): Promise<void> {
  await signIn(page, `e2e-${name}-${Date.now()}@example.com`);
  await onboard(page);
}

/** Saves the nth job from its row and gives back its title. */
async function saveNth(page: Page, nth: number): Promise<string> {
  const title = await titleOf(page, nth);
  const answered = page.waitForResponse((r) => r.request().method() === 'PUT' && r.ok());
  await jobs(page)
    .nth(nth)
    .getByRole('button', { name: `Save: ${title}` })
    .click();
  await answered;
  await expect(
    jobs(page)
      .nth(nth)
      .getByRole('button', { name: `Saved: ${title}` }),
  ).toBeVisible();
  return title;
}

/** Waits until the api has kept the last move, not just until the page shows it. */
const kept = (page: Page, title: string, stage: string) =>
  expect(page.getByRole('status', { name: 'Tracker' })).toContainText(`${title} is in ${stage}`);

/** Makes the api slow to answer a Save, a move or a removal. */
const slowWrites = (page: Page) =>
  page.route('**/api/me/applications/*', async (route) => {
    await new Promise((done) => setTimeout(done, 1_000));
    await route.continue();
  });

const openTracker = async (page: Page) => {
  await header(page).getByRole('link', { name: 'Tracker' }).click();
  await expect(page).toHaveURL(`${webUrl()}/tracker`);
  await expect(page).toHaveTitle('Tracker · Joblify');
};

test('save a job from the shortlist, mark it applied, move it on, and remove it', async ({
  page,
}) => {
  await newUser(page, 'tracker');
  await openTracker(page);
  await expect(page.getByRole('main')).toContainText('Save a job from your shortlist');

  await header(page).getByRole('link', { name: 'Shortlist' }).click();
  const title = await saveNth(page, 0);
  const href = await jobs(page).nth(0).getByRole('link').getAttribute('href');
  await openTracker(page);
  const saved = column(page, 'Saved').getByRole('article', { name: title, exact: true });
  await expect(saved).toContainText(/Saved \d{1,2} [A-Z][a-z]{2}/);
  await expect(saved.getByRole('link')).toHaveAttribute('href', href!);
  await expect(saved.getByRole('link')).toHaveAttribute('target', '_blank');

  await saved.getByRole('button', { name: 'Mark applied' }).click();
  const applied = column(page, 'Applied').getByRole('article', { name: title, exact: true });
  await expect(applied).toContainText(/Applied \d{1,2} [A-Z][a-z]{2}/);
  await expect(applied.getByRole('button', { name: 'Mark applied' })).toHaveCount(0);
  await kept(page, title, 'Applied');

  // With the keyboard alone: open the menu, go to Interviewing, pick it.
  await applied.getByRole('button', { name: /^Move/ }).press('Enter');
  const interviewing = applied.getByRole('button', { name: 'Interviewing' });
  await expect(interviewing).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(interviewing).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(
    column(page, 'Interviewing').getByRole('article', { name: title, exact: true }),
  ).toBeVisible();

  // The same after a reload, and the shortlist says where it stands.
  await kept(page, title, 'Interviewing');
  await page.reload();
  const again = column(page, 'Interviewing').getByRole('article', { name: title, exact: true });
  await expect(again).toContainText(/Applied \d{1,2} [A-Z][a-z]{2}/);
  await header(page).getByRole('link', { name: 'Shortlist' }).click();
  await expect(jobs(page).nth(0)).toContainText('Interviewing');
  await expect(
    jobs(page)
      .nth(0)
      .getByRole('button', { name: /^Saved?:/ }),
  ).toHaveCount(0);

  // A card that was applied to asks before it goes.
  await openTracker(page);
  await again.getByRole('button', { name: 'Remove' }).click();
  await expect(again).toContainText('cannot be undone');
  await again.getByRole('button', { name: 'Keep' }).click();
  await expect(again.getByRole('button', { name: /^Move/ })).toBeVisible();
  await again.getByRole('button', { name: 'Remove' }).click();
  await again.getByRole('button', { name: 'Yes, remove' }).click();
  await expect(card(page, title)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('main')).toContainText('Save a job from your shortlist');
});

test('Save in the job drawer adds the job, and a second click undoes it', async ({ page }) => {
  await newUser(page, 'tracker-drawer');
  const title = await titleOf(page, 1);
  await jobs(page).nth(1).getByRole('button', { name: title, exact: true }).click();
  const drawer = page.getByRole('dialog', { name: title, exact: true });
  await drawer.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(drawer.getByRole('button', { name: 'Saved', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  const row = jobs(page).nth(1);
  await expect(row).toContainText('Saved');

  await row.getByRole('button', { name: `Saved: ${title}` }).click();
  await expect(row.getByRole('button', { name: `Save: ${title}` })).toBeVisible();
  await openTracker(page);
  await expect(page.getByRole('main')).toContainText('Save a job from your shortlist');
});

test('opened while a Save is still on its way, the tracker shows the job', async ({ page }) => {
  await newUser(page, 'tracker-slow-save');
  const title = await titleOf(page, 0);
  await slowWrites(page);
  await jobs(page)
    .nth(0)
    .getByRole('button', { name: `Save: ${title}` })
    .click();
  await openTracker(page);
  await expect(card(page, title)).toBeVisible();
});

test('a second click while a Save is still on its way takes it back', async ({ page }) => {
  await newUser(page, 'tracker-slow-undo');
  const title = await titleOf(page, 0);
  await slowWrites(page);
  const row = jobs(page).nth(0);
  await row.getByRole('button', { name: `Save: ${title}` }).click();
  await row.getByRole('button', { name: `Saved: ${title}` }).click();
  await expect(row.getByRole('button', { name: `Save: ${title}` })).toBeVisible();
  await openTracker(page);
  await expect(page.getByRole('main')).toContainText('Save a job from your shortlist');
});

test('a hidden job leaves the tracker while it is only saved; one applied to stays', async ({
  page,
}) => {
  await newUser(page, 'tracker-hide');
  const first = await saveNth(page, 0);
  const second = await saveNth(page, 1);
  await openTracker(page);
  await card(page, second).getByRole('button', { name: 'Mark applied' }).click();
  await kept(page, second, 'Applied');

  await header(page).getByRole('link', { name: 'Shortlist' }).click();
  expect((await hideFirst(page)).title).toBe(first);
  expect((await hideFirst(page)).title).toBe(second);
  await openTracker(page);
  await expect(card(page, second)).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(1);
});

test('a saved job that was hidden is back on the tracker once it is shown again', async ({
  page,
}) => {
  await newUser(page, 'tracker-unhide');
  const title = await saveNth(page, 0);
  expect((await hideFirst(page)).title).toBe(title);
  await page.goto(`${webUrl()}/hidden`);
  await page.getByRole('button', { name: `Show again: ${title}` }).click();
  await expect(page.getByRole('status', { name: 'Shown again' })).toContainText(title);
  await openTracker(page);
  await expect(column(page, 'Saved').getByRole('article', { name: title })).toBeVisible();
});

test('a move the api refuses goes back where it was, and the card says why', async ({ page }) => {
  await newUser(page, 'tracker-down');
  const title = await saveNth(page, 0);
  await openTracker(page);
  await page.route('**/api/me/applications/*', (route) => route.fulfill({ status: 503 }));
  const saved = column(page, 'Saved').getByRole('article', { name: title, exact: true });
  await saved.getByRole('button', { name: 'Mark applied' }).click();
  await expect(saved.getByRole('alert')).toContainText('not answering right now');
  await expect(column(page, 'Applied').getByRole('article')).toHaveCount(0);
  await page.unroute('**/api/me/applications/*');
  await saved.getByRole('button', { name: 'Mark applied' }).click();
  await kept(page, title, 'Applied');

  await page.route('**/api/me/applications', (route) => route.fulfill({ status: 503 }));
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('not answering right now');
  await page.unroute('**/api/me/applications');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(card(page, title)).toBeVisible();
});

test('an old shortlist page never removes a card that has moved on since', async ({ page }) => {
  await newUser(page, 'tracker-stale');
  const title = await saveNth(page, 0);
  const other = await page.context().newPage();
  await other.goto(`${webUrl()}/tracker`);
  await card(other, title).getByRole('button', { name: 'Mark applied' }).click();
  await kept(other, title, 'Applied');

  await jobs(page)
    .nth(0)
    .getByRole('button', { name: `Saved: ${title}` })
    .click();
  await expect(jobs(page).nth(0)).toContainText('Applied');
  await other.reload();
  await expect(column(other, 'Applied').getByRole('article')).toHaveCount(1);
});

test('two people never see each other’s cards', async ({ page, browser }) => {
  await newUser(page, 'tracker-a');
  const title = await saveNth(page, 0);
  const context = await browser.newContext();
  const theirs = await context.newPage();
  await newUser(theirs, 'tracker-b');
  await expect(
    jobs(theirs)
      .nth(0)
      .getByRole('button', { name: `Save: ${title}` }),
  ).toBeVisible();
  await openTracker(theirs);
  await expect(theirs.getByRole('main')).toContainText('Save a job from your shortlist');
  await context.close();
  await openTracker(page);
  await expect(card(page, title)).toBeVisible();
});

test('a session that ends on the tracker goes to sign-in and comes back to it', async ({
  page,
}) => {
  await page.goto(`${webUrl()}/tracker`);
  await expect(page).toHaveURL(`${webUrl()}/sign-in`);
  await expect(page.getByRole('main')).toContainText('you will come back');
  const email = `e2e-tracker-back-${Date.now()}@example.com`;
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Continue with email' }).click();
  await expect(page.getByRole('status', { name: 'Sign-in' })).toContainText('Check your email');
  await page.goto(await linkFromApiLog(email));
  await expect(page).toHaveURL(`${webUrl()}/tracker`);
});

test('a session that ends before the tracker is opened goes to sign-in', async ({ page }) => {
  await newUser(page, 'tracker-401-load');
  await saveNth(page, 0);
  await page.context().clearCookies();
  await header(page).getByRole('link', { name: 'Tracker' }).click();
  await expect(page).toHaveURL(`${webUrl()}/sign-in`);
});

test('a session that ends before a move goes to sign-in, to come back', async ({ page }) => {
  await newUser(page, 'tracker-401-move');
  const title = await saveNth(page, 0);
  await openTracker(page);
  await expect(card(page, title)).toBeVisible();
  await page.context().clearCookies();
  await card(page, title).getByRole('button', { name: 'Mark applied' }).click();
  await expect(page).toHaveURL(`${webUrl()}/sign-in`);
  await expect(page.getByRole('main')).toContainText('you will come back');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

  test('one stage shows at a time, picked by its name', async ({ page }) => {
    await newUser(page, 'tracker-phone');
    const title = await saveNth(page, 0);
    await saveNth(page, 1);
    await openTracker(page);
    const stages = page.getByRole('group', { name: 'Stage' });
    await expect(stages.getByRole('button', { name: 'Saved 2' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await card(page, title).getByRole('button', { name: /^Move/ }).tap();
    await card(page, title).getByRole('button', { name: 'Rejected' }).tap();
    await expect(card(page, title)).toBeHidden();
    await stages.getByRole('button', { name: 'Rejected 1' }).tap();
    await expect(card(page, title)).toBeVisible();
    await expect(column(page, 'Saved')).toBeHidden();
  });
});
