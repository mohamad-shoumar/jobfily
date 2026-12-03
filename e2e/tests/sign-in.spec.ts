import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

/**
 * The sign-in link from the api's log: in development and test the mail sender writes it there
 * (MAIL_SENDER=log; production refuses to start with it). Waits for it to appear.
 */
async function linkFromApiLog(email: string): Promise<string> {
  const log = process.env.E2E_API_LOG;
  if (!log) throw new Error('E2E_API_LOG is not set; the global setup did not run');
  const pattern = new RegExp(
    `Sign-in link for ${email.replace(/[.+]/g, '\\$&')}, valid until \\S+: (http\\S+#token=[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+)`,
  );
  for (let i = 0; i < 50; i++) {
    const match = pattern.exec(readFileSync(log, 'utf8'));
    if (match) return match[1]!;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no sign-in link for ${email} in ${log}`);
}

test('sign in by email link, stay signed in after a reload, log out', async ({ page }) => {
  const webUrl = process.env.E2E_WEB_URL;
  if (!webUrl) throw new Error('E2E_WEB_URL is not set; the global setup did not run');
  // A made-up address, new on every run.
  const email = `e2e-${Date.now()}@example.com`;

  await page.goto(webUrl);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  // Google sign-in is not configured in the e2e run, so its button is not shown.
  await expect(page.getByRole('link', { name: 'Continue with Google' })).toHaveCount(0);

  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByRole('status', { name: 'Sign-in' })).toContainText('Check your email');

  const link = await linkFromApiLog(email);
  expect(link.startsWith(`${webUrl}/sign-in/email#token=`)).toBe(true);
  await page.goto(link);

  const shell = page.getByRole('region', { name: 'Account' });
  await expect(shell).toContainText(`Signed in as ${email}`);
  // The token left the address bar once it was used.
  await expect(page).toHaveURL(`${webUrl}/`);

  await page.reload();
  await expect(shell).toContainText(`Signed in as ${email}`);

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Account' })).toHaveCount(0);
});

test('an email link works once: opened again, it says so and signs no one in', async ({ page }) => {
  const webUrl = process.env.E2E_WEB_URL!;
  const email = `e2e-once-${Date.now()}@example.com`;
  await page.goto(webUrl);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByRole('status', { name: 'Sign-in' })).toContainText('Check your email');
  const link = await linkFromApiLog(email);

  await page.goto(link);
  await expect(page.getByRole('region', { name: 'Account' })).toContainText(email);
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();

  await page.goto(link);
  await expect(page.getByRole('alert')).toContainText(
    'This sign-in link has expired or was already used',
  );
  await page.goto(webUrl);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});
