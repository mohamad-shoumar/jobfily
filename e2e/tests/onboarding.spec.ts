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
  const filters = await openFilters(page);
  await expect(filters.getByRole('checkbox', { name: 'Software engineer' })).toBeChecked();
  await expect(filters.getByLabel('Your skills', { exact: true })).toHaveValue(
    'python, postgresql',
  );
  await page.keyboard.press('Escape');
  await expect(filters).toBeHidden();

  await header(page).getByRole('link', { name: 'Account' }).click();
  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your shortlist' })).toHaveCount(0);
});

test('every welcome step saves its answers, and the account page leads back to them', async ({
  page,
}) => {
  await signIn(page, `e2e-welcome-${Date.now()}@example.com`);
  const steps = welcome(page);

  // 1. The field ticks its roles on the roles step.
  await steps.getByRole('button', { name: /^AI and machine learning/ }).click();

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

  // 3. Roles: the field's roles are ticked; none at all is refused.
  const roles = steps.getByRole('group', { name: /^Roles/ });
  await expect(roles.getByRole('checkbox', { name: 'AI engineer' })).toBeChecked();
  await expect(roles.getByRole('checkbox', { name: 'Backend' })).not.toBeChecked();
  for (const value of await checkedValues(roles))
    await roles.locator(`input[value="${value}"]`).uncheck();
  await steps.getByRole('button', { name: /^Continue/ }).click();
  await expect(page.getByRole('alert')).toContainText('Pick at least one role.');
  await roles.getByRole('checkbox', { name: 'AI engineer' }).check();
  await steps.getByRole('button', { name: /^Continue/ }).click();

  // 4. Home: the time zone comes from the browser.
  await expect(steps.getByRole('heading', { name: 'Where do you live?' })).toBeVisible();
  await expect(steps.getByLabel('Time zone')).not.toHaveValue('');
  await steps.getByLabel('Country').selectOption('PT');
  await steps.getByLabel('City').fill('Lisbon');
  await page.keyboard.press('Enter');

  // 5. Contact: a bad phone number is refused in plain words, then saved.
  await expect(steps.getByRole('heading', { name: 'How can employers reach you?' })).toBeVisible();
  await steps.getByLabel('Full name').fill('Sam Example');
  await steps.getByLabel('Phone').fill('call me');
  await steps.getByLabel('GitHub').fill('github.com/sam-example');
  await steps.getByRole('button', { name: /^Continue/ }).click();
  await expect(steps.getByRole('alert')).toContainText('Phone numbers use digits');
  await steps.getByLabel('Phone').fill('+351 210 000 000');
  await steps.getByRole('button', { name: /^Continue/ }).click();

  // 6. Countries: a citizen may work there; another country asks both questions.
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

  // 7. Answers: the voluntary questions are folded away, each with "Prefer not to say".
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

  // 8. The assistant: the address to add, and whether one is connected.
  await expect(steps.getByRole('heading', { name: 'Connect your assistant' })).toBeVisible();
  await expect(steps.getByLabel('MCP address')).toContainText('/api/mcp');
  await expect(steps.getByRole('status')).toContainText('No assistant connected yet.');
  await steps.getByRole('button', { name: /See my shortlist/ }).click();
  await expect(page.getByRole('heading', { name: 'Your shortlist' })).toBeVisible();

  // Everything was kept: from the account page back to the steps.
  await header(page).getByRole('link', { name: 'Account' }).click();
  await page.getByRole('link', { name: 'Edit your answers' }).click();
  await expect(steps.getByRole('button', { name: /^AI and machine learning/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await steps.getByRole('button', { name: /^Continue/ }).click();
  await expect(steps.getByRole('link', { name: 'cv-final.pdf' })).toBeVisible();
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
