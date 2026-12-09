/// <reference lib="dom" />
// The callback passed to page.evaluate runs in the browser.
import { expect, type Locator, type Page } from '@playwright/test';
import { linkFromApiLog, webUrl } from './mail.js';

/**
 * Signs a made-up user in by email link from the home page. A new account lands on the welcome steps.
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

/** The values of the ticked boxes in a group. */
export const checkedValues = (group: Locator) =>
  group
    .getByRole('checkbox', { checked: true })
    .evaluateAll((boxes) => boxes.map((b) => (b as HTMLInputElement).value));

/** The welcome steps after a first sign-in. */
export const welcome = (page: Page) => page.getByRole('region', { name: 'Welcome' });

/**
 * The welcome steps the short way: the software field, no CV, only the Software engineer role with
 * two skills, every optional step skipped and no assistant; then the shortlist.
 */
export async function onboard(page: Page): Promise<void> {
  const steps = welcome(page);
  await expect(steps.getByRole('heading', { name: 'Which field do you work in?' })).toBeVisible();
  await steps.getByRole('button', { name: /^Software engineering/ }).click();
  await steps.getByRole('button', { name: /Continue without one/ }).click();
  const roles = steps.getByRole('group', { name: /^Roles/ });
  // Read the ticked roles first: unticking changes which boxes a "checked" locator finds.
  for (const value of await checkedValues(roles))
    if (value !== 'software_engineer') await roles.locator(`input[value="${value}"]`).uncheck();
  await expect(roles.getByRole('checkbox', { checked: true })).toHaveCount(1);
  await expect(roles.getByRole('checkbox', { name: 'Software engineer' })).toBeChecked();
  await steps.getByLabel('Your skills').fill('Python, Postgres');
  await steps.getByRole('button', { name: /^Continue/ }).click();
  for (const question of [
    'Where do you live?',
    'How can employers reach you?',
    'Where can you work?',
    'A few quick answers',
  ]) {
    await expect(steps.getByRole('heading', { name: question })).toBeVisible();
    await steps.getByRole('button', { name: 'Skip for now' }).click();
  }
  await expect(steps.getByRole('heading', { name: 'Connect your assistant' })).toBeVisible();
  await steps.getByRole('button', { name: /do this later/ }).click();
  await expect(page.getByRole('heading', { name: 'Your shortlist' })).toBeVisible();
}

export const header = (page: Page) => page.getByRole('banner');

export const jobs = (page: Page) => page.getByRole('list', { name: 'Jobs' }).getByRole('article');

/**
 * "Not for me" on the first job (one click, no reason): it leaves the list at once. Returns the
 * job's title and posting link.
 */
export async function hideFirst(page: Page): Promise<{ title: string; href: string }> {
  const first = jobs(page).first();
  const href = (await first.getByRole('link').getAttribute('href'))!;
  const title = (await first.getByRole('heading').textContent())!.trim();
  await first.getByRole('button', { name: `Not for me: ${title}` }).click();
  await expect(page.locator(`a[href="${href}"]`)).toHaveCount(0);
  return { title, href };
}

/** Opens the filters drawer from its button; returns the drawer's form. */
export async function openFilters(page: Page) {
  await page.getByRole('button', { name: /^Filters/ }).click();
  const form = page.getByRole('dialog', { name: 'Filters' }).getByRole('form', { name: 'Filters' });
  await expect(form).toBeVisible();
  return form;
}

/** Whether the page is wider than the window, which makes it scroll sideways. */
export async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
}

/**
 * Registers a made-up assistant and opens its consent page, as an assistant would send the browser
 * there (ADR 014). The assistant's callback is a loopback address the browser never reaches.
 */
export async function openConsent(page: Page, name = 'E2E Assistant'): Promise<void> {
  const callback = 'http://127.0.0.1:43199/callback';
  const origin = webUrl();
  const discovery = (await (
    await fetch(`${origin}/.well-known/oauth-authorization-server`)
  ).json()) as Record<string, string>;
  const registered = await fetch(discovery.registration_endpoint!, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: name, redirect_uris: [callback] }),
  });
  expect(registered.status).toBe(201);
  const { client_id } = (await registered.json()) as { client_id: string };
  const authorize = new URL(discovery.authorization_endpoint!);
  for (const [k, v] of Object.entries({
    response_type: 'code',
    client_id,
    redirect_uri: callback,
    code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    code_challenge_method: 'S256',
    scope: 'shortlist:read shortlist:write',
    state: 'e2e',
    resource: `${origin}/api/mcp`,
  }))
    authorize.searchParams.set(k, v);
  await page.goto(authorize.toString());
  await expect(page.getByRole('button', { name: 'Allow' })).toBeVisible();
}
