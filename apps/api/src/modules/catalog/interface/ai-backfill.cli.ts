import { loadConfig } from '../../../config/config.js';
import { createDatabase } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import { PgBossJobQueue } from '../../platform/infrastructure/pg-boss-job-queue.js';
import { loadPlatformConfig } from '../../platform/interface/platform.config.js';
import { EnqueueAiBackfill } from '../application/ai-backfill.js';
import { AiTagger } from '../application/ai-tagger/ai-tagger.js';
import { utcDay } from '../domain/tagger/stored-tags.js';
import { ClaudeCliTagModel } from '../infrastructure/ai/claude-cli-tag-model.js';
import { JobQueueFetchQueue } from '../infrastructure/job-queue-fetch-queue.js';
import { KyselyPostings } from '../infrastructure/kysely-postings.js';
import { KyselySpendLedger } from '../infrastructure/kysely-spend-ledger.js';
import { parseBackfillArgs } from './ai-backfill.args.js';
import { loadCatalogConfig } from './catalog.config.js';

/**
 * pnpm ai-backfill [--days N] [--dry-run]: queues the AI tagger for open postings first seen in the
 * last N days that it has not read, through the same queue and daily cap as the daily fetch. It
 * starts no model call itself: the worker does, when CATALOG_AI_TAGGER is on.
 */
let args: ReturnType<typeof parseBackfillArgs>;
try {
  args = parseBackfillArgs(process.argv.slice(2));
} catch (error) {
  console.error((error as Error).message);
  process.exit(2);
}
const config = loadConfig(process.env);
const catalog = loadCatalogConfig(process.env);
if (!args.dryRun && catalog.ai.tagger === 'off') {
  console.error(
    'ai-backfill: CATALOG_AI_TAGGER is off, so nothing would read the jobs; try --dry-run',
  );
  process.exit(2);
}

const db = createDatabase(config.databaseUrl, { max: 1 });
const queue = new PgBossJobQueue({
  databaseUrl: config.databaseUrl,
  role: 'api',
  poolSize: 1,
  queue: loadPlatformConfig(process.env).queue,
  onError: (error) => console.error(`queue: ${error.message}`),
});
try {
  // Only the version string is read from the tagger here; no model is called.
  const aiVersion = new AiTagger(new ClaudeCliTagModel()).version;
  const plan = await new EnqueueAiBackfill({
    postings: new KyselyPostings(db),
    fetchQueue: new JobQueueFetchQueue(queue),
    clock: systemClock,
    aiVersion,
  }).execute(args);
  const today = await new KyselySpendLedger(db).total(utcDay(systemClock.now()));
  const cap = catalog.ai.tagger === 'off' ? null : catalog.ai.dailyUsd;
  console.log(
    [
      `ai-backfill (${aiVersion}): open postings first seen since ${plan.since.toISOString()} ` +
        `and not read by the model: ${plan.developer} developer, ${plan.notDeveloper} other, ` +
        `on ${plan.boards} boards`,
      `estimated cost: $${plan.estimateUsd.toFixed(4)} at API list price ` +
        `(full read $1.12 and title check $0.23 per 1,000, measured on the tune set)`,
      `today (${today.day} UTC): $${today.spentUsd.toFixed(4)} spent` +
        (cap === null ? ' (the AI tagger is off)' : ` of the $${cap.toFixed(2)} daily cap`) +
        `, ${today.postings} postings read`,
      args.dryRun
        ? 'dry run: nothing queued'
        : `queued ${plan.queued} backfill fetches; the worker tags them under the daily cap`,
    ].join('\n'),
  );
} finally {
  await queue.stop();
  await db.destroy();
}
