import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { hideFirst, jobs, onboard, openConsent, openFilters, signIn } from './app.js';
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
