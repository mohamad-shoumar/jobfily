import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MailSendError } from '../application/ports/mail-sender.js';
import { RESEND_EMAILS_URL, ResendMailSender } from './resend-mail-sender.js';

const KEY = 're_test_0123456789abcdef';
const FROM = 'Jobfily <sign-in@jobfily.example>';
const TO = 'ada.lovelace@example.com';
const LINK =
  'https://jobfily.example/sign-in/email#token=AbCdEfGhIjKlMnOpQrStUv.0123456789abcdefghijklmnopqrstuvwxyzABCDEFG';
const EXPIRES = new Date('2026-12-05T14:05:00Z');

interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: string;
}

/**
 * A stand-in for Resend's HTTP API on this machine: it records each request and answers what the
 * test sets. Resend is an outside service; no test ever calls the real one.
 */
describe("ResendMailSender: sign-in links through Resend's HTTP API", () => {
  let server: Server;
  let seen: Seen[];
  let answer: (res: import('node:http').ServerResponse) => void;
  let endpoint: string;
  let lines: { level: 'log' | 'warn'; text: string }[];

  beforeEach(async () => {
    seen = [];
    lines = [];
    answer = (res) =>
      res
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ id: '49a3999c-0ce1-4ea6-ab68-afcd6dc2e794' }));
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')));
      req.on('end', () => {
        seen.push({ method: req.method!, url: req.url!, headers: req.headers, body });
        answer(res);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/emails`;
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  const sender = (timeoutMs?: number) =>
    new ResendMailSender({
      apiKey: KEY,
      from: FROM,
      validMinutes: 15,
      endpoint,
      ...(timeoutMs ? { timeoutMs } : {}),
      logger: {
        log: (text) => lines.push({ level: 'log', text }),
        warn: (text) => lines.push({ level: 'warn', text }),
      },
    });

  it("sends to Resend's emails endpoint by default", () => {
    expect(RESEND_EMAILS_URL).toBe('https://api.resend.com/emails');
  });

  it('posts one email: the key as a bearer token, from, to, subject, and both bodies with the link', async () => {
    await sender().sendSignInLink(TO, LINK, EXPIRES);
    expect(seen).toHaveLength(1);
    const [request] = seen;
    expect(request!.method).toBe('POST');
    expect(request!.url).toBe('/emails');
    expect(request!.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(request!.headers['content-type']).toBe('application/json');
    const body = JSON.parse(request!.body) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['from', 'html', 'subject', 'text', 'to']);
    expect(body.from).toBe(FROM);
    expect(body.to).toEqual([TO]);
    expect(body.subject).toBe('Your Jobfily sign-in link');
    expect(body.text).toContain(`\n${LINK}\n`);
    expect(body.text).toContain('for 15 minutes (until 2026-12-05 14:05 UTC)');
    expect(body.text).toContain("If you didn't ask for this, ignore this email.");
    expect(body.html).toContain(`<a href="${LINK}">`);
    expect(body.html).toContain('for 15 minutes (until 2026-12-05 14:05 UTC)');
  });

  it("logs the outcome and Resend's message id, never the link, the key or the address", async () => {
    await sender().sendSignInLink(TO, LINK, EXPIRES);
    expect(lines).toEqual([
      {
        level: 'log',
        text: 'sign-in email sent to a mailbox at example.com, resend id 49a3999c-0ce1-4ea6-ab68-afcd6dc2e794',
      },
    ]);
  });

  it("a refused send (non-2xx) is a MailSendError that carries none of Resend's text, the address or the link", async () => {
    answer = (res) =>
      res
        .writeHead(422, { 'content-type': 'application/json' })
        .end(
          JSON.stringify({
            name: 'validation_error',
            message: `Invalid to field: ${TO} secret-detail`,
          }),
        );
    const error = await sender()
      .sendSignInLink(TO, LINK, EXPIRES)
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(error).toBeInstanceOf(MailSendError);
    const printed = `${String(error)} ${JSON.stringify(error)} ${String((error as Error).cause ?? '')}`;
    expect(printed).not.toContain('secret-detail');
    expect(printed).not.toContain(TO);
    expect(printed).not.toContain('token=');
    expect(lines).toEqual([
      {
        level: 'warn',
        text: `sign-in email to a mailbox at example.com not sent: HTTP 422 from ${endpoint}`,
      },
    ]);
  });

  it('a server error is a failed send too', async () => {
    answer = (res) => res.writeHead(503).end('down for maintenance');
    await expect(sender().sendSignInLink(TO, LINK, EXPIRES)).rejects.toBeInstanceOf(MailSendError);
    expect(lines[0]!.text).toBe(
      `sign-in email to a mailbox at example.com not sent: HTTP 503 from ${endpoint}`,
    );
  });

  it('no answer in time is a failed send', async () => {
    answer = () => undefined; // never answers
    await expect(sender(200).sendSignInLink(TO, LINK, EXPIRES)).rejects.toBeInstanceOf(
      MailSendError,
    );
    expect(lines[0]!.text).toBe(
      `sign-in email to a mailbox at example.com not sent: timed out after 200 ms: ${endpoint}`,
    );
  });

  it('a redirect is not followed: the key is never sent on to another host', async () => {
    answer = (res) => res.writeHead(307, { location: 'https://elsewhere.example/emails' }).end();
    await expect(sender().sendSignInLink(TO, LINK, EXPIRES)).rejects.toBeInstanceOf(MailSendError);
    expect(seen).toHaveLength(1);
  });

  it('a 2xx without an id is still sent; the log says no id was given', async () => {
    answer = (res) => res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    await sender().sendSignInLink(TO, LINK, EXPIRES);
    expect(lines).toEqual([
      {
        level: 'log',
        text: 'sign-in email sent to a mailbox at example.com, resend id (none given)',
      },
    ]);
  });
});
