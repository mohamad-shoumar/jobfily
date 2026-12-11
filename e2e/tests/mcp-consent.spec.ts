import { createHash, randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openConsent, signIn } from './app.js';
import { linkFromApiLog, webUrl } from './mail.js';

// An assistant connects to a made-up user's account (ADR 014): it registers, sends the browser to the
// authorization endpoint, the user signs in on the consent page and allows it, and the assistant
// trades the code for tokens and calls the MCP server. The assistant is played by this test, through
// the same public URLs (the web server's /api and /.well-known routes) a real one uses; its callback
// is a loopback address the browser never really reaches (the test catches the navigation).

const CALLBACK = 'http://127.0.0.1:43199/callback';

async function mcp(token: string, body: unknown) {
  return fetch(`${webUrl()}/api/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
}

test('an assistant asks, the user signs in on the consent page and allows it, the assistant calls the tools, the account shows it as expired once its sign-in runs out, the user disconnects it', async ({
  page,
}) => {
  const origin = webUrl();
  const discovery = (await (
    await fetch(`${origin}/.well-known/oauth-authorization-server`)
  ).json()) as Record<string, string>;
  expect(discovery.issuer).toBe(origin);

  const registered = await fetch(discovery.registration_endpoint!, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'E2E Assistant', redirect_uris: [CALLBACK] }),
  });
  expect(registered.status).toBe(201);
  const { client_id } = (await registered.json()) as { client_id: string };

  const verifier = randomBytes(32).toString('base64url');
  const state = randomBytes(8).toString('hex');
  const authorize = new URL(discovery.authorization_endpoint!);
  for (const [k, v] of Object.entries({
    response_type: 'code',
    client_id,
    redirect_uri: CALLBACK,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    scope: 'shortlist:read shortlist:write',
    state,
    resource: `${origin}/api/mcp`,
  }))
    authorize.searchParams.set(k, v);

  let callback: URL | null = null;
  await page.route(`${CALLBACK}**`, async (route) => {
    callback = new URL(route.request().url());
    await route.fulfill({ status: 200, contentType: 'text/plain', body: 'back in the assistant' });
  });

  // Signed out: the consent page asks to sign in first, and comes back after the email link.
  await page.goto(authorize.toString());
  await expect(page).toHaveURL(/\/oauth\/consent\?request=jfq_/);
  const consent = page.getByRole('region', { name: 'Connect an assistant' });
  await expect(consent).toContainText('Sign in first');
  const email = `e2e-mcp-${Date.now()}@example.com`;
  await consent.getByLabel('Email').fill(email);
  await consent.getByRole('button', { name: 'Continue with email' }).click();
  await expect(page.getByRole('status', { name: 'Sign-in' })).toContainText('Check your email');
  await page.goto(await linkFromApiLog(email));

  await expect(page).toHaveURL(/\/oauth\/consent\?request=jfq_/);
  await expect(
    page.getByRole('heading', { name: 'Connect E2E Assistant to Jobfily?' }),
  ).toBeVisible();
  await expect(consent).toContainText('a name the app gave itself; Jobfily has not checked it');
  await expect(consent).toContainText('you go back to 127.0.0.1');
  await expect(consent.getByRole('note')).toContainText('runs on your own computer');
  await expect(
    consent.getByRole('list', { name: 'What it can do' }).getByRole('listitem'),
  ).toHaveCount(2);

  // The api down for a moment: the page says so, and Try again brings the choice back.
  await page.route('**/api/oauth/requests/*/approve', (route) => route.fulfill({ status: 503 }));
  await consent.getByRole('button', { name: 'Allow' }).click();
  await expect(page.getByRole('alert')).toContainText('not answering right now');
  await page.unroute('**/api/oauth/requests/*/approve');
  await page.getByRole('button', { name: 'Try again' }).click();

  await consent.getByRole('button', { name: 'Allow' }).click();
  await expect.poll(() => callback?.searchParams.get('code') ?? null).toMatch(/^jfc_/);
  expect(callback!.searchParams.get('state')).toBe(state);
  expect(callback!.searchParams.get('iss')).toBe(origin);

  const token = await fetch(discovery.token_endpoint!, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: callback!.searchParams.get('code')!,
      code_verifier: verifier,
      client_id,
      redirect_uri: CALLBACK,
      resource: `${origin}/api/mcp`,
    }),
  });
  expect(token.status).toBe(200);
  const { access_token } = (await token.json()) as { access_token: string };

  const listed = await mcp(access_token, {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/list',
    params: {},
  });
  expect(listed.status).toBe(200);
  const names = (
    (await listed.json()) as { result: { tools: { name: string }[] } }
  ).result.tools.map((t) => t.name);
  expect(names).toContain('search_jobs');

  // The account lists the assistant; disconnecting it stops its token at once.
  await page.goto(`${origin}/account`);
  const connected = page.getByRole('region', { name: 'Connected assistants' });
  await expect(connected).toContainText('E2E Assistant');
  await expect(connected).not.toContainText('Expired');

  // Thirty days on, with its last refresh token run out, the api lists it as expired. Ageing the
  // tokens here would need the database, so the browser marks the api's real answer expired, and
  // Disconnect goes to the real api.
  await page.route('**/api/me/connections', async (route) => {
    const real = await route.fetch();
    const body = (await real.json()) as { connections: { expired: boolean }[] };
    for (const c of body.connections) c.expired = true;
    await route.fulfill({ response: real, json: body });
  });
  await page.reload();
  await expect(connected.getByRole('listitem')).toContainText(
    'Expired: add Jobfily in the assistant again to use it',
  );
  await connected.getByRole('button', { name: 'Disconnect E2E Assistant' }).click();
  await expect(connected).toHaveCount(0);
  expect(
    (await mcp(access_token, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })).status,
  ).toBe(401);
});

test('Allow once the session has ended asks to sign in, then brings the choice back', async ({
  page,
}) => {
  await signIn(page, `e2e-mcp-ended-${Date.now()}@example.com`);
  await openConsent(page);
  const session = await page.context().cookies();
  await page.context().clearCookies();
  await page.getByRole('button', { name: 'Allow' }).click();
  const consent = page.getByRole('region', { name: 'Connect an assistant' });
  await expect(consent).toContainText('Sign in first');
  await expect(consent.getByLabel('Email')).toBeVisible();

  // Signed in again, the home page (where every sign-in ends) goes back to this very request.
  const asking = page.url();
  await page.context().addCookies(session);
  await page.goto(webUrl());
  await expect(page).toHaveURL(asking);
  await expect(page.getByRole('button', { name: 'Allow' })).toBeVisible();
});
