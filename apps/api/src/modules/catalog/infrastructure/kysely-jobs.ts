import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type {
  JobKey,
  JobPosting,
  JobRepository,
  JobUpdate,
  NewJob,
} from '../application/ports/catalog-store.js';
import { fromRow, type TagsRow } from './kysely-posting-tags.js';

/** Any fixed number: the first half of the advisory lock key, so a job key lock is ours alone. */
const JOB_KEY_LOCK = 52_017;

/** Rows per insert: 16 values each keeps one statement far under Postgres's 65,535 parameters. */
const BATCH = 1000;

export class KyselyJobs implements JobRepository {
  constructor(private readonly db: Database) {}

  async lockKeys(keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    // One statement, one sorted order for every caller: hashtext collisions only make two keys
    // share a turn. The ORDER BY in the subquery fixes the order the locks are taken in.
    await sql`
      select pg_advisory_xact_lock(${JOB_KEY_LOCK}, h)
      from (select distinct hashtext(k) as h from unnest(${keys}::text[]) as k order by h) as locks`.execute(
      this.db,
    );
  }

  async find(jobIds: string[]): Promise<Map<string, JobKey>> {
    if (jobIds.length === 0) return new Map();
    const rows = await this.db
      .selectFrom('jobs')
      .select(['id', 'dedup_key', 'status'])
      .where(sql<boolean>`id = any(${jobIds}::bigint[])`)
      .execute();
    return new Map(rows.map((r) => [r.id, { key: r.dedup_key, status: r.status }]));
  }

  async openByKeys(keys: string[]): Promise<Map<string, string>> {
    if (keys.length === 0) return new Map();
    const rows = await this.db
      .selectFrom('jobs')
      .select(['id', 'dedup_key'])
      .where(sql<boolean>`dedup_key = any(${keys}::text[])`)
      .where('status', '=', 'open')
      .execute();
    return new Map(rows.map((r) => [r.dedup_key, r.id]));
  }

  async create(jobs: NewJob[], at: Date): Promise<Map<string, string>> {
    const ids = new Map<string, string>();
    for (let i = 0; i < jobs.length; i += BATCH) {
      const values = jobs.slice(i, i + BATCH).map((job) => ({
        company_id: job.companyId,
        title: job.text.title,
        role: job.tags.role,
        level: job.tags.level,
        years_min: job.tags.yearsMin,
        arrangement: job.tags.arrangement,
        countries: job.tags.countries,
        skill_bits: job.tags.skillBits,
        skills: job.tags.skills,
        excerpt: job.text.excerpt,
        description: job.text.description,
        posted_at: job.postedAt,
        evidence: JSON.stringify(job.tags.evidence),
        tagger_version: job.tags.taggerVersion,
        dedup_key: job.key,
        created_at: at,
        updated_at: at,
      }));
      const rows = await this.db
        .insertInto('jobs')
        .values(values)
        // The unique index on open jobs' keys: a key another transaction opened is skipped here.
        .onConflict((oc) => oc.column('dedup_key').where('status', '=', 'open').doNothing())
        .returning(['id', 'dedup_key'])
        .execute();
      for (const row of rows) ids.set(row.dedup_key, row.id);
    }
    return ids;
  }

  async reopen(jobId: string, at: Date): Promise<void> {
    await this.db
      .updateTable('jobs')
      .set({ status: 'open', updated_at: at })
      .where('id', '=', jobId)
      .where('status', '=', 'closed')
      .execute();
  }

  async postingsOf(jobIds: string[]): Promise<Map<string, JobPosting[]>> {
    const byJob = new Map<string, JobPosting[]>();
    if (jobIds.length === 0) return byJob;
    const rows = await this.db
      .selectFrom('postings')
      .innerJoin('posting_tags', 'posting_tags.posting_id', 'postings.id')
      .selectAll('posting_tags')
      .select('postings.job_id')
      .where(sql<boolean>`postings.job_id = any(${jobIds}::bigint[])`)
      .where('postings.closed_at', 'is', null)
      .where('postings.verdict', '=', 'developer')
      .where('posting_tags.role', 'is not', null)
      .where('posting_tags.role', '<>', 'not_developer')
      .execute();
    for (const row of rows) {
      const jobId = row.job_id!;
      const posting: JobPosting = {
        postingId: row.posting_id,
        taggedAt: row.tagged_at,
        stored: fromRow(row as TagsRow),
      };
      byJob.set(jobId, [...(byJob.get(jobId) ?? []), posting]);
    }
    return byJob;
  }

  async update(jobId: string, next: JobUpdate, at: Date): Promise<boolean> {
    const { tags, text } = next;
    // Each new value once, as SQL; the row is written only when one of them differs (data rule 3).
    const values = {
      role: sql`${tags.role}::text`,
      level: sql`${tags.level}::text`,
      years_min: sql`${tags.yearsMin}::smallint`,
      arrangement: sql`${tags.arrangement}::text`,
      countries: sql`${tags.countries}::text[]`,
      skills: sql`${tags.skills}::text[]`,
      skill_bits: sql`${tags.skillBits}::bit(320)`,
      evidence: sql`${JSON.stringify(tags.evidence)}::jsonb`,
      tagger_version: sql`${tags.taggerVersion}::text`,
      // Text only from the lead posting in hand; otherwise the job keeps what it has.
      title: text !== null ? sql`${text.title}::text` : sql`title`,
      description: text !== null ? sql`${text.description}::text` : sql`description`,
      excerpt: text !== null ? sql`${text.excerpt}::text` : sql`excerpt`,
      // The earliest posted date seen: least() ignores a null on either side.
      posted_at: sql`least(posted_at, ${next.postedAt}::timestamptz)`,
    };
    const columns = Object.keys(values);
    const exprs = Object.values(values);
    const result = await sql`
      update jobs set ${sql.join(
        columns.map((c, i) => sql`${sql.ref(c)} = ${exprs[i]}`),
        sql`, `,
      )}, updated_at = ${at}
      where id = ${jobId} and status = 'open'
        and (${sql.join(columns.map((c) => sql.ref(c)))}) is distinct from (${sql.join(exprs)})`.execute(
      this.db,
    );
    return Number(result.numAffectedRows ?? 0) > 0;
  }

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
