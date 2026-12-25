import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import type { AutofillReport } from '../../packages/shared/src/autofill.js';
import { hideFirst, jobs, onboard, openConsent, openFilters, signIn } from './app.js';
import { asked, installExtension, report } from './autofill-stand-in.js';
import { webUrl } from './mail.js';

// Screenshots of every page at a phone's and a laptop's width, light and dark, for a person to look
// at. Runs only when E2E_SCREENSHOTS_DIR names the folder to write them to; it checks nothing a
// test elsewhere does not.

const dir = process.env.E2E_SCREENSHOTS_DIR;
test.skip(!dir, 'set E2E_SCREENSHOTS_DIR to take screenshots');
test.setTimeout(180_000);

const SIZES = [
  { width: 360, height: 740 },
  { width: 1280, height: 860 },
];
const SCHEMES = ['light', 'dark'] as const;

async function shoot(page: Page, name: string, ready: () => Promise<unknown>) {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    for (const colorScheme of SCHEMES) {
      await page.emulateMedia({ colorScheme });
      await ready();
      await page.screenshot({
        path: join(dir!, `${name}-${size.width}-${colorScheme}.png`),
        fullPage: true,
      });
    }
  }
}

test('screenshots of every page', async ({ page }) => {
  const go = (path: string) => page.goto(`${webUrl()}${path}`);

  await go('/');
  await shoot(page, 'home', () => expect(page.getByLabel('Email')).toBeVisible());
  await go('/privacy');
  await shoot(page, 'privacy', () => expect(page.getByRole('heading', { level: 1 })).toBeVisible());
  await go('/sign-in');
  await shoot(page, 'sign-in', () => expect(page.getByLabel('Email')).toBeVisible());
  await page.getByLabel('Email').fill(`e2e-shots-sent-${Date.now()}@gmail.com`);
  await page.getByRole('button', { name: 'Continue with email' }).click();
  await shoot(page, 'sign-in-sent', () =>
    expect(page.getByRole('link', { name: 'Open Gmail' })).toBeVisible(),
  );
  await go('/no-such-page');
  await shoot(page, 'not-found', () => expect(page.getByText('Page not found')).toBeVisible());
  await go('/oauth/consent?error=redirect_uri');
  await shoot(page, 'consent-error', () => expect(page.getByRole('alert')).toBeVisible());
  await go('/sign-in/email');
  await shoot(page, 'email-link-used', () => expect(page.getByRole('alert')).toBeVisible());

  await go('/shortlist');
  await shoot(page, 'shortlist-public-start', () =>
    expect(page.getByRole('button', { name: 'Search' })).toBeVisible(),
  );
  await page.getByRole('checkbox', { name: 'Software engineer' }).check();
  await page.getByLabel('Your skills').fill('Python, Postgres');
  await page.getByRole('button', { name: 'Search' }).click();
  await shoot(page, 'shortlist-public', () => expect(jobs(page)).toHaveCount(20));

  const title = (await jobs(page).first().getByRole('heading').textContent())!.trim();
  await jobs(page).first().getByRole('button', { name: title, exact: true }).click();
  await shoot(page, 'job-drawer', () =>
    expect(page.getByRole('dialog', { name: title, exact: true })).toBeVisible(),
  );
  await page.keyboard.press('Escape');

  // The drawer is the phone's way to the filters; a wide screen shows them beside the list.
  await page.setViewportSize(SIZES[0]!);
  let filters = await openFilters(page);
  await shoot(page, 'filters-drawer', () => expect(filters).toBeVisible());
  await filters.getByRole('checkbox', { name: 'Software engineer' }).uncheck();
  await filters.getByRole('checkbox', { name: 'Engineering manager' }).check();
  await filters.getByRole('checkbox', { name: /^Entry/ }).check();
  await filters.getByLabel('Countries').fill('JP');
  await filters.getByRole('combobox', { name: 'Listed within' }).selectOption('7');
  await filters.getByRole('button', { name: 'Search' }).click();
  await shoot(page, 'shortlist-empty', () =>
    expect(page.getByRole('region', { name: 'No jobs match' })).toBeVisible(),
  );

  await page.route('**/api/shortlist?**', (route) => route.fulfill({ status: 503 }));
  await page.setViewportSize(SIZES[0]!);
  filters = await openFilters(page);
  await filters.getByRole('button', { name: 'Search' }).click();
  await shoot(page, 'shortlist-api-down', () =>
    expect(page.getByRole('button', { name: 'Try again' }).first()).toBeVisible(),
  );
  await page.unroute('**/api/shortlist?**');
  await page.keyboard.press('Escape');

  await page.setViewportSize(SIZES[1]!);
  await signIn(page, `e2e-shots-${Date.now()}@example.com`);
  await shoot(page, 'welcome-field', () =>
    expect(page.getByRole('heading', { name: 'What do you work in?' })).toBeVisible(),
  );
  await page.getByRole('radio', { name: /Healthcare/ }).check();
  await page.getByRole('button', { name: /^Continue/ }).click();
  await shoot(page, 'welcome-field-soon', () =>
    expect(page.getByRole('dialog', { name: 'Healthcare is coming soon' })).toBeVisible(),
  );
  await page.getByRole('button', { name: 'Email me when it opens' }).click();
  await shoot(page, 'welcome-field-soon-done', () =>
    expect(page.getByRole('dialog')).toContainText('Done.'),
  );
  await page.getByRole('button', { name: 'Close' }).click();
  await go('/account');
  await shoot(page, 'account-field-request', () =>
    expect(page.getByRole('button', { name: 'Stop' })).toBeVisible(),
  );
  await go('/welcome?step=home');
  await page.getByRole('combobox', { name: 'City' }).fill('Beir');
  await shoot(page, 'welcome-home-city', () =>
    expect(page.getByRole('option', { name: /^Beirut/ })).toBeVisible(),
  );
  for (const step of ['cv', 'home', 'contact', 'countries', 'answers', 'assistant']) {
    await go(`/welcome?step=${step}`);
    await shoot(page, `welcome-${step}`, () =>
      expect(page.getByRole('list', { name: 'Steps' })).toBeVisible(),
    );
  }
  await go('/welcome');
  await onboard(page);
  await hideFirst(page);
  await shoot(page, 'shortlist-signed-in', () => expect(jobs(page)).toHaveCount(19));
  // The tracker: empty, then with a card in every state a card can be in.
  await go('/tracker');
  await shoot(page, 'tracker-empty', () =>
    expect(page.getByRole('region', { name: 'No jobs yet' })).toBeVisible(),
  );
  await go('/shortlist');
  const SAVED = 11;
  for (let i = 0; i < SAVED; i++) {
    const row = jobs(page).nth(i);
    await row.getByRole('button', { name: /^Save:/ }).click();
    await expect(row.getByRole('button', { name: /^Saved:/ })).toBeVisible();
  }
  await shoot(page, 'shortlist-saved', () => expect(jobs(page).first()).toContainText('Saved'));
  const opened = (await jobs(page).first().getByRole('heading').textContent())!.trim();
  await jobs(page).first().getByRole('button', { name: opened, exact: true }).click();
  await shoot(page, 'job-drawer-saved', () =>
    expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeVisible(),
  );
  // Days ago, answers and reasons come only with time or from the extension: set on the way back.
  await page.route('**/api/me/applications', async (route) => {
    const response = await route.fetch();
    const { applications } = (await response.json()) as { applications: object[] };
    const states = [
      { answers: [{ question: 'Why do you want to work with us?', answer: 'The product.' }] },
      { jobStatus: 'closed', url: null },
      { title: `${'Staff Software Engineer, '.repeat(5)}Platform` },
      { stage: 'applied' },
      { stage: 'applied' },
      { stage: 'interviewing' },
      { stage: 'rejected' },
      { stage: 'rejected' },
      { stage: 'closed', closedReason: 'no_reply' },
      { stage: 'closed', closedReason: 'not_interested' },
      { stage: 'closed', closedReason: 'job_closed' },
    ];
    await route.fulfill({
      response,
      json: {
        applications: applications.map((a, i) => {
          const state: { stage?: string; answers?: object[] } = states[i] ?? {};
          const applied = state.stage !== undefined;
          return {
            ...a,
            ...(applied && { appliedAt: '2026-10-03T10:00:00.000Z', appliedHow: 'by_hand' }),
            ...state,
            answers: (state.answers ?? []).map((x) => ({
              ...x,
              updatedAt: '2026-10-03T10:00:00.000Z',
            })),
          };
        }),
      },
    });
  });
  await page.setViewportSize(SIZES[1]!);
  await go('/tracker');
  for (const name of [/^Rejected/, /^Closed/])
    await page.getByRole('heading', { name }).getByRole('button').click();
  await page.getByText(/^1 answer for/).click();
  await shoot(page, 'tracker', () => expect(page.getByRole('article')).not.toHaveCount(0));
  await page.setViewportSize(SIZES[1]!);
  await page.getByRole('button', { name: /^Move/ }).first().click();
  await shoot(page, 'tracker-move', () =>
    expect(page.getByRole('button', { name: 'Closed (not interested)' })).toBeVisible(),
  );
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Remove' }).first().click();
  await shoot(page, 'tracker-remove', () =>
    expect(page.getByRole('button', { name: 'Yes, remove' })).toBeVisible(),
  );
  await page.unroute('**/api/me/applications');

  await go('/hidden');
  await shoot(page, 'hidden', () =>
    expect(page.getByRole('button', { name: 'Show again' })).toBeVisible(),
  );
  await openConsent(page);
  await shoot(page, 'consent', () =>
    expect(page.getByRole('button', { name: 'Allow' })).toBeVisible(),
  );
  await go('/account');
  await shoot(page, 'account', () =>
    expect(page.getByRole('button', { name: 'Log out', exact: true })).toBeVisible(),
  );
  await go('/profile');
  await page.getByRole('button', { name: 'Add a job' }).click();
  await page.getByRole('button', { name: 'Save work history' }).click();
  await shoot(page, 'profile', () => expect(page.getByText('Enter the company.')).toBeVisible());
});

test('screenshots of Autofill', async ({ page, browser }) => {
  await installExtension(page);
  const email = `e2e-shots-autofill-${Date.now()}@example.com`;
  await signIn(page, email);
  await onboard(page);
  await page.setViewportSize(SIZES[1]!);
  const runs: Partial<AutofillReport>[] = [
    { state: 'filled', filled: 14, total: 17, needsYou: ['Notice period?', 'Why us?', 'Pronouns'] },
    { state: 'filled', filled: 9, total: 9 },
    { state: 'failed', failure: 'job_closed' },
    { state: 'failed', failure: 'sign_in_needed' },
    { state: 'failed', failure: 'no_access' },
    { state: 'needs_check' },
  ];
  for (const [i, run] of runs.entries()) {
    const row = jobs(page).nth(i);
    const kept = page.waitForResponse((r) => r.request().method() === 'PUT' && r.ok());
    await row.getByRole('button', { name: /^Autofill: / }).click();
    await kept;
    await report(email, (await asked(page)).at(-1)!, run);
  }
  const ready = () => expect(page.getByText('Solve the check on the page').first()).toBeVisible();
  await shoot(page, 'autofill-shortlist', ready);
  for (const i of [0, 2, 6]) {
    const title = (await jobs(page).nth(i).getByRole('heading').textContent())!.trim();
    await jobs(page).nth(i).getByRole('heading').getByRole('button').click();
    await shoot(page, `autofill-drawer-${i}`, () =>
      expect(page.getByRole('dialog', { name: title, exact: true })).toBeVisible(),
    );
    await page.keyboard.press('Escape');
  }
  await page.goto(`${webUrl()}/tracker`);
  await shoot(page, 'autofill-tracker', ready);

  const without = await browser.newPage();
  await signIn(without, `e2e-shots-no-extension-${Date.now()}@example.com`);
  await onboard(without);
  await jobs(without)
    .first()
    .getByRole('button', { name: /^Autofill: / })
    .click();
  await shoot(without, 'autofill-install', () =>
    expect(without.getByRole('dialog', { name: 'Install the extension' })).toBeVisible(),
  );
  await without.close();
});
