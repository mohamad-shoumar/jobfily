import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi } from '../../../bootstrap.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { ResendMailSender } from '../infrastructure/resend-mail-sender.js';

const APP = 'http://127.0.0.1:5173';
const KEY = 're_test_route_key';

// The email sign-in through the real app and Postgres, its links sent by the Resend adapter to a
// stand-in for Resend's API on this machine (an outside service; the real one is never called).
describe('email sign-in with the Resend sender (ADR 009)', () => {
  let t: TestDatabase;
  let app: INestApplication;
  let resend: Server;
  let received: { authorization: string | undefined; body: Record<string, string> }[] = [];
  let answer: (res: ServerResponse) => void;

  beforeAll(async () => {
    t = await createTestDatabase();
    resend = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')));
      req.on('end', () => {
        received.push({
          authorization: req.headers.authorization,
          body: JSON.parse(body) as Record<string, string>,
        });
        answer(res);
      });
    });
    await new Promise<void>((resolve) => resend.listen(0, '127.0.0.1', resolve));
    const endpoint = `http://127.0.0.1:${(resend.address() as AddressInfo).port}/emails`;
    app = await createApi(
      { DATABASE_URL: t.url, NODE_ENV: 'test', PUBLIC_BASE_URL: APP, TRUST_PROXY_HOPS: '1' },
      {
        identity: {
          mailSender: new ResendMailSender({
            apiKey: KEY,
            from: 'Joblify <sign-in@jobfily.example>',
            validMinutes: 15,
            endpoint,
          }),
        },
      },
    );
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
    resend?.closeAllConnections();
    await new Promise((resolve) => resend?.close(resolve));
    await t?.destroy();
  });

  const ask = (email: string, ip: string) =>
    request(app.getHttpServer())
      .post('/auth/email/start')
      .set({ Origin: APP, 'X-Forwarded-For': ip })
      .send({ email });

  it('the link Resend is asked to send signs the address in', async () => {
    received = [];
    answer = (res) =>
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"re-msg-1"}');
    await ask('grace@example.com', '198.51.100.10').expect(202, { sent: true });
    expect(received).toHaveLength(1);
    expect(received[0]!.authorization).toBe(`Bearer ${KEY}`);
    expect(received[0]!.body.to).toEqual(['grace@example.com']);
    const link = /^(http\S+#token=\S+)$/m.exec(received[0]!.body.text!)![1]!;
    expect(link.startsWith(`${APP}/sign-in/email#token=`)).toBe(true);
    expect(received[0]!.body.html).toContain(`href="${link}"`);

    const token = new URL(link).hash.replace(/^#token=/, '');
    const res = await request(app.getHttpServer())
      .post('/auth/email/verify')
      .set('Origin', APP)
      .send({ token })
      .expect(200);
    expect(res.body).toEqual({ email: 'grace@example.com' });
  });

  it("a send Resend refuses is a generic 502 send_failed, with none of Resend's text", async () => {
    received = [];
    answer = (res) =>
      res
        .writeHead(403, { 'content-type': 'application/json' })
        .end('{"name":"validation_error","message":"The jobfily.example domain is not verified"}');
    const res = await ask('hedy@example.com', '198.51.100.11').expect(502);
    expect(res.body).toEqual({ error: 'send_failed' });
    expect(JSON.stringify(res.body)).not.toContain('verified');
    expect(received).toHaveLength(1);
  });

  it('Resend down is the same generic failure', async () => {
    answer = (res) => res.writeHead(500).end('internal error at resend');
    const res = await ask('katherine@example.com', '198.51.100.12').expect(502);
    expect(res.body).toEqual({ error: 'send_failed' });
  });
});
