import { loadConfig } from '../../../config/config.js';
import { createDatabase } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import { AiBackfill, HeldAiTagJobs } from '../application/ai-backfill.js';
import { AiTagPosting } from '../application/ai-tag-posting.js';
import { AiTagger } from '../application/ai-tagger/ai-tagger.js';
import { FetchBoard } from '../application/fetch-board.js';
import { utcDay } from '../domain/tagger/stored-tags.js';
import { ClaudeCliTagModel } from '../infrastructure/ai/claude-cli-tag-model.js';
import { holdBackfill } from '../infrastructure/backfill-lock.js';
import { boardSources } from '../infrastructure/board-sources.js';
import { FetchHttpClient } from '../infrastructure/http/fetch-http-client.js';
import { KyselyCatalogStore } from '../infrastructure/kysely-catalog-store.js';
import { KyselySpendLedger } from '../infrastructure/kysely-spend-ledger.js';
import { parseBackfillArgs } from './ai-backfill.args.js';
import { describeEnding, exitStatus } from './ai-backfill.report.js';
import { loadCatalogConfig } from './catalog.config.js';

/**
 * pnpm ai-backfill [--days N] [--limit N] [--dry-run]: reads the open postings first seen in the last
 * N days that the AI tagger has not read, in this process, through the Claude Code CLI on this
 * computer. It needs no worker, and works against any database it can reach.
 * CATALOG_AI_DAILY_USD is the same daily cap the worker keeps, counted in that database.
 *
 * Ctrl-C finishes the postings being read and stops. Run it again to go on.
 * Exit status: 0 it read what it was asked to, or stopped at the limit, the cap or on request; 1 the
 * model or the database could not be used, another backfill is at work on that database, or all that
 * was tried failed; 2 nothing was tried (a wrong command line or setting).
 */
let args: ReturnType<typeof parseBackfillArgs>;
try {
  args = parseBackfillArgs(process.argv.slice(2));
} catch (error) {
  console.error((error as Error).message);
  process.exit(2);
}
const capSet = Boolean(process.env.CATALOG_AI_DAILY_USD);
if (!args.dryRun && !capSet) {
  console.error(
    'ai-backfill: set CATALOG_AI_DAILY_USD, the most one UTC day may cost at API list price ' +
      '(for example 0.50), or use --dry-run to see how much there is to read',
  );
  process.exit(2);
}
const config = loadConfig(process.env);
// Running this command asks for the tagger; CATALOG_AI_TAGGER is the worker's switch. The cap below is
// only there to load a dry run's settings: a dry run reads nothing.
const { ai } = loadCatalogConfig({
  ...process.env,
  CATALOG_AI_TAGGER: 'claude-cli',
  CATALOG_AI_DAILY_USD: process.env.CATALOG_AI_DAILY_USD || '1',
});
if (ai.tagger === 'off') throw new Error('unreachable: the tagger was just set');

const stopping = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => {
    if (!stopping.signal.aborted) console.log('stopping: finishing the postings being read');
    stopping.abort();
  });
}

const db = createDatabase(config.databaseUrl, { max: Math.min(ai.concurrency + 1, 5) });
let release = async () => {};
try {
  const clock = systemClock;
  const held = new HeldAiTagJobs();
  const store = new KyselyCatalogStore(db, () => held);
  const tagger = new AiTagger(new ClaudeCliTagModel({ timeoutMs: ai.timeoutMs }));
  const ledger = new KyselySpendLedger(db);
  const backfill = new AiBackfill({
    postings: store.postings,
    fetchBoard: new FetchBoard({
      store,
      sources: boardSources,
      http: new FetchHttpClient(),
      clock,
      aiTaggerVersion: tagger.version,
    }),
    held,
    tagPosting: new AiTagPosting({ store, tagger, ledger, clock, capUsd: ai.dailyUsd }),
    clock,
    aiVersion: tagger.version,
    log: (line) => console.log(line),
  });
  const today = async () => {
    const day = await ledger.total(utcDay(clock.now()));
    const cap = capSet ? ` of the $${ai.dailyUsd} daily cap` : '';
    return (
      `today (${day.day} UTC): $${day.spentUsd.toFixed(4)} spent${cap}, ` +
      `${day.postings} postings tried`
    );
  };

  if (!args.dryRun)
    release = await holdBackfill(config.databaseUrl, () => {
      console.error('ai-backfill: the database connection broke: stopping');
      stopping.abort();
    });
  const plan = await backfill.plan(args.days);
  console.log(
    [
      `ai-backfill (${tagger.version}): open postings first seen since ${plan.since.toISOString()} ` +
        `and not read by the model: ${plan.developer} developer, ${plan.notDeveloper} other, ` +
        `on ${plan.boardIds.length} boards`,
      `estimated cost of all of them: $${plan.estimateUsd.toFixed(4)} at API list price`,
      await today(),
    ].join('\n'),
  );
  if (args.dryRun) {
    console.log('dry run: nothing read');
  } else {
    const report = await backfill.run(plan, {
      limit: args.limit,
      concurrency: ai.concurrency,
      signal: stopping.signal,
    });
    console.log(
      [
        describeEnding(report),
        `this run: ${report.read} postings read, $${report.spentUsd.toFixed(4)}; ` +
          `${report.failed} failed calls, ${report.verdictsChanged} postings changed between ` +
          `developer and other, ${report.boardsFailed} boards could not be fetched`,
        await today(),
      ].join('\n'),
    );
    process.exitCode = exitStatus(report);
  }
} catch (error) {
  console.error(`ai-backfill: ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  await release();
  await db.destroy();
}
