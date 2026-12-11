import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type { FillJob, FillJobs } from '../application/ports/fill-jobs.js';

/** Jobs and their postings, which are no one's: read without a user. Job ids come checked. */
export class KyselyFillJobs implements FillJobs {
  constructor(private readonly db: Database) {}

  async find(jobId: string): Promise<FillJob | null> {
    const row = await this.db
      .selectFrom('jobs as j')
      .innerJoin('companies as c', 'c.id', 'j.company_id')
      .innerJoin('postings as p', 'p.job_id', 'j.id')
      .innerJoin('boards as b', 'b.id', 'p.board_id')
      .leftJoin('posting_tags as t', 't.posting_id', 'p.id')
      .select(['j.id', 'j.title', 'j.countries', 'c.name as company'])
      .select(['p.url', 'p.external_id', 'p.closed_at', 'b.ats', 'b.slug'])
      .where('j.id', '=', jobId)
      .where('p.verdict', '=', 'developer')
      // Open ones first, or else the one closed last; then the shortlist's order (KyselyJobDetails).
      .orderBy('p.closed_at', (o) => o.desc().nullsFirst())
      .orderBy(sql`coalesce(t.ai_path is not null and t.ai_fallback is null, false)`, 'desc')
      .orderBy('t.tagged_at', (o) => o.desc().nullsLast())
      .orderBy('p.id')
      .limit(1)
      .executeTakeFirst();
    if (!row) return null;
    return {
      id: row.id,
      title: row.title,
      company: row.company,
      countries: row.countries,
      status: row.closed_at === null ? 'open' : 'closed',
      ats: row.ats,
      boardSlug: row.slug,
      externalId: row.external_id,
      url: row.url,
    };
  }

  async company(jobId: string): Promise<string | null> {
    const row = await this.db
      .selectFrom('jobs as j')
      .innerJoin('companies as c', 'c.id', 'j.company_id')
      .select('c.name')
      .where('j.id', '=', jobId)
      .executeTakeFirst();
    return row?.name ?? null;
  }
}
