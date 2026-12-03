import { loadConfig } from '../../../config/config.js';
import { createDatabase } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import { RefreshTitleWordWeights } from '../application/refresh-title-word-weights.js';
import { KyselyTitleWordWeights } from '../infrastructure/kysely-title-word-weights.js';

/**
 * pnpm title-weights: weighs every open title's words now, as the worker does daily at 06:00 UTC.
 * Safe to run again: a weight that did not change is not written.
 */
const config = loadConfig(process.env);
const db = createDatabase(config.databaseUrl, { max: 1, queryTimeoutMs: null });
try {
  const { written, removed } = await new RefreshTitleWordWeights(
    new KyselyTitleWordWeights(db),
    systemClock,
  ).execute();
  console.log(`title-weights: ${written} written, ${removed} removed`);
} finally {
  await db.destroy();
}
