import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type { JobRepository } from '../application/ports/catalog-store.js';

export class KyselyJobs implements JobRepository {
  constructor(private readonly db: Database) {}

  async closeWhereNoOpenPosting(jobIds: string[], at: Date): Promise<number> {
    if (jobIds.length === 0) return 0;
    const result = await this.db
      .updateTable('jobs')
      // Retention rule: the text goes; company, title, tags and dates stay.
      .set({ status: 'closed', description: null, excerpt: null, updated_at: at })
      .where(sql<boolean>`id = any(${jobIds}::bigint[])`)
      .where('status', '=', 'open')
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom('postings')
              .select('postings.id')
              .whereRef('postings.job_id', '=', 'jobs.id')
              .where('postings.closed_at', 'is', null),
          ),
        ),
      )
      .executeTakeFirst();
    return Number(result.numUpdatedRows);
  }
}
