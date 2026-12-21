import { loadConfig } from '../../../config/config.js';
import { createDatabase } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import { utcDay } from '../../catalog/domain/tagger/stored-tags.js';
import { ClaudeCliTagModel } from '../../catalog/infrastructure/ai/claude-cli-tag-model.js';
import { KyselySpendLedger } from '../../catalog/infrastructure/kysely-spend-ledger.js';
import { loadCatalogConfig } from '../../catalog/interface/catalog.config.js';
import { CategorizeQuestions } from '../application/categorize-questions.js';
import { QuestionCategorizer } from '../application/question-categorizer/categorizer.js';
import { KyselyQuestionCategories } from '../infrastructure/kysely-question-categories.js';
import { parseCategorizeArgs } from './question-cli.args.js';

/**
 * pnpm categorize-questions [--limit N] [--dry-run]: puts each question of question_categories that
 * has no category yet (pnpm question-inventory adds them) in one, or in "unknown", through the Claude
 * Code CLI on this computer, 25 questions a call. CATALOG_AI_DAILY_USD is the daily cap, shared with
 * the catalog tagger and counted in the same database.
 *
 * Ctrl-C finishes the batch being asked and stops; run it again to go on.
 * Exit status: 0 done, or stopped at the limit, the cap or on request; 1 the model or the database
 * could not be used, or calls kept failing; 2 a wrong command line or setting.
 */
let args: ReturnType<typeof parseCategorizeArgs>;
try {
  args = parseCategorizeArgs(process.argv.slice(2));
} catch (error) {
  console.error((error as Error).message);
  process.exit(2);
}
const capSet = Boolean(process.env.CATALOG_AI_DAILY_USD);
if (!args.dryRun && !capSet) {
  console.error(
    'categorize-questions: set CATALOG_AI_DAILY_USD, the most one UTC day may cost at API list ' +
      'price (for example 0.50), or use --dry-run to see how much there is to do',
  );
  process.exit(2);
}
const config = loadConfig(process.env);
const { ai } = loadCatalogConfig({
  ...process.env,
  CATALOG_AI_TAGGER: 'claude-cli',
  CATALOG_AI_DAILY_USD: process.env.CATALOG_AI_DAILY_USD || '1',
});
if (ai.tagger === 'off') throw new Error('unreachable: the tagger was just set');

const stopping = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => {
    if (!stopping.signal.aborted) console.log('stopping: finishing the batch being asked');
    stopping.abort();
  });
}

const db = createDatabase(config.databaseUrl, { max: 2 });
try {
  const ledger = new KyselySpendLedger(db);
  const categorizer = new QuestionCategorizer(new ClaudeCliTagModel({ timeoutMs: ai.timeoutMs }));
  const store = new KyselyQuestionCategories(db);
  const use = new CategorizeQuestions({
    store,
    categorizer,
    ledger,
    clock: systemClock,
    capUsd: ai.dailyUsd,
    log: (line) => console.log(line),
  });
  const today = async () => {
    const day = await ledger.total(utcDay(systemClock.now()));
    const cap = capSet ? ` of the $${ai.dailyUsd} daily cap (shared with the catalog tagger)` : '';
    return `today (${day.day} UTC): $${day.spentUsd.toFixed(4)} spent${cap}`;
  };
  const plan = await use.plan();
  console.log(
    [
      `categorize-questions (${categorizer.version}): ${plan.toDo} questions with no category`,
      `estimated cost: $${plan.estimateUsd.toFixed(4)} at API list price`,
      await today(),
    ].join('\n'),
  );
  if (args.dryRun) console.log('dry run: nothing asked');
  else {
    const report = await use.run({ limit: args.limit, signal: stopping.signal });
    const counts = await store.counts();
    console.log(
      [
        `stopped: ${report.stop}${report.reason ? ` (${report.reason})` : ''}`,
        `this run: ${report.categorised} categorised (${report.confident} confident, ` +
          `${report.unknown} unknown), ${report.failedBatches} failed batches, ` +
          `$${report.spentUsd.toFixed(4)}`,
        `stored: ${counts.seen} questions, ${counts.categorised} categorised, ` +
          `${counts.confident} confident, ${counts.unknown} unknown`,
        await today(),
      ].join('\n'),
    );
    process.exitCode = report.stop === 'unavailable' || report.stop === 'failing' ? 1 : 0;
  }
} catch (error) {
  console.error(`categorize-questions: ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
