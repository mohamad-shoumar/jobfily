import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { parseArgs } from 'node:util';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'kysely';
import { loadConfig } from '../config/config.js';
import { createDatabase, type Database } from '../database/database.js';
import { migrateToLatest } from '../database/migrator.js';
import {
  DAILY_FETCH_QUEUE,
  EnqueueDailyFetch,
} from '../modules/catalog/application/daily-fetch.js';
import type { HttpClient } from '../modules/catalog/application/ports/board-source.js';
import { FetchHttpClient } from '../modules/catalog/infrastructure/http/fetch-http-client.js';
import { JobQueueFetchQueue } from '../modules/catalog/infrastructure/job-queue-fetch-queue.js';
import { KyselyBoards } from '../modules/catalog/infrastructure/kysely-boards.js';
import { CATALOG_HTTP_CLIENT } from '../modules/catalog/interface/catalog-worker.module.js';
import type { JobQueue } from '../modules/platform/application/job-queue.js';
import { PgBossJobQueue } from '../modules/platform/infrastructure/pg-boss-job-queue.js';
import { JOB_QUEUE } from '../modules/platform/interface/job-queue.module.js';
import { loadPlatformConfig } from '../modules/platform/interface/platform.config.js';
import { WorkerModule } from '../worker.module.js';
import { boardFixture } from './recorded-boards.js';

/**
 * pnpm bench-daily-fetch [--boards 200] [--postings 25] [--latency-ms 300] [--polling 30]
 *                        [--enqueue-only 12000]
 *
 * Times the daily fetch end to end in the real worker (NestJS wiring, pg-boss, Postgres, the real
 * FetchHttpClient with its per-host pace), against a local stand-in for Greenhouse: every board
 * answers the recorded real postings in `greenhouse-postings-2026-11-28.json`, copied under new ids
 * and titles up to --postings, after --latency-ms. Requests are paced by the board host they were
 * meant for (boards-api.greenhouse.io), not by the stand-in's address. Postgres is DATABASE_URL, or a
 * throwaway postgres:16-alpine container when it is unset.
 *
 * It runs the daily fetch twice: the first load (every posting new) and the steady state (nothing
 * changed), and prints boards per second for each and what that means for 12,000 boards.
 * --enqueue-only N instead times only the daily-fetch job's part: queueing one fetch per board for N
 * active boards (it must end well inside the queue's 15 minute limit on one job).
 *
 * Never asks a real job board.
 */
const { values } = parseArgs({
  options: {
    boards: { type: 'string', default: '200' },
    postings: { type: 'string', default: '25' },
    'latency-ms': { type: 'string', default: '300' },
    polling: { type: 'string', default: '30' },
    'enqueue-only': { type: 'string' },
  },
});
const boardCount = Number(values.boards);
const postingsPerBoard = Number(values.postings);
const latencyMs = Number(values['latency-ms']);
const pollingSeconds = values.polling;

/** One board's reply: the recorded postings, copied under new ids and titles. */
function boardReply(): unknown {
  const recorded = boardFixture('greenhouse-postings-2026-11-28.json') as Record<string, unknown>[];
  const jobs = Array.from({ length: postingsPerBoard }, (_, i) => {
    const base = recorded[i % recorded.length]!;
    return { ...base, id: 9_000_000 + i, title: `${String(base['title'])} ${i}` };
  });
  return { jobs, meta: { total: jobs.length } };
}

/** The stand-in board host: answers every board the same reply, after the latency asked for. */
async function startBoardServer(): Promise<{ origin: string; close(): Promise<void> }> {
  const body = JSON.stringify(boardReply());
  const server = createServer((_req, res) => {
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'application/json' }).end(body);
    }, latencyMs);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

/**
 * Sends each board request to the stand-in, through one FetchHttpClient per real board host, so the
 * pace is the one that host would get in production.
 */
class StandInBoards implements HttpClient {
  private readonly clients = new Map<string, FetchHttpClient>();

  constructor(private readonly standIn: string) {}

  getJson(url: string): Promise<unknown> {
    const real = new URL(url);
    let client = this.clients.get(real.host);
    if (!client) {
      client = new FetchHttpClient({ allowedOrigins: [this.standIn] });
      this.clients.set(real.host, client);
    }
    return client.getJson(`${this.standIn}${real.pathname}${real.search}`);
  }
}

async function addBoards(db: Database, count: number): Promise<void> {
  for (let start = 0; start < count; start += 1000) {
    const size = Math.min(1000, count - start);
    const companies = await db
      .insertInto('companies')
      .values(Array.from({ length: size }, (_, i) => ({ name: `Bench Company ${start + i}` })))
      .returning('id')
      .execute();
    await db
      .insertInto('boards')
      .values(
        companies.map((c, i) => ({
          company_id: c.id,
          ats: 'greenhouse' as const,
          slug: `benchcompany${start + i}`,
          state: 'active' as const,
        })),
      )
      .execute();
  }
}

async function fetchedSince(db: Database, since: Date): Promise<number> {
  const row = await db
    .selectFrom('boards')
    .select(sql<number>`count(*)::int`.as('n'))
    .where('last_fetched_at', '>=', since)
    .executeTakeFirstOrThrow();
  return row.n;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function per12k(boardsPerSecond: number): string {
  const hours = 12_000 / boardsPerSecond / 3600;
  return `${hours.toFixed(1)} h for 12,000 boards`;
}

async function timePass(db: Database, queue: JobQueue, name: string): Promise<void> {
  const started = new Date();
  await queue.send(DAILY_FETCH_QUEUE, {});
  let done = 0;
  for (;;) {
    done = await fetchedSince(db, started);
    if (done >= boardCount) break;
    await sleep(500);
  }
  const seconds = (Date.now() - started.getTime()) / 1000;
  const rate = boardCount / seconds;
  console.log(
    `${name}: ${boardCount} boards in ${seconds.toFixed(1)} s, ${rate.toFixed(2)} boards/s, ` +
      `${(seconds / boardCount).toFixed(2)} s a board; ${per12k(rate)}`,
  );
}

async function withDatabase(run: (url: string) => Promise<void>): Promise<void> {
  if (process.env.DATABASE_URL) return run(process.env.DATABASE_URL);
  const container = await new PostgreSqlContainer('postgres:16-alpine').start();
  try {
    await run(container.getConnectionUri());
  } finally {
    await container.stop();
  }
}

/** Only the daily-fetch job's own work: one queued fetch per active board. */
async function benchEnqueue(url: string, count: number): Promise<void> {
  const db = createDatabase(url, { max: 2 });
  const queue = new PgBossJobQueue({
    databaseUrl: url,
    role: 'worker',
    poolSize: 3,
    queue: loadPlatformConfig({}).queue,
    onError: (error) => console.error(`queue: ${error.message}`),
  });
  try {
    await migrateToLatest(db);
    await addBoards(db, count);
    const started = Date.now();
    const { queued } = await new EnqueueDailyFetch(
      new KyselyBoards(db),
      new JobQueueFetchQueue(queue),
    ).execute();
    const seconds = (Date.now() - started) / 1000;
    console.log(
      `daily-fetch job: ${queued} fetches queued in ${seconds.toFixed(1)} s ` +
        `(the queue's limit on one job is 900 s)`,
    );
  } finally {
    await queue.stop();
    await db.destroy();
  }
}

async function benchFetch(url: string): Promise<void> {
  const db = createDatabase(url, { max: 2 });
  const boards = await startBoardServer();
  try {
    await migrateToLatest(db);
    await addBoards(db, boardCount);
    const worker = await Test.createTestingModule({
      imports: [
        WorkerModule.forRoot(
          loadConfig({ DATABASE_URL: url, NODE_ENV: 'test' }),
          loadPlatformConfig({ QUEUE_POLLING_SECONDS: pollingSeconds }),
        ),
      ],
    })
      .overrideProvider(CATALOG_HTTP_CLIENT)
      .useValue(new StandInBoards(boards.origin))
      .setLogger({ log() {}, warn() {}, error: console.error, debug() {}, verbose() {} })
      .compile();
    await worker.init();
    try {
      console.log(
        `${boardCount} boards, ${postingsPerBoard} postings each, ${latencyMs} ms a reply, ` +
          `polling every ${pollingSeconds} s`,
      );
      const queue = worker.get<JobQueue>(JOB_QUEUE);
      await timePass(db, queue, 'first load (every posting new)');
      await timePass(db, queue, 'steady state (nothing changed)');
    } finally {
      await worker.close();
    }
  } finally {
    await boards.close();
    await db.destroy();
  }
}

const enqueueOnly = values['enqueue-only'];
await withDatabase((url) =>
  enqueueOnly === undefined ? benchFetch(url) : benchEnqueue(url, Number(enqueueOnly)),
);
