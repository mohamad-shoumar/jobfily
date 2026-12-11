import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  test as base,
  type BrowserContext,
  chromium,
  expect,
  type Page,
  type Worker,
} from '@playwright/test';
import { signIn } from '../app.js';
import { webUrl } from '../mail.js';
import { JobSites } from './job-sites.js';
import type { RealForm } from './real-forms.js';

// The api's own Postgres client: e2e has none.
const { Client } = createRequire(new URL('../../../apps/api/package.json', import.meta.url))(
  'pg',
) as {
  Client: new (config: { connectionString: string }) => {
    connect(): Promise<void>;
    query(sql: string, values: unknown[]): Promise<{ rows: { job_id: string }[] }>;
    end(): Promise<void>;
  };
};

const extensionDir = fileURLToPath(new URL('../../../apps/extension', import.meta.url));

/** A browser with the Jobfily extension in it. */
export interface ExtensionBrowser {
  context: BrowserContext;
  /** The extension's service worker. It still answers after stopWorker, as the worker Chrome starts next. */
  worker: Worker;
  id: string;
  /** Who is signed in to the web app; the test account's once it is connected. */
  email: string;
  /** Opens one of the extension's own pages, such as "options.html". */
  open(page: string): ReturnType<BrowserContext['newPage']>;
  /**
   * Stops the service worker, as Chrome does after 30 idle seconds. It never does by itself here,
   * because Playwright is attached to it. What the extension kept in memory is gone.
   */
  stopWorker(): Promise<void>;
}

interface Fixtures {
  extension: ExtensionBrowser;
  /** The browser with the test account's connection in it. */
  connected: ExtensionBrowser;
}
interface WorkerFixtures {
  /** Every site but Jobfily, on this computer. */
  sites: JobSites;
  account: Account;
  /** The folder of the extension built for this run's web app (its port is new each run). */
  extensionBuild: string;
  /** More match patterns the extension may read without asking: where a test serves its forms. */
  extraHosts: string[];
}

/** global-setup.ts makes the open jobs first, then the closed ones; ids count up from 1. */
const OPEN_JOBS = 400;

/** A card of the tracker (GET /me/applications), as far as these tests read it. */
export interface Card {
  jobId: string;
  company: string;
  stage: string;
  appliedHow: string | null;
  autofill: {
    state: string;
    failure: string | null;
    filled: number;
    total: number;
    needsYou: string[];
  } | null;
  keptAnswers: number;
}

/**
 * One made-up user with a connected extension, for all the tests of a worker: the api lets an address
 * sign in and register only so many times an hour. Each test takes jobs of its own.
 */
export class Account {
  private taken = 0;
  private constructor(
    /** What the extension keeps of its connection. */
    readonly connection: Record<string, unknown>,
    private readonly cookie: string,
    readonly email: string,
  ) {}

  static async create(page: Page, extension: ExtensionBrowser, email: string): Promise<Account> {
    await signIn(page, email);
    await page.goto(`${webUrl()}/account`);
    const card = page.getByRole('region', { name: 'Browser extension' });
    await card.getByRole('button', { name: 'Connect the extension' }).click();
    await page.getByRole('button', { name: 'Allow' }).click();
    await expect(page.getByRole('status')).toContainText('The Jobfily extension is connected');
    const connection = await extension.worker.evaluate(() =>
      chrome.storage.local.get('connection'),
    );
    const cookies = await page.context().cookies(webUrl());
    const account = new Account(
      connection,
      cookies.map((c) => `${c.name}=${c.value}`).join('; '),
      email,
    );
    await account.api('PATCH', '/me/profile', {
      answers: { contact: { fullName: 'Sam Example', phone: '+351 910 000 000' } },
    });
    await account.api('PUT', '/me/resume', Buffer.from('%PDF-1.4\nmade-up CV\n%%EOF'));
    return account;
  }

  /** Opens the web app's tracker in this browser, signed in. */
  async openTracker({ context }: ExtensionBrowser): Promise<Page> {
    await context.addCookies(
      this.cookie.split('; ').map((pair) => {
        const at = pair.indexOf('=');
        return { name: pair.slice(0, at), value: pair.slice(at + 1), url: webUrl() };
      }),
    );
    const page = context.pages()[0]!;
    await page.goto(`${webUrl()}/tracker`);
    return page;
  }

  /** An open job of the catalog no other test of this worker uses. */
  newJob(): string {
    return String(++this.taken);
  }

  /**
   * An open job whose posting is this form. The catalog's jobs are all on one site: the last of them
   * that no test has yet (newJob counts from the first) is put on a board of the form's site.
   */
  async jobOf({ posting }: RealForm): Promise<string> {
    if (posting === null) return this.newJob();
    const db = new Client({ connectionString: process.env.E2E_DATABASE_URL! });
    await db.connect();
    try {
      const { rows } = await db.query(
        `with taken as (
           select p.id, b.company_id from postings p join boards b on b.id = p.board_id
           where b.slug like 'synthetic-%' and p.closed_at is null
             and p.job_id in (select job_id from postings group by job_id having count(*) = 1)
           order by p.job_id desc limit 1 for update of p skip locked
         ), board as (
           insert into boards (company_id, ats, slug, state)
           select company_id, $1, $2, 'active' from taken returning id
         )
         update postings p set board_id = board.id, external_id = $3
         from taken, board where p.id = taken.id returning p.job_id`,
        [posting.ats, `e2e-${randomUUID()}`, posting.externalId],
      );
      return String(rows[0]!.job_id);
    } finally {
      await db.end();
    }
  }

  /** A job of the catalog that is closed. */
  closedJob(): string {
    return String(OPEN_JOBS + 1);
  }

  async api(method: string, path: string, body?: unknown): Promise<Response> {
    const pdf = body instanceof Uint8Array;
    const answer = await fetch(`${webUrl()}/api${path}`, {
      method,
      headers: {
        cookie: this.cookie,
        origin: webUrl(),
        ...(pdf
          ? { 'content-type': 'application/pdf', 'x-file-name': 'Sam_Example.pdf' }
          : body !== undefined && { 'content-type': 'application/json' }),
      },
      ...(body !== undefined && { body: pdf ? (body as BodyInit) : JSON.stringify(body) }),
    });
    if (!answer.ok) throw new Error(`${method} ${path}: ${answer.status} ${await answer.text()}`);
    return answer;
  }

  /** The job's card on the tracker. */
  async card(jobId: string): Promise<Card | undefined> {
    const answer = await this.api('GET', '/me/applications');
    const { applications } = (await answer.json()) as { applications: Card[] };
    return applications.find((card) => card.jobId === jobId);
  }

  /** The answers kept for this job only. */
  async jobAnswers(jobId: string): Promise<{ question: string; answer: string }[]> {
    const answer = await this.api('GET', `/me/applications/${jobId}/answers`);
    return ((await answer.json()) as { answers: { question: string; answer: string }[] }).answers;
  }
}

export const test = base.extend<Fixtures, WorkerFixtures>({
  extraHosts: [[], { option: true, scope: 'worker' }],

  extensionBuild: [
    async ({ extraHosts }, use) => {
      const dir = mkdtempSync(join(tmpdir(), 'jobfily-extension-'));
      const built = spawnSync(process.execPath, ['build.ts'], {
        cwd: extensionDir,
        env: {
          PATH: process.env.PATH ?? '',
          JOBFILY_ORIGIN: webUrl(),
          JOBFILY_EXTRA_HOSTS: extraHosts.join(','),
          JOBFILY_EXTENSION_DIR: dir,
        },
        encoding: 'utf8',
      });
      if (built.status !== 0) throw new Error(`building the extension failed:\n${built.stderr}`);
      await use(dir);
      rmSync(dir, { recursive: true, force: true });
    },
    { scope: 'worker' },
  ],

  sites: [
    // Playwright reads a fixture's needs from this pattern: it needs none.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const sites = await JobSites.start();
      await use(sites);
      await sites.stop();
    },
    { scope: 'worker' },
  ],

  account: [
    async ({ extensionBuild, sites }, use, { workerIndex }) => {
      const browser = await launch(extensionBuild, sites);
      const email = `e2e-autofill-${workerIndex}-${Date.now()}@example.com`;
      const account = await Account.create(browser.context.pages()[0]!, browser, email);
      await browser.close();
      await use(account);
    },
    { scope: 'worker' },
  ],

  extension: async ({ extensionBuild, sites }, use) => {
    sites.reset();
    const browser = await launch(extensionBuild, sites);
    await use(browser);
    await browser.close();
  },

  connected: async ({ extension, account }, use) => {
    await extension.worker.evaluate((kept) => chrome.storage.local.set(kept), account.connection);
    await use({ ...extension, email: account.email });
  },
});

/** Once in some hundred starts Chrome does not start the extension's worker: then it is started again. */
async function startChrome(extensionBuild: string, sites: JobSites, tries = 3) {
  const profile = mkdtempSync(join(tmpdir(), 'jobfily-profile-'));
  const context = await chromium.launchPersistentContext(profile, {
    // Full Chromium in its new headless mode: the default headless shell runs no extensions.
    channel: 'chromium',
    args: [
      `--disable-extensions-except=${extensionBuild}`,
      `--load-extension=${extensionBuild}`,
      ...sites.browserArgs,
    ],
  });
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent('serviceworker', { timeout: 10_000 }).catch(() => null));
  if (worker) return { context, worker, profile };
  await context.close();
  rmSync(profile, { recursive: true, force: true });
  if (tries === 1) throw new Error('Chrome did not start the extension');
  return startChrome(extensionBuild, sites, tries - 1);
}

/**
 * Every browser here connects from this computer's address, and the api lets an address register 20
 * clients an hour (ADR 014): the tests start their count anew, so they do not use it up for each other.
 */
async function forgetRegistrations(): Promise<void> {
  const db = new Client({ connectionString: process.env.E2E_DATABASE_URL! });
  await db.connect();
  await db.query(`delete from mcp_rate_limits where scope = 'registration'`, []);
  await db.end();
}

async function launch(
  extensionBuild: string,
  sites: JobSites,
): Promise<ExtensionBrowser & { close(): Promise<void> }> {
  await forgetRegistrations();
  const { context, worker, profile } = await startChrome(extensionBuild, sites);
  const id = new URL(worker.url()).host;
  const devtools = await context.browser()!.newBrowserCDPSession();
  const running = async () =>
    (await devtools.send('Target.getTargets')).targetInfos.filter(
      (target) => target.type === 'service_worker' && target.url === worker.url(),
    );
  return {
    context,
    worker,
    id,
    email: 'nobody@example.com',
    async open(name) {
      const page = await context.newPage();
      await page.goto(`chrome-extension://${id}/${name}`);
      return page;
    },
    async stopWorker() {
      const stopped = (await running()).map((target) => target.targetId);
      for (const targetId of stopped) await devtools.send('Target.closeTarget', { targetId });
      // The next event starts a new one, maybe at once.
      while ((await running()).some((target) => stopped.includes(target.targetId)))
        await new Promise((r) => setTimeout(r, 10));
    },
    async close() {
      await context.close();
      rmSync(profile, { recursive: true, force: true });
    },
  };
}

export { expect } from '@playwright/test';
