/// <reference lib="dom" />
// The callbacks passed to page.evaluate and addInitScript run in the browser.
import { expect, type Page, test } from '@playwright/test';
import { composeOk, stack, until } from './stack.js';

/** Collects every CSP violation the page reports, as events and as console errors. */
async function watchCsp(page: Page): Promise<() => Promise<string[]>> {
  const console: string[] = [];
  page.on('console', (msg) => {
    if (/Content Security Policy/i.test(msg.text())) console.push(msg.text());
  });
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __csp: string[] }).__csp = seen;
    document.addEventListener('securitypolicyviolation', (e) =>
      seen.push(`${e.violatedDirective} ${e.blockedURI}`),
    );
  });
  return async () => [
    ...(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)),
    ...console,
  ];
}

/** The sign-in link the api wrote to its log (MAIL_SENDER=log outside production). */
async function linkFromApiLog(email: string): Promise<string> {
  const pattern = new RegExp(
    `Sign-in link for ${email.replace(/[.+]/g, '\\$&')}, valid until \\S+: (https\\S+#token=[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+)`,
  );
  return until(
    `the sign-in link for ${email}`,
    () => pattern.exec(composeOk(stack(), ['logs', '--no-color', 'api']))?.[1],
    15_000,
  );
}

test.describe('the built web app in a browser, under the CSP', () => {
  test('the home page and the sign-in form render with no CSP violation', async ({ page }) => {
    const violations = await watchCsp(page);
    await page.goto(stack().baseUrl);
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expect(page.getByLabel('Email')).toBeVisible();
    // The styles are the app's own file: computed, not blocked.
    expect(
      await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--space-4')),
    ).not.toBe('');
    expect(await violations()).toEqual([]);
  });

  test('the public pages render with no CSP violation, and the shortlist reaches the api under connect-src', async ({
    page,
  }) => {
    const violations = await watchCsp(page);
    const { baseUrl } = stack();
    await page.goto(`${baseUrl}/privacy`);
    await expect(page.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible();
    await page.goto(`${baseUrl}/no-such-page`);
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await page.goto(`${baseUrl}/hidden`);
    await expect(page).toHaveURL(`${baseUrl}/sign-in`);
    // The smoke database has no jobs: the api's answer is the empty list, with what to loosen.
    await page.goto(`${baseUrl}/shortlist`);
    await page.getByRole('checkbox', { name: 'Backend' }).check();
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.getByRole('region', { name: 'No jobs match' })).toBeVisible();
    expect(await violations()).toEqual([]);
  });

  test('the check can fail: an inline script is blocked and reported', async ({ page }) => {
    const violations = await watchCsp(page);
    await page.goto(stack().baseUrl);
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    const ran = await page.evaluate(() => {
      const script = document.createElement('script');
      script.textContent = 'window.__inlineRan = true;';
      document.head.append(script);
      return (window as unknown as { __inlineRan?: boolean }).__inlineRan === true;
    });
    expect(ran).toBe(false);
    await expect.poll(violations).toContainEqual(expect.stringMatching(/^script-src/));
  });

  test('the consent page and the email link page render with no CSP violation', async ({
    page,
  }) => {
    const violations = await watchCsp(page);
    await page.goto(`${stack().baseUrl}/oauth/consent?request=jfq_missing`);
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await page.goto(`${stack().baseUrl}/sign-in/email`);
    await expect(page.getByRole('alert')).toContainText('This sign-in link has expired');
    expect(await violations()).toEqual([]);
  });

  test("another site cannot frame the consent page: the browser refuses it (frame-ancestors 'none')", async ({
    page,
  }) => {
    const messages: string[] = [];
    page.on('console', (msg) => messages.push(msg.text()));
    await page.setContent(`<iframe src="${stack().baseUrl}/oauth/consent"></iframe>`);
    await expect.poll(() => messages.join('\n')).toContain("frame-ancestors 'none'");
    const framed = page.frames().find((f) => f !== page.mainFrame());
    expect(await framed?.locator('h1').count()).toBe(0);
  });

  test('sign in by email over https behind Caddy: the link points at the public origin, and the session cookie is Secure and __Host-', async ({
    page,
    context,
  }) => {
    const { baseUrl } = stack();
    const violations = await watchCsp(page);
    // A made-up address, new on every run.
    const email = `smoke-${Date.now()}@example.com`;
    await page.goto(baseUrl);
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
    await expect(page.getByRole('status', { name: 'Sign-in' })).toContainText('Check your email');

    const link = await linkFromApiLog(email);
    expect(link.startsWith(`${baseUrl}/sign-in/email#token=`)).toBe(true);
    await page.goto(link);
    // Signed in, a new account lands on the welcome steps; the signed-in pages render under the CSP too.
    await expect(page.getByRole('region', { name: 'Welcome' })).toBeVisible();
    await page.goto(`${baseUrl}/hidden`);
    await expect(page.getByText('You have not hidden any jobs.')).toBeVisible();
    await page.goto(`${baseUrl}/account`);
    await expect(page.getByRole('main')).toContainText(`Signed in as ${email}`);

    const session = (await context.cookies(baseUrl)).find((c) =>
      c.name.endsWith('jobfily_session'),
    );
    expect(session).toMatchObject({
      name: '__Host-jobfily_session',
      secure: true,
      httpOnly: true,
      path: '/',
    });
    expect(await violations()).toEqual([]);
  });
});
