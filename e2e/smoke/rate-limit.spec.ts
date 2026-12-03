import { expect, test } from '@playwright/test';
import { stack } from './stack.js';

// ADR 009: 30 sign-in links per IP in each 15 minutes. Behind Caddy the api runs with
// TRUST_PROXY_HOPS=1, so it counts the address Caddy saw. A client that sends its own
// X-Forwarded-For, different on every request, must still be counted as one address.
test('a spoofed X-Forwarded-For does not change the IP the per-IP sign-in limit counts', async ({
  request,
}) => {
  const { baseUrl } = stack();
  const statuses: number[] = [];
  let retryAfter: string | undefined;
  for (let i = 0; i < 31; i++) {
    const res = await request.post(`${baseUrl}/api/auth/email/start`, {
      headers: { origin: baseUrl, 'x-forwarded-for': `198.51.100.${i + 1}` },
      // A different made-up address each time, so the per-address limit (5) never applies.
      data: { email: `spoof-${i}-${Date.now()}@example.com` },
    });
    statuses.push(res.status());
    if (res.status() === 429) {
      retryAfter = res.headers()['retry-after'];
      break;
    }
  }
  // Every request so far came from one address; the earlier tests used one or two of its 30.
  expect(statuses.slice(0, 28).every((s) => s === 202)).toBe(true);
  expect(statuses.at(-1)).toBe(429);
  expect(Number(retryAfter)).toBeGreaterThan(0);
});
