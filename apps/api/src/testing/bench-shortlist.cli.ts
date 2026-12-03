import { parseArgs } from 'node:util';
import { CompiledQuery, sql } from 'kysely';
import { loadConfig } from '../config/config.js';
import { createDatabase } from '../database/database.js';
import { systemClock } from '../shared/clock.js';
import {
  GetShortlist,
  type ShortlistRequest,
} from '../modules/shortlist/application/get-shortlist.js';
import type {
  ShortlistCatalog,
  ShortlistSearch,
} from '../modules/shortlist/application/ports/shortlist-catalog.js';
import { KyselyShortlist } from '../modules/shortlist/infrastructure/kysely-shortlist.js';
import { KyselyTitleWordWeights } from '../modules/shortlist/infrastructure/kysely-title-word-weights.js';

/**
 * pnpm bench-shortlist [--runs 40] [--users 1] [--explain]: times the shortlist (weights read, query, reasons)
 * on the database DATABASE_URL names, for a few filter shapes one after another, and prints p50 and
 * p95 per shape and over all runs. --explain also prints EXPLAIN (ANALYZE, BUFFERS) for each shape's
 * query. With --users N, N users then run the shapes at once. Eval 14's target (p95 < 500 ms) is
 * on Neon at 0.25 CU; a local run is a first check.
 */
const { values } = parseArgs({
  options: {
    runs: { type: 'string', default: '40' },
    users: { type: 'string', default: '1' },
    explain: { type: 'boolean', default: false },
  },
});
const runs = Number(values.runs);
const users = Number(values.users);

type Filters = ShortlistRequest['filters'];
const none = { levels: [], countries: [], remote: false, arrangements: [], skills: [] };
const SHAPES: { name: string; filters: Filters }[] = [
  {
    name: 'typical: backend, senior, GB or remote, 6 skills',
    filters: {
      ...none,
      roles: ['backend'],
      levels: ['senior'],
      countries: ['GB'],
      arrangements: ['remote', 'hybrid'],
      skills: ['go', 'postgresql', 'kafka', 'kubernetes', 'aws', 'python'],
    },
  },
  {
    name: 'role + level, any place: software engineer, senior',
    filters: { ...none, roles: ['software_engineer'], levels: ['senior'] },
  },
  {
    name: 'widest: every role, no other filter, 30 days',
    filters: {
      ...none,
      roles: [
        'software_engineer',
        'backend',
        'frontend',
        'full_stack',
        'mobile',
        'ai_engineer',
        'ml_researcher',
        'data',
        'devops_platform_sre',
        'security',
        'qa_test',
        'embedded',
        'solutions_fde',
        'engineering_manager',
      ],
    },
  },
  {
    name: 'one role, a year: backend, 365 days, 3 skills',
    filters: {
      ...none,
      roles: ['backend'],
      skills: ['java', 'spring', 'aws'],
      postedWithinDays: 365,
    },
  },
];

const percentile = (sorted: number[], p: number) =>
  sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
const ms = (n: number) => `${n.toFixed(1)} ms`;

const config = loadConfig(process.env);
const db = createDatabase(config.databaseUrl, { max: Math.max(2, users), queryTimeoutMs: null });
const catalog = new KyselyShortlist(db);
// Keeps the last search the use case sent, so --explain explains the query it really ran.
let last: ShortlistSearch | null = null;
const recording: ShortlistCatalog = {
  search: (search) => {
    last = search;
    return catalog.search(search);
  },
};
const use = new GetShortlist(recording, new KyselyTitleWordWeights(db), systemClock);
try {
  const { rows } = await sql<{ open: number; postings: number }>`
    select (select count(*) from jobs where status = 'open')::int as open,
           (select count(*) from postings)::int as postings`.execute(db);
  console.log(
    `bench-shortlist: ${rows[0]!.open} open jobs, ${rows[0]!.postings} postings, ${runs} runs a shape`,
  );
  const all: number[] = [];
  for (const shape of SHAPES) {
    const times: number[] = [];
    let first = 0;
    for (let i = 0; i < runs + 3; i++) {
      const started = performance.now();
      const page = await use.execute({ filters: shape.filters, limit: 20 });
      const took = performance.now() - started;
      if (i === 0) first = page.jobs.length;
      if (i >= 3) times.push(took);
    }
    times.sort((a, b) => a - b);
    all.push(...times);
    console.log(
      `${shape.name}: p50 ${ms(percentile(times, 50))}, p95 ${ms(percentile(times, 95))} (${first} rows on page 1)`,
    );
    if (values.explain && last !== null) {
      const query = catalog.compile(last);
      const plan = await db.executeQuery<{ 'QUERY PLAN': string }>(
        CompiledQuery.raw(`explain (analyze, buffers) ${query.sql}`, [...query.parameters]),
      );
      console.log(plan.rows.map((r) => r['QUERY PLAN']).join('\n'));
    }
  }
  all.sort((a, b) => a - b);
  console.log(`all shapes: p50 ${ms(percentile(all, 50))}, p95 ${ms(percentile(all, 95))}`);
  if (users > 1) {
    // Each user runs every shape in turn, all users at once: what eval 14 measures under load.
    const times: number[] = [];
    await Promise.all(
      Array.from({ length: users }, async (_, user) => {
        for (let i = 0; i < runs; i++) {
          const shape = SHAPES[(i + user) % SHAPES.length]!;
          const started = performance.now();
          await use.execute({ filters: shape.filters, limit: 20 });
          times.push(performance.now() - started);
        }
      }),
    );
    times.sort((a, b) => a - b);
    console.log(
      `${users} users at once, every shape: p50 ${ms(percentile(times, 50))}, p95 ${ms(percentile(times, 95))}`,
    );
  }
} finally {
  await db.destroy();
}
