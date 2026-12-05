import { expect, test } from '@playwright/test';
import { webUrl } from './mail.js';

// The queue round trip through the web server's /api proxy: the api queues a job and the worker's
// answer shows in /health. POST /queue/ping is a demo route mounted only with PING_ROUTE=on (the
// global setup turns it on); the web app has no page for it.

test('the worker answers a ping the api queued, seen through the web server: not just that the api queued it', async ({
  request,
}) => {
  const sent = await request.post(`${webUrl()}/api/queue/ping`, { data: {} });
  expect(sent.status()).toBe(202);
  const { jobId } = (await sent.json()) as { jobId: string };

  await expect
    .poll(
      async () => {
        const health = (await (await request.get(`${webUrl()}/api/health`)).json()) as {
          queueRoundTrip: { jobId: string; answeredBy: string } | null;
        };
        return health.queueRoundTrip?.jobId === jobId ? health.queueRoundTrip.answeredBy : null;
      },
      { timeout: 20_000 },
    )
    .toBe('worker');
});
