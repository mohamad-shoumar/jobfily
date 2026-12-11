/// <reference lib="dom" />
import { expect, type BrowserContext, type Page, test } from '@playwright/test';
import { signIn, welcome } from './app.js';
import { webUrl } from './mail.js';

// What the welcome steps do when something goes wrong or is done in an unusual order. One made-up
// user signs in once for the whole file (sign-ins are limited per address, see app.ts) and each test
// opens its own tab on a step. The api being slow or down is played by the browser (page.route).

// One worker for the file, so the user signs in once.
test.describe.configure({ mode: 'default' });

let context: BrowserContext;

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, `e2e-steps-${Date.now()}@example.com`);
  await page.close();
});
test.afterAll(() => context.close());

async function openStep(step: string, title: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${webUrl()}/welcome?step=${step}`);
  await expect(heading(page, title)).toBeVisible();
  return page;
}

const heading = (page: Page, name: string) =>
  welcome(page).getByRole('heading', { name, level: 1 });
const next = (page: Page) => welcome(page).getByRole('button', { name: /^Continue/ });

test('a document renamed to .pdf is refused as not a PDF, and the next choice clears that', async () => {
  const page = await openStep('cv', 'Add your CV');
  const chooser = welcome(page).locator('input[type=file]');
  await chooser.setInputFiles({
    name: 'cv.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('PK made-up document'),
  });
  await expect(page.getByRole('alert')).toContainText('That file is not a PDF');
  // Another file turned away before it is sent: only its own reason shows.
  await chooser.setInputFiles({
    name: 'cv.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.alloc(0),
  });
  await expect(page.getByRole('alert')).toHaveText('That file is empty.');
});

test('a step whose session has ended keeps what was typed, and says how to go on', async () => {
  const page = await openStep('home', 'Where do you live?');
  const street = welcome(page).getByRole('textbox', { name: /street/i });
  await street.fill('1 Example Street');
  await page.route('**/api/me/profile', (route) => route.fulfill({ status: 401 }));
  await next(page).click();
  await expect(page.getByRole('alert')).toContainText('sign in again in another tab');
  await expect(street).toHaveValue('1 Example Street');
  await page.unroute('**/api/me/profile');
  await next(page).click();
  await expect(heading(page, 'How can employers reach you?')).toBeVisible();

  // With nothing typed there is nothing to keep: sign in, then back to this very step.
  await page.route('**/api/me/profile', (route) => route.fulfill({ status: 401 }));
  await next(page).click();
  await expect(page).toHaveURL(`${webUrl()}/sign-in`);
  const back = () => page.evaluate(() => localStorage.getItem('jobfily.oauth.returnTo'));
  expect(await back()).toContain('/welcome?step=contact');
});

test('a failed save does not follow you to another step', async () => {
  const page = await openStep('cv', 'Add your CV');
  await next(page).click();
  await expect(heading(page, 'Where do you live?')).toBeVisible();
  await page.route('**/api/me/profile', (route) => route.fulfill({ status: 503 }));
  await next(page).click();
  await expect(page.getByRole('alert')).toContainText('not answering right now');
  await page.goBack();
  await expect(heading(page, 'Add your CV')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('while a step is being saved, Back and Skip wait, so you are not moved twice', async () => {
  const page = await openStep('contact', 'How can employers reach you?');
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/api/me/profile', async (route) => {
    await held;
    await route.continue();
  });
  await next(page).click();
  await expect(welcome(page).getByRole('button', { name: 'Back' })).toBeDisabled();
  await expect(welcome(page).getByRole('button', { name: 'Skip for now' })).toBeDisabled();
  answer();
  await expect(heading(page, 'Where can you work?')).toBeVisible();
});

test('a pay answer that is not a number says so where you can see it', async () => {
  const page = await openStep('answers', 'A few quick answers');
  await welcome(page).getByLabel('What you ask for').fill('70k');
  await next(page).click();
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Pay is a whole number');
  await expect(alert).toBeInViewport();
});

test('Enter continues as soon as a step opens', async () => {
  const page = await openStep('cv', 'Add your CV');
  await expect(heading(page, 'Add your CV')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Where do you live?')).toBeFocused();
});

test('Tab leaves the city and closes its list', async () => {
  const page = await openStep('home', 'Where do you live?');
  const city = welcome(page).getByRole('combobox', { name: 'City' });
  const places = welcome(page).getByRole('listbox', { name: 'Places' });
  await city.fill('Par');
  await expect(places).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(places).toBeHidden();
  await expect(welcome(page).getByLabel('Country')).toBeFocused();
  await expect(city).toHaveValue('Par');
});

test('when the shortlist could not be given your countries, nothing you answered is lost and Continue tries again', async () => {
  const page = await openStep('countries', 'Where can you work?');
  const api = `${webUrl()}/api/me`;
  const put = await page.request.put(`${api}/filters`, {
    headers: { origin: webUrl() },
    data: { roles: ['backend'], levels: [], arrangements: [], skills: [], countries: [] },
  });
  expect(put.status()).toBe(200);
  await page.reload();
  await welcome(page).getByLabel('Add a country').selectOption('PT');
  await welcome(page)
    .getByRole('checkbox', { name: /contractor/ })
    .check();
  await page.route('**/api/me/filters', (route) => route.fulfill({ status: 503 }));
  await next(page).click();
  await expect(page.getByRole('alert')).toContainText('not answering right now');
  await page.unroute('**/api/me/filters');

  // Skipped for now: the answers step, which saves the same group, keeps the contractor answer.
  await welcome(page).getByRole('button', { name: 'Skip for now' }).click();
  await next(page).click();
  await expect(heading(page, 'Connect your assistant')).toBeVisible();
  const profile = (await (await page.request.get(`${api}/profile`)).json()) as {
    answers: { work: { contractorOk: boolean | null } };
  };
  expect(profile.answers.work.contractorOk).toBe(true);

  await page.goBack();
  await page.goBack();
  await next(page).click();
  await expect(heading(page, 'A few quick answers')).toBeVisible();
  const filters = (await (await page.request.get(`${api}/filters`)).json()) as {
    countries: string[];
  };
  expect(filters.countries).toEqual(['PT']);
});
