import { expect, type Locator, type Page, test } from '@playwright/test';
import type { ShortlistResponse } from '../../packages/shared/src/shortlist.js';
import { jobs, openFilters, scrollsSideways } from './app.js';
import { webUrl } from './mail.js';

// What only a real browser shows about the list, the filters and the job drawer: what fits, what is
// in view, and where the keyboard is. Signed out, since the signed-in page uses the same parts.

const PHONE = { width: 360, height: 740 };

/** Searches for software engineer jobs on the public shortlist. */
async function search(page: Page): Promise<void> {
  await page.goto(`${webUrl()}/shortlist`);
  await page.getByRole('checkbox', { name: 'Software engineer' }).check();
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(jobs(page)).toHaveCount(20);
}

/** Gives the first job of the api's real answer this title and text. */
async function firstJobReads(page: Page, title: string, excerpt?: string): Promise<void> {
  await page.route('**/api/shortlist?**', async (route) => {
    const answer = await route.fetch();
    const body = (await answer.json()) as ShortlistResponse;
    Object.assign(body.jobs[0]!, { title, ...(excerpt && { excerpt }) });
    await route.fulfill({ response: answer, json: body });
  });
}

/** Whether a person sees the middle of the element: inside the window, with nothing over it. */
const inSight = (element: Locator) =>
  element.evaluate((e) => {
    const box = e.getBoundingClientRect();
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return top !== null && (e === top || e.contains(top));
  });

const dialog = (page: Page) => page.getByRole('dialog');

for (const width of [320, 360, 1280]) {
  test(`a title of one very long word wraps at ${width} px, in the list and in the drawer`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 740 });
    const word = 'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft';
    await firstJobReads(page, word);
    await search(page);
    expect(await scrollsSideways(page), 'the page').toBe(false);
    const row = jobs(page).first();
    const title = row.getByRole('button', { name: word });
    const [titleBox, rowBox] = [(await title.boundingBox())!, (await row.boundingBox())!];
    expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width);

    await title.click();
    await expect(dialog(page)).toBeVisible();
    expect(await dialog(page).evaluate((d) => d.scrollWidth - d.clientWidth)).toBe(0);
    expect(await inSight(dialog(page).getByRole('button', { name: 'Close' }))).toBe(true);
  });
}

test('a long title leaves the job drawer readable on a phone: its text can be scrolled to, with room to read', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  const title =
    'Senior Staff Principal Embedded Firmware Engineer for Automotive Infotainment, Connectivity, ' +
    'Telematics, Diagnostics and Over-the-Air Updates (m/f/d) - Remote within the European Union';
  await firstJobReads(page, title);
  await search(page);
  await jobs(page).first().getByRole('button', { name: title }).click();
  const body = dialog(page).locator('.drawer-body');
  expect((await body.boundingBox())!.height).toBeGreaterThan(180);
});

test('a refused search says why where you are looking: above the button, in the drawer and beside the list', async ({
  page,
}) => {
  for (const size of [PHONE, { width: 1280, height: 860 }]) {
    await page.setViewportSize(size);
    await search(page);
    const form = await openFilters(page);
    await form.getByRole('checkbox', { name: 'Software engineer' }).uncheck();
    await form.getByRole('button', { name: 'Search' }).click();
    await expect(form.getByRole('alert')).toHaveText('Pick at least one role.');
    expect(await inSight(form.getByRole('alert')), `at ${size.width} px`).toBe(true);
  }
});

test('the next job in the drawer starts at its top, and the last one keeps the keyboard in the drawer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 480 });
  await search(page);
  await jobs(page).first().getByRole('heading').getByRole('button').click();
  const body = dialog(page).locator('.drawer-body');
  await body.evaluate((b) => b.scrollTo(0, b.scrollHeight));
  expect(await body.evaluate((b) => b.scrollTop)).toBeGreaterThan(0);
  const next = dialog(page).getByRole('button', { name: 'Next job' });
  await next.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => body.evaluate((b) => b.scrollTop)).toBe(0);

  for (let i = 0; i < 18; i++) await page.keyboard.press('Enter');
  await expect(next).toHaveCount(0);
  await expect(dialog(page).getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(jobs(page).last().getByRole('heading').getByRole('button')).toBeFocused();
});

test('selecting text in the drawer and letting go outside it leaves it open; a click outside closes it', async ({
  page,
}) => {
  await search(page);
  await jobs(page).first().getByRole('heading').getByRole('button').click();
  const text = (await dialog(page).locator('.excerpt').boundingBox())!;
  await page.mouse.move(text.x + 100, text.y + 10);
  await page.mouse.down();
  await page.mouse.move(200, text.y + 10, { steps: 5 });
  await page.mouse.up();
  await expect(dialog(page)).toBeVisible();
  await page.mouse.click(200, text.y + 10);
  await expect(dialog(page)).toHaveCount(0);
});

test('from the keyboard, Search beside the list keeps its place, and More jobs goes to the first new job', async ({
  page,
}) => {
  await search(page);
  const form = await openFilters(page);
  await form.getByRole('combobox', { name: 'Listed within' }).selectOption('365');
  const button = form.getByRole('button', { name: 'Search' });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status', { name: 'Shortlist results' })).toContainText('365 days');
  await expect(button).toBeFocused();

  await page.getByRole('button', { name: 'More jobs' }).focus();
  await page.keyboard.press('Enter');
  await expect(jobs(page)).toHaveCount(40);
  await expect(jobs(page).nth(20).getByRole('heading').getByRole('button')).toBeFocused();
});
