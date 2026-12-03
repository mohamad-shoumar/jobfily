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
import { GetMyShortlist } from '../modules/shortlist/application/my-shortlist.js';
import { filtersFor } from '../modules/shortlist/domain/my-filters.js';
import { KyselyHiddenJobs } from '../modules/shortlist/infrastructure/kysely-hidden-jobs.js';
import { KyselySavedFilters } from '../modules/shortlist/infrastructure/kysely-saved-filters.js';
import type { Database } from '../database/database.js';

/**
 * pnpm bench-shortlist [--runs 40] [--users 1] [--explain] [--hidden N]: times the shortlist (weights
 * read, query, reasons) on the database DATABASE_URL names, for a few filter shapes one after
 * another, and prints p50 and p95 per shape and over all runs. --explain also prints EXPLAIN
 * (ANALYZE, BUFFERS) for each shape's query. With --users N, N users then run the shapes at once.
 * With --hidden N, a made-up user saves each shape as their filters and hides the shape's N
 * top-ranked jobs, and GET /me/shortlist's use case (saved filters, hidden job ids, the query) is
 * timed; next to it, for comparison only, the same query with the hidden jobs left out by an
 * anti-join on hidden_jobs instead of the list of ids. The user is deleted at the end. Eval 14's
 * target (p95 < 500 ms) is on Neon at 0.25 CU; a local run is a first check.
 */
const { values } = parseArgs({
  options: {
    runs: { type: 'string', default: '40' },
    users: { type: 'string', default: '1' },
    explain: { type: 'boolean', default: false },
    hidden: { type: 'string', default: '0' },
  },
});
const runs = Number(values.runs);
const users = Number(values.users);
const hiddenCount = Number(values.hidden);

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

/**
 * For comparison only: the shortlist query with a user's hidden jobs left out by an anti-join on
 * hidden_jobs inside the SQL, instead of the list of ids the use case passes. Not used by the api:
 * a raw query cannot run through userScoped (data rule 7).
 */
class AntiJoinShortlist extends KyselyShortlist {
  constructor(
    db: Database,
    private readonly userId: string,
  ) {
    super(db);
  }
  override compile(search: ShortlistSearch) {
    const query = super.compile(search);
    const text = query.sql.replace(
      /j\.id <> all\((\$\d+)::bigint\[\]\)/,
      (_m, param: string) =>
        `cardinality(${param}::bigint[]) >= 0 and not exists (select 1 from hidden_jobs h ` +
        `where h.user_id = '${this.userId}' and h.job_id = j.id)`,
    );
    if (text === query.sql) throw new Error('bench: the exclusion clause was not found');
    return { ...query, sql: text };
  }
}

/** Times `run` like the shapes above: 3 warm-up runs, then `runs` timed ones; sorted times. */
async function timed(run: () => Promise<unknown>): Promise<number[]> {
  const times: number[] = [];
  for (let i = 0; i < runs + 3; i++) {
    const started = performance.now();
    await run();
    if (i >= 3) times.push(performance.now() - started);
  }
  return times.sort((a, b) => a - b);
}

/** The shape's `count` top-ranked job ids, paged through as a user would see them. */
async function topJobIds(filters: Filters, count: number): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | null = null;
  while (ids.length < count) {
    const page = await use.execute({ filters, cursor, limit: 50 });
    ids.push(...page.jobs.map((j) => j.id));
    if (page.nextCursor === null) break;
    cursor = page.nextCursor;
  }
  return ids.slice(0, count);
}

/** --hidden N: a made-up user hides each shape's N top jobs; their shortlist is timed. */
async function benchHidden(): Promise<void> {
  const { id: userId } = await db
    .insertInto('users')
    .values({ email: `bench-${Date.now()}@example.com` })
    .returning('id')
    .executeTakeFirstOrThrow();
  const savedFilters = new KyselySavedFilters(db);
  const hiddenJobs = new KyselyHiddenJobs(db);
  const mine = new GetMyShortlist(savedFilters, hiddenJobs, use);
  const antiJoin = new GetShortlist(
    new AntiJoinShortlist(db, userId),
    new KyselyTitleWordWeights(db),
    systemClock,
  );
  try {
    const seam: number[] = [];
    const anti: number[] = [];
    for (const shape of SHAPES) {
      const ids = await topJobIds(shape.filters, hiddenCount);
      await db.deleteFrom('hidden_jobs').where('user_id', '=', userId).execute();
      const at = new Date();
      for (let i = 0; i < ids.length; i += 500) {
        await db
          .insertInto('hidden_jobs')
          .values(
            ids.slice(i, i + 500).map((jobId) => ({
              user_id: userId,
              job_id: jobId,
              reason: 'other',
              created_at: at,
            })),
          )
          .execute();
      }
      await savedFilters.save(
        userId,
        { ...shape.filters, postedWithinDays: shape.filters.postedWithinDays ?? null },
        at,
      );
      const first = await mine.execute(userId, { overrides: {}, limit: 20 });
      const hiddenOnPage = first.page.jobs.filter((j) => ids.includes(j.id)).length;
      if (hiddenOnPage > 0) throw new Error(`bench: ${hiddenOnPage} hidden jobs came back`);
      const a = await timed(() => mine.execute(userId, { overrides: {}, limit: 20 }));
      const b = await timed(async () => {
        const saved = await savedFilters.find(userId);
        return antiJoin.execute({ filters: filtersFor(saved!.filters, {}).filters, limit: 20 });
      });
      seam.push(...a);
      anti.push(...b);
      console.log(
        `${shape.name}, ${ids.length} hidden: ids to the query p50 ${ms(percentile(a, 50))}, ` +
          `p95 ${ms(percentile(a, 95))}; anti-join (comparison) p50 ${ms(percentile(b, 50))}, ` +
          `p95 ${ms(percentile(b, 95))} (${first.page.jobs.length} rows on page 1)`,
      );
    }
    seam.sort((x, y) => x - y);
    anti.sort((x, y) => x - y);
    console.log(
      `all shapes, ${hiddenCount} hidden: ids to the query p50 ${ms(percentile(seam, 50))}, ` +
        `p95 ${ms(percentile(seam, 95))}; anti-join p50 ${ms(percentile(anti, 50))}, ` +
        `p95 ${ms(percentile(anti, 95))}`,
    );
  } finally {
    await db.deleteFrom('users').where('id', '=', userId).execute();
  }
}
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
  if (hiddenCount > 0) await benchHidden();
} finally {
  await db.destroy();
}
