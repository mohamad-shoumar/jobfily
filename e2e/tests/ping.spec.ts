import { expect, test } from '@playwright/test';

test('Ping worker shows the answer the worker wrote, not just that the api queued it', async ({
  page,
}) => {
  const webUrl = process.env.E2E_WEB_URL;
  if (!webUrl) throw new Error('E2E_WEB_URL is not set; the global setup did not run');

  await page.goto(webUrl);
  await expect(page.getByText('Database: up')).toBeVisible();

  const result = page.getByRole('status', { name: 'Ping result' });
  await expect(result).not.toContainText('answered by worker');

  await page.getByRole('button', { name: 'Ping worker' }).click();
  await expect(result).toContainText(/answered by worker at \d{4}-\d{2}-\d{2}T/, {
    timeout: 20_000,
  });
});
