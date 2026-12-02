import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type { PingAnswer, PingAnswers } from '../application/ping.js';

/** The one `app_meta` row that holds the newest answer: the job id as value, its time as updated_at. */
const KEY = 'queue.ping.latest';

/**
 * Ping answers in `app_meta`, as one row: only the newest answer is kept, so pings never grow the
 * table and `latest()` is a primary-key read on every /health.
 */
export class KyselyPingAnswers implements PingAnswers {
  constructor(private readonly db: Database) {}

  async record({ jobId, answeredAt }: PingAnswer): Promise<void> {
    // Replaces the row only with a newer answer to another job. A job retried after its worker
    // died mid-run writes the same id again and changes nothing; an older job's late write never
    // replaces a newer answer.
    await this.db
      .insertInto('app_meta')
      .values({ key: KEY, value: jobId, updated_at: answeredAt })
      .onConflict((oc) =>
        oc
          .column('key')
          .doUpdateSet({
            value: (eb) => eb.ref('excluded.value'),
            updated_at: (eb) => eb.ref('excluded.updated_at'),
          })
          .where(sql<boolean>`app_meta.value <> excluded.value`)
          .where(sql<boolean>`app_meta.updated_at < excluded.updated_at`),
      )
      .execute();
  }

  async latest(): Promise<PingAnswer | null> {
    const row = await this.db
      .selectFrom('app_meta')
      .select(['value', 'updated_at'])
      .where('key', '=', KEY)
      .executeTakeFirst();
    return row ? { jobId: row.value, answeredAt: new Date(row.updated_at) } : null;
  }
}
