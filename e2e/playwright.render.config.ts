import { defineConfig, devices } from '@playwright/test';

/**
 * The Render smoke test (ADR 017): the Dockerfile's default stage, the image Render builds, run as
 * render.yaml runs it (the web service with PORT=10000, the worker, the pre-deploy migrate) against a
 * local Postgres, by render-smoke/global-setup.ts. Needs Docker and no secret or Render account.
 */
export default defineConfig({
  testDir: './render-smoke',
  testMatch: '*.spec.ts',
  globalSetup: './render-smoke/global-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 180_000,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { trace: 'retain-on-failure' },
  projects: [{ name: 'render-smoke', use: { ...devices['Desktop Chrome'] } }],
});
