import { loadConfig } from '../../../config/config.js';
import { createDatabase } from '../../../database/database.js';
import { PgBossJobQueue } from '../../platform/infrastructure/pg-boss-job-queue.js';
import { loadPlatformConfig } from '../../platform/interface/platform.config.js';
import { EnqueueAttachBacklog } from '../application/attach-backlog.js';
import { JobQueueFetchQueue } from '../infrastructure/job-queue-fetch-queue.js';
import { KyselyPostings } from '../infrastructure/kysely-postings.js';
import { parseAttachBacklogArgs } from './attach-backlog.args.js';

/**
 * pnpm attach-backlog [--dry-run]: counts the open developer postings that have no job, by board,
 * and queues one fetch per such board; the worker's fetch reads the text and attaches them. Safe to
 * run again: once those fetches are done it finds nothing and queues nothing.
 */
let args: ReturnType<typeof parseAttachBacklogArgs>;
try {
  args = parseAttachBacklogArgs(process.argv.slice(2));
} catch (error) {
  console.error((error as Error).message);
  process.exit(2);
}
const config = loadConfig(process.env);

const db = createDatabase(config.databaseUrl, { max: 1 });
const queue = new PgBossJobQueue({
  databaseUrl: config.databaseUrl,
  role: 'api',
  poolSize: 1,
  queue: loadPlatformConfig(process.env).queue,
  onError: (error) => console.error(`queue: ${error.message}`),
});
try {
  const plan = await new EnqueueAttachBacklog({
    postings: new KyselyPostings(db),
    fetchQueue: new JobQueueFetchQueue(queue),
  }).execute(args);
  console.log(
    [
      `attach-backlog: ${plan.postings} open developer postings with no job, on ${plan.boards} boards`,
      args.dryRun
        ? 'dry run: nothing queued'
        : `queued ${plan.queued} fetches; the worker attaches their postings as it fetches them`,
    ].join('\n'),
  );
} finally {
  await queue.stop();
  await db.destroy();
}
