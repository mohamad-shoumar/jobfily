import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** One page of a pretend site: HTML, or a function called at each request (a page can change or wait). */
export type Page = string | (() => string | Promise<string>);

/** Something on a form's page that could send it, or that a filler must never do. */
export interface Attempt {
  /** submit: the form's own event. call: form.submit(). click: on a button that submits. */
  kind: 'submit' | 'call' | 'click' | 'enter' | 'focus';
  what: string;
  /** Done by the user (or Playwright in their place), not by a script. */
  trusted: boolean;
}

/**
 * In each page, before anything else: notes whatever could send the form, also when it is stopped
 * later. On `window`, capturing, so nothing on the page or in the extension hears it earlier.
 */
const RECORDER = `<script>(() => {
  const tell = (kind, what, trusted) => navigator.sendBeacon('/__attempt', JSON.stringify({ kind, what, trusted }));
  const says = (e) => (e.textContent || e.value || e.name || e.id || e.tagName || '').trim().slice(0, 80);
  addEventListener('submit', (e) => tell('submit', says(e.target), e.isTrusted), true);
  addEventListener('keydown', (e) => e.key === 'Enter' && tell('enter', says(e.target), e.isTrusted), true);
  addEventListener('focusin', (e) => e.target.matches('input, textarea, select') && tell('focus', says(e.target), e.isTrusted), true);
  addEventListener('click', (e) => {
    const button = e.target.closest && e.target.closest('button, input[type=submit], [role=button], a');
    if (button && /submit|apply|send|absenden/i.test(says(button) + button.id + button.className)) tell('click', says(button), e.isTrusted);
  }, true);
  for (const name of ['submit', 'requestSubmit']) {
    const real = HTMLFormElement.prototype[name];
    HTMLFormElement.prototype[name] = function (...args) { tell('call', name, false); return real.apply(this, args); };
  }
})()</script>`;

/**
 * The job sites, on this computer: the browser is told that every outside name leads here, so a test
 * can neither read nor write to a real site. (Playwright's routing comes too late for a tab that an
 * extension opens.)
 */
export class JobSites {
  private readonly pages = new Map<string, Page>();
  private opens: string[] = [];
  private readonly opened = new Map<string, string>();
  /** Everything but reading a page, such as a form that was sent. */
  posts: { url: string; body: string }[] = [];
  attempts: Attempt[] = [];
  /** The form addresses the extension opened, in order. */
  asked: string[] = [];

  private constructor(
    private readonly server: Server,
    private readonly dir: string,
  ) {}

  static async start(): Promise<JobSites> {
    const dir = mkdtempSync(join(tmpdir(), 'jobfily-sites-'));
    const [key, cert] = [join(dir, 'key.pem'), join(dir, 'cert.pem')];
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '2',
        '-subj',
        '/CN=job sites',
      ].concat(['-keyout', key, '-out', cert]),
      { stdio: 'ignore' },
    );
    const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) });
    const sites = new JobSites(server, dir);
    server.on('request', (request, response) => {
      const url = `https://${request.headers.host}${request.url}`;
      const parts: Buffer[] = [];
      request.on('data', (part: Buffer) => parts.push(part));
      request.on('end', async () => {
        const body = Buffer.concat(parts).toString();
        const { status, html } = await sites.answer(
          request.method!,
          url,
          body,
          request.headers['sec-fetch-dest'] === 'document',
        );
        response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }).end(html);
      });
    });
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
    return sites;
  }

  /** What Chrome needs to be started with. */
  get browserArgs(): string[] {
    const { port } = this.server.address() as AddressInfo;
    return [
      `--host-resolver-rules=MAP *:443 127.0.0.1:${port}, EXCLUDE 127.0.0.1, EXCLUDE localhost`,
      '--ignore-certificate-errors',
    ];
  }

  /** Puts pages up, by address without "https://". */
  serve(pages: Record<string, Page>): void {
    for (const [address, page] of Object.entries(pages)) this.pages.set(address, page);
  }

  /**
   * The catalog's jobs are made up, so their form addresses are too: the next new one that is opened
   * leads to this page, the one after it to the next in the list.
   */
  nextFormsAre(...addresses: string[]): void {
    this.opens = addresses;
  }

  reset(): void {
    this.pages.clear();
    this.opened.clear();
    this.opens = [];
    this.posts = [];
    this.attempts = [];
    this.asked = [];
  }

  private async answer(
    method: string,
    url: string,
    body: string,
    /** A page for a tab, rather than something a page asks for. */
    opens: boolean,
  ): Promise<{ status: number; html: string }> {
    const address = url.replace('https://', '');
    const path = new URL(url).pathname;
    if (path === '/__attempt') {
      this.attempts.push(JSON.parse(body) as Attempt);
      return { status: 204, html: '' };
    }
    if (method !== 'GET') this.posts.push({ url, body });
    const page = this.pages.get(address) ?? this.pages.get(address.split('?')[0]!);
    if (page !== undefined) {
      const html = typeof page === 'string' ? page : await page();
      return { status: 200, html: html.replace(/<head[^>]*>|$/, (head) => head + RECORDER) };
    }
    if (opens) {
      if (!this.opened.has(address)) {
        this.asked.push(url);
        const next = this.opens.shift();
        if (next) this.opened.set(address, next);
      }
      const to = this.opened.get(address);
      if (to) return { status: 200, html: `<script>location.replace('https://${to}')</script>` };
    }
    return { status: 404, html: '' };
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((closed) => this.server.close(closed));
    rmSync(this.dir, { recursive: true, force: true });
  }
}
