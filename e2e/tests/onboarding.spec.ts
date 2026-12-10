import { expect, type Page, test } from '@playwright/test';
import {
  checkedValues,
  header,
  hideFirst,
  jobs,
  onboard,
  openFilters,
  signIn,
  welcome,
} from './app.js';

// A new made-up user signs in by email link, goes through the welcome steps, and works through the
// shortlist the global setup's made-up catalog gives them (pnpm seed-catalog --jobs 400).

const links = async (page: Page) =>
  Promise.all((await jobs(page).getByRole('link').all()).map((a) => a.getAttribute('href')));

test('sign in by email, the welcome steps, the shortlist, set a job aside, reload: still gone; log out', async ({
  page,
}) => {
  await signIn(page, `e2e-onboard-${Date.now()}@example.com`);
  await expect(page).toHaveURL(/\/welcome$/);
  await onboard(page);
  // The filters beside the list: only the Software engineer role, and two skills.
  let filters = await openFilters(page);
  const roles = filters.getByRole('group', { name: 'Roles' });
  // Read the ticked roles first: unticking changes which boxes a "checked" locator finds.
  for (const value of await checkedValues(roles))
    if (value !== 'software_engineer') await roles.locator(`input[value="${value}"]`).uncheck();
  await roles.getByRole('checkbox', { name: 'Software engineer' }).check();
  await filters.getByLabel('Your skills', { exact: true }).fill('Python, Postgres');
  await filters.getByRole('button', { name: 'Save filters' }).click();
  await expect(page.getByLabel('Your search')).toContainText('python or postgresql come first');
  await expect(jobs(page)).toHaveCount(20);
  await expect(page.getByRole('status', { name: 'Shortlist results' })).toContainText(
    'listed in the last 30 days',
  );
  await expect(jobs(page).first().getByLabel('Your skills it names')).toContainText(
    /python|postgresql/,
  );
  // The row has no reasons list and no "does not state" line; the listing day is in its meta line.
  await expect(jobs(page).first().getByRole('list', { name: 'Reasons' })).toHaveCount(0);
  await expect(jobs(page).first()).not.toContainText('does not state');
  await expect(jobs(page).first()).toContainText(/Listed \d{1,2} [A-Z][a-z]{2} \d{4}/);

  const { href: hidden } = await hideFirst(page);
  await expect(jobs(page)).toHaveCount(19);
  expect(await links(page)).not.toContain(hidden);
  // No banner and no Undo.
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);

  // A user with saved filters goes straight to the shortlist; the job stays gone.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your shortlist' })).toBeVisible();
  await expect(welcome(page)).toHaveCount(0);
  await expect(jobs(page)).toHaveCount(20);
  expect(await links(page)).not.toContain(hidden);
  await expect(page.getByLabel('Your search')).toContainText('Software engineer jobs');
  await expect(page.getByLabel('Your search')).toContainText('python or postgresql come first');
  filters = await openFilters(page);
  await expect(filters.getByRole('checkbox', { name: 'Software engineer' })).toBeChecked();
  await expect(filters.getByLabel('Your skills', { exact: true })).toHaveValue(
    'python, postgresql',
  );

  await header(page).getByRole('link', { name: 'Account' }).click();
  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your shortlist' })).toHaveCount(0);
});

test('every welcome step saves its answers, and the account page leads back to them', async ({
  page,
}) => {
  const email = `e2e-welcome-${Date.now()}@example.com`;
  await signIn(page, email);
  const steps = welcome(page);

  // 1. The field: every tile looks the same, with no badge.
  await expect(steps.getByRole('radio')).toHaveCount(7);
  await expect(steps.getByText('Coming soon')).toHaveCount(0);
  const next = steps.getByRole('button', { name: /^Continue/ });
  await next.click();
  await expect(page.getByRole('alert')).toContainText('Pick one to continue.');

  // One without jobs yet opens a dialog that offers an email; Escape closes it, back on Continue.
  await steps.getByRole('radio', { name: /Finance/ }).check();
  await next.click();
  const soon = page.getByRole('dialog', { name: 'Finance is coming soon' });
  await expect(soon).toBeVisible();
  await expect(soon).toContainText(
    'Jobfily only has software jobs for now. Want an email when Finance jobs open?',
  );
  await expect(soon).toContainText(email);
  await expect(soon.getByRole('button', { name: 'Email me when it opens' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(soon).toBeHidden();
  await expect(next).toBeFocused();
  await expect(steps.getByRole('heading', { name: 'What do you work in?' })).toBeVisible();

  // Asking says it is done; opened again, it says you already asked.
  await next.click();
  await soon.getByRole('button', { name: 'Email me when it opens' }).click();
  await expect(soon).toContainText(`Done. We'll email ${email} when Finance jobs open.`);
  await expect(soon.getByRole('button', { name: 'Close' })).toBeFocused();
  await soon.getByRole('button', { name: 'Close' }).click();
  await expect(soon).toBeHidden();
  await expect(next).toBeFocused();
  await next.click();
  await expect(soon).toContainText('You already asked.');
  await expect(soon.getByRole('button', { name: 'Email me when it opens' })).toHaveCount(0);
  await soon.getByRole('button', { name: 'Close' }).click();
  await expect(soon).toBeHidden();

  // The account page shows the request, and Stop takes it back.
  await header(page).getByRole('link', { name: 'Account' }).click();
  const asked = page.getByText("We'll email you when Finance jobs open.");
  await expect(asked).toBeVisible();
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(asked).toHaveCount(0);
  // Still gone once the page has read the profile again.
  const reread = page.waitForResponse(
    (r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/me/profile',
  );
  await page.reload();
  await reread;
  await expect(page.getByRole('heading', { name: 'Account', level: 1 })).toBeVisible();
  await expect(asked).toHaveCount(0);

  // Back on the steps, Pick another field closes the dialog; software moves on.
  await page.getByRole('link', { name: 'Edit your answers' }).click();
  await expect(steps.getByRole('radio', { name: /Finance/ })).toBeChecked();
  await next.click();
  await expect(soon.getByRole('button', { name: 'Email me when it opens' })).toBeVisible();
  await soon.getByRole('button', { name: 'Pick another field' }).click();
  await expect(soon).toBeHidden();
  await steps.getByRole('radio', { name: /Software & tech/ }).check();
  await next.click();

  // 2. The CV: anything but a PDF is turned away; a PDF is kept, replaced and removed.
  await expect(steps.getByRole('heading', { name: 'Add your CV' })).toBeVisible();
  const chooser = steps.locator('input[type=file]');
  await chooser.setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('hi'),
  });
  await expect(page.getByRole('alert')).toContainText('Only PDF files');
  const pdf = (name: string) => ({
    name,
    mimeType: 'application/pdf',
    buffer: Buffer.from(`%PDF-1.4\n% made-up CV ${name}\n%%EOF\n`),
  });
  await chooser.setInputFiles(pdf('cv-one.pdf'));
  await expect(steps.getByRole('link', { name: 'cv-one.pdf' })).toBeVisible();
  await chooser.setInputFiles(pdf('cv-two.pdf'));
  await expect(steps.getByRole('link', { name: 'cv-two.pdf' })).toBeVisible();
  await steps.getByRole('button', { name: 'Remove' }).click();
  await expect(steps.getByText('Drop your CV here')).toBeVisible();
  await chooser.setInputFiles(pdf('cv-final.pdf'));
  await expect(steps.getByRole('link', { name: 'cv-final.pdf' })).toBeVisible();
  await steps.getByRole('button', { name: /^Continue/ }).click();

  // 3. Home: the time zone comes from the browser; picking a city fills its country.
  await expect(steps.getByRole('heading', { name: 'Where do you live?' })).toBeVisible();
  await expect(steps.getByLabel('Time zone')).not.toHaveValue('');
  await steps.getByRole('combobox', { name: 'City' }).fill('Lisb');
  await steps
    .getByRole('option', { name: /^Lisbon/ })
    .first()
    .click();
  await expect(steps.getByRole('combobox', { name: 'City' })).toHaveValue('Lisbon');
  await expect(steps.getByLabel('Country')).toHaveValue('PT');
  await steps.getByLabel('Street address').fill('12 Example Street');
  await page.keyboard.press('Enter');

  // 4. Contact: a bad phone number is refused in plain words, then saved.
  await expect(steps.getByRole('heading', { name: 'How can employers reach you?' })).toBeVisible();
  await steps.getByLabel('Full name').fill('Sam Example');
  await steps.getByLabel('Phone').fill('call me');
  await steps.getByLabel('GitHub').fill('github.com/sam-example');
  await steps.getByRole('button', { name: /^Continue/ }).click();
  await expect(steps.getByRole('alert')).toContainText('Phone numbers use digits');
  await steps.getByLabel('Phone').fill('+351 210 000 000');
  await steps.getByRole('button', { name: /^Continue/ }).click();

  // 5. Countries: a citizen may work there; another country asks both questions.
  await expect(steps.getByRole('heading', { name: 'Where can you work?' })).toBeVisible();
  await steps.getByLabel('Add a citizenship').selectOption('PT');
  await steps.getByLabel('Add a country').selectOption('PT');
  await steps.getByLabel('Add a country').selectOption('GB');
  const pt = steps.getByRole('group', { name: 'Allowed to work in Portugal now?' });
  await expect(pt.getByRole('radio', { name: 'Yes' })).toBeChecked();
  const gb = steps.getByRole('group', { name: 'Need a visa sponsored for United Kingdom?' });
  await expect(gb.getByRole('radio', { name: 'Yes' })).not.toBeChecked();
  await gb.getByRole('radio', { name: 'Yes' }).check();
  await steps.getByRole('button', { name: /^Continue/ }).click();

  // 6. Answers: the voluntary questions are folded away, each with "Prefer not to say".
  await expect(steps.getByRole('heading', { name: 'A few quick answers' })).toBeVisible();
  await steps
    .getByRole('group', { name: 'Are you 18 or over?' })
    .getByRole('radio', { name: 'Yes' })
    .check();
  await steps.getByLabel('Notice period').selectOption('one_month');
  await steps.getByLabel('What you ask for').fill('45.50');
  await steps.getByRole('button', { name: /^Continue/ }).click();
  await expect(page.getByRole('alert')).toContainText('Pay is a whole number');
  await steps.getByLabel('What you ask for').fill('70,000');
  await steps.getByText('About you').click();
  await steps.getByLabel('Gender', { exact: true }).selectOption('prefer_not');
  await steps.getByRole('button', { name: /^Continue/ }).click();

  // 7. The assistant: the address to add, and whether one is connected.
  await expect(steps.getByRole('heading', { name: 'Connect your assistant' })).toBeVisible();
  await expect(steps.getByLabel('MCP address')).toContainText('/api/mcp');
  await expect(steps.getByRole('status')).toContainText('No assistant connected yet.');
  await steps.getByRole('button', { name: /See my shortlist/ }).click();
  await expect(page.getByRole('heading', { name: 'Your shortlist' })).toBeVisible();

  // Everything was kept: from the account page back to the steps.
  await header(page).getByRole('link', { name: 'Account' }).click();
  await page.getByRole('link', { name: 'Edit your answers' }).click();
  await expect(steps.getByRole('radio', { name: /Software & tech/ })).toBeChecked();
  await steps.getByRole('button', { name: /^Continue/ }).click();
  await expect(steps.getByRole('link', { name: 'cv-final.pdf' })).toBeVisible();
  await page.goto(page.url().replace(/\?.*$/, '?step=home'));
  await expect(steps.getByLabel('Street address')).toHaveValue('12 Example Street');
  await expect(steps.getByLabel('Country')).toHaveValue('PT');
  await page.goto(page.url().replace(/\?.*$/, '?step=contact'));
  await expect(steps.getByLabel('Phone')).toHaveValue('+351 210 000 000');
  await expect(steps.getByLabel('GitHub')).toHaveValue('https://github.com/sam-example');
  await page.goto(page.url().replace(/\?.*$/, '?step=answers'));
  await expect(steps.getByLabel('Notice period')).toHaveValue('one_month');
  await expect(steps.getByLabel('What you ask for')).toHaveValue('70000');
});

test('when the api cannot answer for the saved filters, it says so and never starts the welcome over them', async ({
  page,
}) => {
  await signIn(page, `e2e-down-${Date.now()}@example.com`);
  await onboard(page);
  await page.route('**/api/me/filters', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ status: 500 }) : route.continue(),
  );
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Could not load your saved filters');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(welcome(page)).toHaveCount(0);
});
