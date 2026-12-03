import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type { PostingVerdict } from '../domain/verdict.js';
import type {
  PostingRepository,
  PostingToSave,
  StoredPosting,
} from '../application/ports/catalog-store.js';

/** Rows per insert: 7 values each keeps one statement far under Postgres's 65,535 parameters. */
const BATCH = 1000;

export class KyselyPostings implements PostingRepository {
  constructor(private readonly db: Database) {}

  async openOnBoard(boardId: string): Promise<StoredPosting[]> {
    const rows = await this.db
      .selectFrom('postings')
      .select(['id', 'external_id', 'content_hash', 'job_id', 'first_seen'])
      .where('board_id', '=', boardId)
      .where('closed_at', 'is', null)
      .execute();
    return rows.map((r) => ({
      id: r.id,
      externalId: r.external_id,
      contentHash: r.content_hash,
      jobId: r.job_id,
      firstSeen: r.first_seen,
    }));
  }

  async save(boardId: string, postings: PostingToSave[], at: Date): Promise<Map<string, string>> {
    const ids = new Map<string, string>();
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
            // The job stays only on a posting that was open and is still a developer posting.
            // In ON CONFLICT, "postings" is the stored row, before this update.
            job_id: sql<string | null>`case
              when excluded.verdict = 'developer' and postings.closed_at is null
              then postings.job_id end`,
            closed_at: null,
            // first_seen is not touched: it is when the posting was first seen, not this fetch.
          })),
        )
        .returning(['id', 'external_id'])
        .execute();
      for (const row of rows) ids.set(row.external_id, row.id);
    }
    return ids;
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
}
