/// <reference lib="dom" />
// The callback passed to page.evaluate runs in the browser.
import { expect, type Page } from '@playwright/test';
import { linkFromApiLog, webUrl } from './mail.js';

/**
 * Signs a made-up user in by email link from the home page. A new account lands on onboarding.
 * Each sign-in counts against the api's per-IP limit (30 links in 15 minutes, ADR 009), and every
 * e2e test signs in from one address: sign in once per test and reuse the page.
 */
export async function signIn(page: Page, email: string): Promise<void> {
  await page.goto(webUrl());
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByRole('status', { name: 'Sign-in' })).toContainText('Check your email');
  await page.goto(await linkFromApiLog(email));
  await expect(header(page).getByRole('link', { name: 'Account' })).toBeVisible();
}

/** Onboarding: one role and two skills, then the shortlist. */
export async function onboard(page: Page): Promise<void> {
  const onboarding = page.getByRole('region', { name: 'Onboarding' });
  await expect(onboarding).toBeVisible();
  await onboarding.getByRole('checkbox', { name: 'Software engineer' }).check();
  await onboarding.getByLabel('Your skills').fill('Python, Postgres');
  await onboarding.getByRole('button', { name: 'Show my shortlist' }).click();
  await expect(page.getByRole('heading', { name: 'Your shortlist' })).toBeVisible();
}

export const header = (page: Page) => page.getByRole('banner');

export const jobs = (page: Page) => page.getByRole('list', { name: 'Jobs' }).getByRole('article');

/** "Not for me" on the first job, with a reason and a note; returns the job's title and link. */
export async function hideFirst(
  page: Page,
  note = 'No PHP for me',
): Promise<{ title: string; href: string }> {
  const first = jobs(page).first();
  const link = first.getByRole('link');
  const href = (await link.getAttribute('href'))!;
  const title = (await link.textContent())!.trim();
  await first.getByRole('button', { name: 'Not for me' }).click();
  await first.getByRole('combobox', { name: 'Why' }).selectOption({ label: 'Not my stack' });
  await first.getByLabel('Note (optional)').fill(note);
  await first.getByRole('button', { name: 'Hide' }).click();
  await expect(page.getByRole('status', { name: 'Hidden' })).toContainText('Hidden:');
  return { title, href };
}

/** Whether the page is wider than the window, which makes it scroll sideways. */
export async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
}
