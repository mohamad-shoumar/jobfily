import type { Page } from '@playwright/test';
import { signIn, welcome } from '../app.js';
import { autofill } from './autofill.js';
import { linkFromApiLog, webUrl } from '../mail.js';
import { expect, test } from './fixture.js';

// The real extension in Chromium, the real web app and the real authorization server (ADR 014).

const card = (page: Page) => page.getByRole('region', { name: 'Browser extension' });

/**
 * The api's answer to the extension's token: 404 when it lets the token in (this user has no CV),
 * 401 when it does not.
 */
const statusWith = async (token: string): Promise<number> =>
  (
    await fetch(`${webUrl()}/api/autofill/resume`, {
      headers: { authorization: `Bearer ${token}` },
    })
  ).status;

/** The tokens the extension holds; null when it holds none. */
interface Held {
  clientId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}
const held = (worker: { evaluate<T>(run: () => Promise<T>): Promise<T> }) =>
  worker.evaluate(
    async () => ((await chrome.storage.local.get('connection')).connection as Held) ?? null,
  );

test('the account page finds the extension, also while Chrome has it asleep, connects it, and sees at once when it is disconnected', async ({
  extension,
}) => {
  const page = extension.context.pages()[0]!;
  await signIn(page, `e2e-ext-${Date.now()}@example.com`);
  await extension.stopWorker();
  await page.goto(`${webUrl()}/account`);
  await expect(card(page)).toContainText('not connected to your account');

  await card(page).getByRole('button', { name: 'Connect the extension' }).click();
  await expect(page.getByRole('heading', { name: 'Connect the Joblify extension?' })).toBeVisible();
  // Chrome stops the extension while the user reads the page; the sign-in goes on all the same.
  await extension.stopWorker();
  await page.getByRole('button', { name: 'Allow' }).click();
  await expect(page.getByRole('status')).toContainText('The Joblify extension is connected');
  expect(await statusWith((await held(extension.worker))!.accessToken)).toBe(404);

  await page.getByRole('link', { name: 'Your account' }).click();
  await expect(card(page)).toContainText('connected to your account');
  await expect(page.getByRole('region', { name: 'Connected assistants' })).toContainText(
    'Joblify extension',
  );

  // Disconnected at Joblify: the hour its token still has is worth nothing.
  const ended = { connection: await held(extension.worker) };
  await page.getByRole('button', { name: 'Disconnect the extension' }).click();
  await expect(card(page)).toContainText('not connected to your account');
  await expect(card(page).getByRole('button', { name: 'Connect the extension' })).toBeVisible();
  expect(await held(extension.worker)).toBeNull();

  // The same when the first to notice is a click on Autofill, or the options page.
  await extension.worker.evaluate((kept) => chrome.storage.local.set(kept), ended);
  await page.evaluate(() => fetch('/api/me/applications/390', { method: 'PUT' }));
  await page.goto(`${webUrl()}/tracker`);
  await page.getByRole('button', { name: 'Autofill' }).click();
  await expect(page.getByRole('article')).toContainText('not connected to your account');
  await expect(page.getByRole('button', { name: 'Connect' })).toBeVisible();
  expect(extension.context.pages()).toHaveLength(1);
  await extension.worker.evaluate((kept) => chrome.storage.local.set(kept), ended);
  const options = await extension.open('options.html');
  await expect(options.getByRole('status')).toContainText('Not connected');
});

test('connected to one account, with another signed in to the web app: nothing is opened, and Connect is offered', async ({
  connected,
  account,
}) => {
  const page = connected.context.pages()[0]!;
  const email = `e2e-ext-other-${Date.now()}@example.com`;
  await signIn(page, email);
  await page.goto(`${webUrl()}/account`);
  await expect(card(page)).toContainText('not connected to your account');
  await expect(card(page).getByRole('button', { name: 'Connect the extension' })).toBeVisible();
  expect(await autofill({ ...connected, email }, account.newJob())).toBe('not_connected');
  expect(connected.context.pages()).toHaveLength(1);
  // The extension's own page says whose it is; the web app's does not.
  await expect(page.locator('body')).not.toContainText(account.email);
  const options = await connected.open('options.html');
  await expect(options.getByRole('status')).toContainText(account.email);
});

test('signed out, the user connects from the extension, signs in by the email link in another tab, and the connection refreshes until Joblify ends it', async ({
  extension,
}) => {
  const options = await extension.open('options.html');
  await expect(options.getByRole('status')).toContainText('Not connected');
  const opened = extension.context.waitForEvent('page');
  await options.getByRole('button', { name: 'Connect to Joblify' }).click();
  const asking = await opened;
  const email = `e2e-ext-out-${Date.now()}@example.com`;
  await asking.getByLabel('Email').fill(email);
  await asking.getByRole('button', { name: 'Continue with email' }).click();
  await expect(asking.getByRole('status', { name: 'Sign-in' })).toContainText('Check your email');

  // The email opens its own tab, and the consent page follows it there.
  const fromEmail = await extension.context.newPage();
  await fromEmail.goto(await linkFromApiLog(email));
  await fromEmail.getByRole('button', { name: 'Allow' }).click();
  await expect(fromEmail.getByRole('status')).toContainText('The Joblify extension is connected');
  await expect(options.getByRole('status')).toContainText('Connected to your Joblify account');

  // An hour on: the next use trades the refresh token for new tokens.
  const before = (await held(extension.worker))!;
  const anHourOn = () =>
    extension.worker.evaluate(async () => {
      const { connection } = await chrome.storage.local.get('connection');
      await chrome.storage.local.set({ connection: { ...(connection as Held), expiresAt: 0 } });
    });
  await anHourOn();
  await expect
    .poll(async () => (await held(extension.worker))?.refreshToken)
    .not.toBe(before.refreshToken);
  const after = (await held(extension.worker))!;
  expect(await statusWith(after.accessToken)).toBe(404);

  // Someone else uses the refresh token: the api ends the connection, and the extension says so.
  const elsewhere = await fetch(`${webUrl()}/api/oauth/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: after.refreshToken,
      client_id: after.clientId,
    }),
  });
  expect(elsewhere.status).toBe(200);
  await anHourOn();
  await expect(options.getByRole('status')).toContainText('Not connected');
  expect(await held(extension.worker)).toBeNull();
  expect(await statusWith(after.accessToken)).toBe(401);
});

test('without the extension the account page says nothing about it, and the console stays clean', async ({
  page,
}) => {
  await signIn(page, `e2e-noext-${Date.now()}@example.com`);
  // A new account has no saved filters, and Chrome logs that 404. The welcome steps come after it.
  await expect(welcome(page)).toBeVisible();
  const said: string[] = [];
  page.on('console', (message) => said.push(message.text()));
  page.on('pageerror', (error) => said.push(error.message));
  await page.goto(`${webUrl()}/account`);
  await expect(page.getByText('No assistant or extension is connected')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  expect(said).toEqual([]);
});
