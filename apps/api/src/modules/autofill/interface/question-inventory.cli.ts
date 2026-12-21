import type { FormQuestion } from '@jobfily/shared';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../../../config/config.js';
import { createDatabase } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import { FetchHttpClient } from '../../catalog/infrastructure/http/fetch-http-client.js';
import { distinctQuestions } from '../domain/question-inventory.js';
import { fixtureQuestions } from '../infrastructure/fixture-questions.js';
import { openSiteJobs, runQuestions } from '../infrastructure/inventory-sources.js';
import { JobSiteQuestions } from '../infrastructure/job-site-questions.js';
import { KyselyQuestionCategories } from '../infrastructure/kysely-question-categories.js';
import { parseInventoryArgs } from './question-cli.args.js';

/**
 * pnpm question-inventory [--no-fixtures] [--no-runs] [--sites N] [--dry-run]: adds the questions
 * application forms ask to the shared question_categories table of DATABASE_URL, once per question
 * key, with no category yet (pnpm categorize-questions sets it). From the real forms saved in the
 * repo, the questions every user's last fills saw (their words only), and, with --sites, the forms
 * of N open Greenhouse and Workable postings, one per board, asked a second apart.
 *
 * Exit status: 0 done; 1 the database could not be used; 2 a wrong command line.
 */
let args: ReturnType<typeof parseInventoryArgs>;
try {
  args = parseInventoryArgs(process.argv.slice(2));
} catch (error) {
  console.error((error as Error).message);
  process.exit(2);
}
const root = fileURLToPath(new URL('../../../../../../', import.meta.url));
const config = loadConfig(process.env);
const db = createDatabase(config.databaseUrl, { max: 2 });
try {
  const read: FormQuestion[] = [];
  const say = (source: string, questions: FormQuestion[]) => {
    console.log(`${source}: ${questions.length} questions`);
    read.push(...questions);
  };
  if (args.fixtures) say('saved forms in the repo', fixtureQuestions(root));
  if (args.runs) say("users' past fills", await runQuestions(db));
  if (args.sites > 0) {
    const sites = new JobSiteQuestions(new FetchHttpClient(), systemClock);
    const jobs = await openSiteJobs(db, args.sites);
    const asked: FormQuestion[] = [];
    let forms = 0;
    for (const job of jobs) {
      const questions = await sites.read(job, 'question-inventory');
      if (Array.isArray(questions)) {
        forms += 1;
        asked.push(...questions);
      }
    }
    say(`job sites (${forms} of ${jobs.length} forms read)`, asked);
  }
  const distinct = distinctQuestions(read);
  console.log(`distinct questions: ${distinct.length}`);
  if (args.dryRun) console.log('dry run: nothing stored');
  else {
    const store = new KyselyQuestionCategories(db);
    const added = await store.addSeen(distinct, systemClock.now());
    const counts = await store.counts();
    console.log(
      `new: ${added}; stored now: ${counts.seen}, of which ${counts.categorised} categorised ` +
        `(${counts.confident} confident, ${counts.unknown} unknown)`,
    );
  }
} catch (error) {
  console.error(`question-inventory: ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
