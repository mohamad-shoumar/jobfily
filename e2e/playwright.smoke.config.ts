import { defineConfig, devices } from '@playwright/test';

/**
 * The deploy smoke test (ADR 015): the production images and deploy/compose.yml, started by
 * smoke/global-setup.ts with a local Postgres, checked through Caddy only. Separate from the e2e
 * tests in tests/, which run the app from its build without Docker images or Caddy.
 *
 * Caddy serves https://localhost with a certificate from its own local CA, which no browser trusts,
 * so certificate errors are ignored here; one test checks that certificate against Caddy's CA.
 */
export default defineConfig({
  testDir: './smoke',
  testMatch: '*.spec.ts',
  globalSetup: './smoke/global-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 60_000,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { ignoreHTTPSErrors: true, trace: 'retain-on-failure' },
  projects: [
    {
      name: 'smoke',
      testIgnore: 'rate-limit.spec.ts',
      use: { ...devices['Desktop Chrome'] },
    },
    // Uses up the per-IP sign-in limit for this machine's address, so it runs after everything else.
    {
      name: 'rate-limit',
      testMatch: 'rate-limit.spec.ts',
      dependencies: ['smoke'],
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
