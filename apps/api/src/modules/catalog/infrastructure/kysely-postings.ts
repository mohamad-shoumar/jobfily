import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type { PostingVerdict } from '../domain/verdict.js';
import type { OpeningPrint } from '../domain/dedup/same-opening.js';
import type {
  BoardAwaitingAiRead,
  BoardAwaitingAttach,
  LockedPosting,
  NearPosting,
  PostingRepository,
  PostingToSave,
  SavedPosting,
  StoredPosting,
} from '../application/ports/catalog-store.js';

/** Rows per insert: 8 values each keeps one statement far under Postgres's 65,535 parameters. */
const BATCH = 1000;

export class KyselyPostings implements PostingRepository {
  constructor(private readonly db: Database) {}

  async openOnBoard(boardId: string): Promise<StoredPosting[]> {
    const rows = await this.db
      .selectFrom('postings')
      .leftJoin('posting_tags', 'posting_tags.posting_id', 'postings.id')
      .select([
        'postings.id',
        'external_id',
        'postings.content_hash',
        'verdict',
        'job_id',
        'first_seen',
        'dedup_key',
        'tagger_version',
      ])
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
      printed: r.dedup_key !== null,
      taggerVersion: r.tagger_version,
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
        posted_at: p.postedAt,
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
            posted_at: eb.ref('excluded.posted_at'),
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

  async lockForAttach(postingIds: string[]): Promise<Map<string, LockedPosting>> {
    if (postingIds.length === 0) return new Map();
    const rows = await this.db
      .selectFrom('postings')
      .select(['id', 'job_id', 'dedup_key'])
      .where(sql<boolean>`id = any(${postingIds}::bigint[])`)
      .orderBy('id')
      .forUpdate()
      .execute();
    return new Map(rows.map((r) => [r.id, { jobId: r.job_id, key: r.dedup_key }]));
  }

  async savePrints(rows: { postingId: string; print: OpeningPrint }[]): Promise<void> {
    if (rows.length === 0) return;
    // One row per posting: its arrays travel as JSON, since Postgres has no array of arrays of
    // uneven length.
    const prints = JSON.stringify(
      rows.map((r) => ({
        id: r.postingId,
        key: r.print.key,
        sketch: r.print.sketch,
        requisitions: r.print.requisitions,
        places: r.print.places,
        named: r.print.namedPlaces,
      })),
    );
    await sql`
      update postings p set dedup_key = n.key, text_sketch = n.sketch, requisitions = n.requisitions,
                            places = n.places, named_places = n.named
      from (
        select (e->>'id')::bigint as id, e->>'key' as key,
               array(select v::integer from jsonb_array_elements_text(e->'sketch')
                     with ordinality as s(v, i) order by i) as sketch,
               array(select v from jsonb_array_elements_text(e->'requisitions')
                     with ordinality as r(v, i) order by i) as requisitions,
               array(select v from jsonb_array_elements_text(e->'places')
                     with ordinality as l(v, i) order by i) as places,
               array(select v from jsonb_array_elements_text(e->'named')
                     with ordinality as m(v, i) order by i) as named
        from jsonb_array_elements(${prints}::jsonb) as e) as n
      where p.id = n.id
        and (p.dedup_key, p.text_sketch, p.requisitions, p.places, p.named_places)
          is distinct from (n.key, n.sketch, n.requisitions, n.places, n.named)`.execute(this.db);
  }

  async openingsNear(near: {
    jobIds: string[];
    titles: string[];
    requisitions: string[];
  }): Promise<NearPosting[]> {
    const { jobIds, titles, requisitions } = near;
    if (jobIds.length === 0 && titles.length === 0 && requisitions.length === 0) return [];
    // The three lookups each match one index (postings_job_id_idx, postings_opening_title_open_idx,
    // postings_requisitions_open_idx); "job_id is not null" lets the partial ones be used. A title
    // is the dedup key without its place, written as the index is (migration 0011).
    const { rows } = await sql<{
      id: string;
      job_id: string;
      job_key: string;
      board_id: string;
      dedup_key: string | null;
      text_sketch: number[] | null;
      requisitions: string[] | null;
      places: string[] | null;
      named_places: string[] | null;
    }>`
      select p.id::text, p.job_id::text, j.dedup_key as job_key, p.board_id::text, p.dedup_key,
             p.text_sketch, p.requisitions, p.places, p.named_places
      from postings p
      join jobs j on j.id = p.job_id and j.status = 'open'
      where p.closed_at is null and p.job_id is not null and p.verdict = 'developer'
        and (p.job_id = any(${jobIds}::bigint[])
             or split_part(p.dedup_key, '|', 1) || '|' || split_part(p.dedup_key, '|', 2)
               = any(${titles}::text[])
             or p.requisitions && ${requisitions}::text[])
      order by p.id`.execute(this.db);
    return rows.map((r) => ({
      postingId: r.id,
      jobId: r.job_id,
      jobKey: r.job_key,
      print:
        r.dedup_key === null
          ? null
          : {
              key: r.dedup_key,
              board: r.board_id,
              sketch: r.text_sketch!,
              requisitions: r.requisitions!,
              places: r.places!,
              namedPlaces: r.named_places!,
            },
    }));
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
    const { rows } = await sql<{ board_id: string; postings: string; unjudged: string }>`
      select p.board_id::text as board_id,
             count(*) filter (where p.job_id is null) as postings,
             count(*) filter (where p.job_id is not null) as unjudged
      from postings p
      join boards b on b.id = p.board_id
      left join posting_tags t on t.posting_id = p.id
      where p.closed_at is null
        and p.verdict = 'developer'
        -- No job, or a job given by the rule before the pair rule (no print).
        and (p.job_id is null or p.dedup_key is null)
        and b.state <> 'dead'
        -- A stored role of null or not_developer can never give a job; no tags yet is tagged by the fetch.
        and (t.posting_id is null or t.content_hash <> p.content_hash
             or (t.role is not null and t.role <> 'not_developer'))
      group by p.board_id
      order by count(*) desc, p.board_id`.execute(this.db);
    return rows.map((r) => ({
      boardId: r.board_id,
      postings: Number(r.postings),
      unjudged: Number(r.unjudged),
    }));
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
