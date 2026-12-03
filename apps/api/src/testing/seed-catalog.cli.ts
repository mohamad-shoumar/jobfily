import { parseArgs } from 'node:util';
import { loadConfig } from '../config/config.js';
import { createDatabase } from '../database/database.js';
import { KyselyTitleWordWeights } from '../modules/shortlist/infrastructure/kysely-title-word-weights.js';
import { seedSyntheticCatalog } from './synthetic-catalog.js';

/**
 * pnpm seed-catalog [--jobs 56000] [--closed 10000] [--other-postings 270000] [--seed 1]
 * [--description 4000]: fills a
 * migrated, empty local database with a made-up catalog shaped like the real one
 * (testing/synthetic-catalog.ts), then weighs its title words, so the shortlist can be measured
 * (pnpm bench-shortlist) or tried in the web app. Refuses a database that already holds jobs.
 */
const { values } = parseArgs({
  options: {
    jobs: { type: 'string', default: '56000' },
    closed: { type: 'string', default: '10000' },
    seed: { type: 'string', default: '1' },
    description: { type: 'string', default: '4000' },
    'other-postings': { type: 'string', default: '270000' },
  },
});
const count = (name: string, value: string): number => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) {
    console.error(`--${name} must be a whole number`);
    process.exit(2);
  }
  return n;
};
const options = {
  openJobs: count('jobs', values.jobs),
  closedJobs: count('closed', values.closed),
  seed: count('seed', values.seed),
  descriptionChars: count('description', values.description),
  otherPostings: count('other-postings', values['other-postings']),
  now: new Date(),
};

const config = loadConfig(process.env);
const db = createDatabase(config.databaseUrl, { max: 2, queryTimeoutMs: null });
try {
  const existing = await db
    .selectFrom('jobs')
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .executeTakeFirstOrThrow();
  if (Number(existing.n) > 0) {
    console.error(`seed-catalog: the database already holds ${existing.n} jobs; use an empty one`);
    process.exitCode = 1;
  } else {
    const started = Date.now();
    const seeded = await seedSyntheticCatalog(db, options, (n) => {
      if (n % 10_000 === 0) console.log(`seed-catalog: ${n} jobs written`);
    });
    const weights = await new KyselyTitleWordWeights(db).refresh(new Date());
    console.log(
      `seed-catalog: ${seeded.jobs} jobs (${options.openJobs} open), ${seeded.postings} postings, ` +
        `${seeded.companies} companies, ${weights.written} title words weighed, ` +
        `in ${((Date.now() - started) / 1000).toFixed(1)} s`,
    );
  }
} finally {
  await db.destroy();
}
