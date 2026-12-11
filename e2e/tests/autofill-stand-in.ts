/// <reference lib="dom" />
// The callbacks passed to page.evaluate and addInitScript run in the browser.
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';
import type { AutofillReport } from '../../packages/shared/src/autofill.js';
import type {
  ExtensionAutofill,
  ExtensionHello,
  ExtensionRequest,
} from '../../packages/shared/src/extension.js';

// The web app's side of Autofill without the real extension, which has its own tests in extension/:
// its answers are played in the page, and what it reports is written to the database as the api does.

// The api's own Postgres client: e2e has none.
const { Client } = createRequire(new URL('../../apps/api/package.json', import.meta.url))('pg') as {
  Client: new (config: { connectionString: string }) => {
    connect(): Promise<void>;
    query(sql: string, values: unknown[]): Promise<{ rowCount: number | null }>;
    end(): Promise<void>;
  };
};

interface Played {
  connected: boolean;
  reply: ExtensionAutofill['result'];
  /** The jobs it was asked to fill, in order. */
  asked: string[];
}
type PlayedWindow = Window & { played: Played };

/** Every page opened from now on has the extension in it, which answers so. */
export async function installExtension(
  page: Page,
  start: Partial<Omit<Played, 'asked'>> = {},
): Promise<void> {
  await page.addInitScript(
    (played: Played) => {
      (window as unknown as PlayedWindow).played = played;
      const sendMessage = async (
        _id: string,
        message: ExtensionRequest,
      ): Promise<ExtensionHello | ExtensionAutofill | { url: string } | undefined> => {
        if (message.type === 'hello') return { version: '0.1.0', connected: played.connected };
        if (message.type === 'connect') return { url: `${location.origin}/account?connecting` };
        if (message.type !== 'autofill') return undefined;
        played.asked.push(message.jobId);
        return { result: played.reply };
      };
      const chrome = { runtime: { sendMessage } };
      Object.defineProperty(window, 'chrome', { value: chrome, configurable: true });
    },
    { connected: true, reply: 'started', asked: [], ...start } satisfies Played,
  );
}

/** What the extension answers the next time it is asked to fill a form. */
export const answerNext = (page: Page, reply: Played['reply']) =>
  page.evaluate((r) => {
    (window as unknown as PlayedWindow).played.reply = r;
  }, reply);

/** The jobs this page has asked the extension to fill. */
export const asked = (page: Page) =>
  page.evaluate(() => (window as unknown as PlayedWindow).played.asked);

async function write(sql: string, values: unknown[]): Promise<void> {
  const connectionString = process.env.E2E_DATABASE_URL;
  if (!connectionString)
    throw new Error('E2E_DATABASE_URL is not set; the global setup did not run');
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const { rowCount } = await client.query(sql, values);
    if (rowCount !== 1) throw new Error(`wrote ${rowCount} rows, not 1`);
  } finally {
    await client.end();
  }
}

/** The extension's report on a job's form. The job must be on the user's tracker. */
export const report = (
  email: string,
  jobId: string,
  { state, failure = null, filled = 0, total = 0, needsYou = [] }: Partial<AutofillReport>,
) =>
  write(
    `insert into autofill_runs
       (user_id, job_id, state, failure, filled, total, needs_you, started_at, updated_at)
     select id, $2, $3, $4, $5, $6, $7, now(), now() from users where email = $1
     on conflict (user_id, job_id) do update set
       state = excluded.state, failure = excluded.failure, filled = excluded.filled,
       total = excluded.total, needs_you = excluded.needs_you, updated_at = excluded.updated_at`,
    [email, jobId, state, failure, filled, total, JSON.stringify(needsYou)],
  );

/** The site confirmed the application, so the extension marked the job applied. */
export const reportApplied = (email: string, jobId: string) =>
  write(
    `update applications a set stage = 'applied', applied_at = now(), applied_how = 'extension',
       stage_changed_at = now()
     from users u where u.id = a.user_id and u.email = $1 and a.job_id = $2`,
    [email, jobId],
  );

/** An answer the user agreed to keep for this job only. */
export const keepAnswer = (email: string, jobId: string, question: string, answer: string) =>
  write(
    `insert into application_answers (user_id, job_id, question_key, question, answer, updated_at)
     select id, $2, lower($3), $3, $4, now() from users where email = $1`,
    [email, jobId, question, answer],
  );
