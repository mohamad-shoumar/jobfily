import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type { PostingVerdict } from '../domain/verdict.js';
import type {
  BoardAwaitingAiRead,
  BoardAwaitingAttach,
  PostingRepository,
  PostingToSave,
  SavedPosting,
  StoredPosting,
} from '../application/ports/catalog-store.js';

/** Rows per insert: 7 values each keeps one statement far under Postgres's 65,535 parameters. */
const BATCH = 1000;

export class KyselyPostings implements PostingRepository {
  constructor(private readonly db: Database) {}

  async openOnBoard(boardId: string): Promise<StoredPosting[]> {
    const rows = await this.db
      .selectFrom('postings')
      .select(['id', 'external_id', 'content_hash', 'verdict', 'job_id', 'first_seen'])
      .where('board_id', '=', boardId)
      .where('closed_at', 'is', null)
      .execute();
    return rows.map((r) => ({
      id: r.id,
      externalId: r.external_id,
      contentHash: r.content_hash,
      verdict: r.verdict,
      jobId: r.job_id,
      firstSeen: r.first_seen,
    }));
  }

  async save(
    boardId: string,
    postings: PostingToSave[],
    at: Date,
  ): Promise<Map<string, SavedPosting>> {
    const ids = new Map<string, SavedPosting>();
    for (let i = 0; i < postings.length; i += BATCH) {
      const values = postings.slice(i, i + BATCH).map((p) => ({
        board_id: boardId,
        external_id: p.externalId,
        url: p.url,
        content_hash: p.contentHash,
        verdict: p.verdict,
        verdict_reason: p.verdictReason,
        first_seen: at,
      }));
      const rows = await this.db
        .insertInto('postings')
        .values(values)
        .onConflict((oc) =>
          oc.columns(['board_id', 'external_id']).doUpdateSet((eb) => ({
            url: eb.ref('excluded.url'),
            content_hash: eb.ref('excluded.content_hash'),
            verdict: eb.ref('excluded.verdict'),
            verdict_reason: eb.ref('excluded.verdict_reason'),
            // A developer posting keeps its job, a closed one listed again too (the attach step
            // reopens that job or moves the posting); one now not_developer leaves it.
            // In ON CONFLICT, "postings" is the stored row, before this update.
            job_id: sql<string | null>`case
              when excluded.verdict = 'developer' then postings.job_id end`,
            closed_at: null,
            // first_seen is not touched: it is when the posting was first seen, not this fetch.
          })),
        )
        .returning(['id', 'external_id', 'job_id'])
        .execute();
      for (const row of rows) ids.set(row.external_id, { id: row.id, jobId: row.job_id });
    }
    return ids;
  }

  async lockForAttach(postingIds: string[]): Promise<Map<string, string | null>> {
    if (postingIds.length === 0) return new Map();
    const rows = await this.db
      .selectFrom('postings')
      .select(['id', 'job_id'])
      .where(sql<boolean>`id = any(${postingIds}::bigint[])`)
      .orderBy('id')
      .forUpdate()
      .execute();
    return new Map(rows.map((r) => [r.id, r.job_id]));
  }

  async setJobs(moves: { postingId: string; jobId: string }[]): Promise<void> {
    if (moves.length === 0) return;
    await sql`
      update postings p set job_id = m.job_id
      from unnest(${moves.map((m) => m.postingId)}::bigint[], ${moves.map((m) => m.jobId)}::bigint[])
        as m(id, job_id)
      where p.id = m.id and p.job_id is distinct from m.job_id`.execute(this.db);
  }

  async awaitingAttach(): Promise<BoardAwaitingAttach[]> {
    const { rows } = await sql<{ board_id: string; postings: string }>`
      select p.board_id::text as board_id, count(*) as postings
      from postings p
      join boards b on b.id = p.board_id
      left join posting_tags t on t.posting_id = p.id
      where p.closed_at is null
        and p.verdict = 'developer'
        and p.job_id is null
        and b.state <> 'dead'
        -- A stored role of null or not_developer can never give a job; no tags yet is tagged by the fetch.
        and (t.posting_id is null or t.content_hash <> p.content_hash
             or (t.role is not null and t.role <> 'not_developer'))
      group by p.board_id
      order by count(*) desc, p.board_id`.execute(this.db);
    return rows.map((r) => ({ boardId: r.board_id, postings: Number(r.postings) }));
  }

  async close(postingIds: string[], at: Date): Promise<string[]> {
    if (postingIds.length === 0) return [];
    const rows = await this.db
      .updateTable('postings')
      .set({ closed_at: at })
      .where(sql<boolean>`id = any(${postingIds}::bigint[])`)
      .where('closed_at', 'is', null)
      .returning('job_id')
      .execute();
    return [...new Set(rows.flatMap((r) => (r.job_id === null ? [] : [r.job_id])))];
  }

  async setVerdict(
    postingId: string,
    verdict: PostingVerdict,
    reason: string,
  ): Promise<string | null> {
    // The job a posting leaves, read before the update clears it.
    const before = await this.db
      .selectFrom('postings')
      .select('job_id')
      .where('id', '=', postingId)
      .executeTakeFirst();
    await this.db
      .updateTable('postings')
      .set({
        verdict,
        verdict_reason: reason,
        job_id: sql<string | null>`case when ${verdict} = 'developer' then job_id end`,
      })
      .where('id', '=', postingId)
      .execute();
    return verdict === 'developer' ? null : (before?.job_id ?? null);
  }

  async awaitingAiRead(since: Date, aiVersion: string): Promise<BoardAwaitingAiRead[]> {
    // The SQL form of aiPassDone (domain/tagger/stored-tags.ts): read means tags from this version
    // at the posting's current content_hash, with no fallback or only 'invalid_reply'.
    const { rows } = await sql<{
      board_id: string;
      newest: Date;
      developer: string;
      not_developer: string;
    }>`
      select p.board_id::text as board_id, max(p.first_seen) as newest,
             count(*) filter (where p.verdict = 'developer') as developer,
             count(*) filter (where p.verdict = 'not_developer') as not_developer
      from postings p
      left join posting_tags t on t.posting_id = p.id
      where p.closed_at is null
        and p.first_seen >= ${since}
        and not coalesce(
          t.content_hash = p.content_hash
            and t.tagger_version = ${aiVersion}
            and (t.ai_fallback is null or t.ai_fallback = 'invalid_reply'),
          false)
      group by p.board_id
      order by newest desc, p.board_id`.execute(this.db);
    return rows.map((r) => ({
      boardId: r.board_id,
      newest: r.newest,
      developer: Number(r.developer),
      notDeveloper: Number(r.not_developer),
    }));
  }
}
