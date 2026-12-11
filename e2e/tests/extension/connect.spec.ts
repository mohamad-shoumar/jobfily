import type { Page } from '@playwright/test';
import { signIn, welcome } from '../app.js';
import { linkFromApiLog, webUrl } from '../mail.js';
import { expect, test } from './fixture.js';

// The real extension in Chromium, the real web app and the real authorization server (ADR 014).

const card = (page: Page) => page.getByRole('region', { name: 'Browser extension' });

/** The api's answer to a token: 200 when it lets the token in. */
async function statusWith(token: string): Promise<number> {
  const res = await fetch(`${webUrl()}/api/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
  return res.status;
}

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

test('the account page finds the extension, also while Chrome has it asleep, and connects it', async ({
  extension,
}) => {
  const page = extension.context.pages()[0]!;
  await signIn(page, `e2e-ext-${Date.now()}@example.com`);
  await extension.stopWorker();
  await page.goto(`${webUrl()}/account`);
  await expect(card(page)).toContainText('not connected yet');

  await card(page).getByRole('button', { name: 'Connect the extension' }).click();
  await expect(page.getByRole('heading', { name: 'Connect the Jobfily extension?' })).toBeVisible();
  // Chrome stops the extension while the user reads the page; the sign-in goes on all the same.
  await extension.stopWorker();
  await page.getByRole('button', { name: 'Allow' }).click();
  await expect(page.getByRole('status')).toContainText('The Jobfily extension is connected');
  expect(await statusWith((await held(extension.worker))!.accessToken)).toBe(200);

  await page.getByRole('link', { name: 'Your account' }).click();
  await expect(card(page)).toContainText('connected to your account');
  await expect(page.getByRole('region', { name: 'Connected assistants' })).toContainText(
    'Jobfily extension',
  );
});

test('signed out, the user connects from the extension, signs in by the email link in another tab, and the connection refreshes until Jobfily ends it', async ({
  extension,
}) => {
  const options = await extension.open('options.html');
  await expect(options.getByRole('status')).toContainText('Not connected');
  const opened = extension.context.waitForEvent('page');
  await options.getByRole('button', { name: 'Connect to Jobfily' }).click();
  const asking = await opened;
  const email = `e2e-ext-out-${Date.now()}@example.com`;
  await asking.getByLabel('Email').fill(email);
  await asking.getByRole('button', { name: 'Continue with email' }).click();
  await expect(asking.getByRole('status', { name: 'Sign-in' })).toContainText('Check your email');

  // The email opens its own tab, and the consent page follows it there.
  const fromEmail = await extension.context.newPage();
  await fromEmail.goto(await linkFromApiLog(email));
  await fromEmail.getByRole('button', { name: 'Allow' }).click();
  await expect(fromEmail.getByRole('status')).toContainText('The Jobfily extension is connected');
  await expect(options.getByRole('status')).toContainText('Connected to your Jobfily account');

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
  expect(await statusWith(after.accessToken)).toBe(200);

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
  await expect(page.getByText('No assistant is connected')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  expect(said).toEqual([]);
});
