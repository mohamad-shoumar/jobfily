import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests drive the real web app, api, worker and database, all started by global-setup.ts.
 * Only outside services (AI providers) will replay recorded replies.
 */
export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 60_000,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
