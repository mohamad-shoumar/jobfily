import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from '../../../database/database.js';
import type { Clock } from '../../../shared/clock.js';
import { boardFixture, RecordedBoards } from '../../../testing/recorded-boards.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { PgBossJobQueue } from '../../platform/infrastructure/pg-boss-job-queue.js';
import { contentHash } from '../domain/content-hash.js';
import { CODE_TAGGER_VERSION, codeTags } from '../domain/tagger/stored-tags.js';
import { boardSources } from '../infrastructure/board-sources.js';
import { leverSource } from '../infrastructure/boards/lever.js';
import { JobQueueAiTagQueue } from '../infrastructure/job-queue-ai-tag-queue.js';
import { KyselyCatalogStore } from '../infrastructure/kysely-catalog-store.js';
import { FetchBoard } from './fetch-board.js';
import { AI_TAG_QUEUE, type AiTagJob } from './ports/ai-tag-queue.js';

// Recorded real reply: Lever metabase (2 developer postings, 2026-09). The board is played back by
// RecordedBoards; Postgres, pg-boss, the repositories and the use case are real.

const METABASE_URL = 'https://api.lever.co/v0/postings/metabase?mode=json';
const ANALYTICS = '5eca795c-48dd-496a-be23-2181068a5450';
const CI = 'ee8203b5-2cf7-4eae-afd6-3f9724761ad9';
const AI_VERSION = 'code-v2+claude-haiku-5-5/prompt-v4';

type Raw = Record<string, unknown>;
const metabase = () => boardFixture('lever-metabase-2026-09.json') as Raw[];

const T1 = new Date('2026-12-01T02:00:00.000Z');
const T2 = new Date('2026-12-02T02:00:00.000Z');

interface QueuedRow {
  singleton_key: string;
  data: AiTagJob;
  state: string;
}

describe(
  'FetchBoard tags with code rules inline and queues the AI tagger',
  { timeout: 60_000 },
  () => {
    let t: TestDatabase;
    let queue: PgBossJobQueue;
    let boards: RecordedBoards;
    let now: Date;
    const clock: Clock = { now: () => new Date(now) };
    let board: string;

    beforeAll(async () => {
      t = await createTestDatabase();
      queue = new PgBossJobQueue({
        databaseUrl: t.url,
        role: 'api',
        poolSize: 2,
        queue: { pollingSeconds: 1, superviseSeconds: 60 },
        onError: () => {},
      });
      // Starts pg-boss, so its tables exist before the first test asks them for queued jobs.
      await queue.sendKeyed('test.start', {}, { key: 'start' });
    });
    afterAll(async () => {
      await queue?.stop();
      await t?.destroy();
    });

    beforeEach(async () => {
      await sql`truncate companies, boards, postings, jobs restart identity cascade`.execute(t.db);
      await sql`delete from pgboss.job where name = ${AI_TAG_QUEUE}`.execute(t.db);
      const { id: companyId } = await t.db
        .insertInto('companies')
        .values({ name: 'Metabase' })
        .returning('id')
        .executeTakeFirstOrThrow();
      ({ id: board } = await t.db
        .insertInto('boards')
        .values({ company_id: companyId, ats: 'lever', slug: 'metabase', state: 'active' })
        .returning('id')
        .executeTakeFirstOrThrow());
      boards = new RecordedBoards().answer(METABASE_URL, metabase());
      now = T1;
    });

    const withAi = (db: Database) => new JobQueueAiTagQueue(queue, db);
    const fetchBoard = (options: { ai: boolean; backfillSince?: Date }) =>
      new FetchBoard({
        store: options.ai ? new KyselyCatalogStore(t.db, withAi) : new KyselyCatalogStore(t.db),
        sources: boardSources,
        http: boards,
        clock,
        aiTaggerVersion: options.ai ? AI_VERSION : null,
      }).execute(board, options.backfillSince ? { aiBackfillSince: options.backfillSince } : {});

    const queued = async (): Promise<QueuedRow[]> =>
      (
        await sql<QueuedRow>`
        select singleton_key, data, state from pgboss.job
        where name = ${AI_TAG_QUEUE} order by created_on, singleton_key`.execute(t.db)
      ).rows;

    const postingIds = async (): Promise<Map<string, string>> =>
      new Map(
        (await t.db.selectFrom('postings').select(['id', 'external_id']).execute()).map((r) => [
          r.external_id,
          r.id,
        ]),
      );

    const tagRows = () =>
      t.db
        .selectFrom('posting_tags')
        .innerJoin('postings', 'postings.id', 'posting_tags.posting_id')
        .select([
          'postings.external_id',
          'posting_tags.content_hash',
          'posting_tags.tagger_version',
          'posting_tags.role',
          'posting_tags.ai_path',
          'posting_tags.ai_fallback',
        ])
        .orderBy('postings.external_id')
        .execute();

    it('each new posting gets its code tags in the same fetch, with the code tagger version, even with the AI tagger off', async () => {
      const result = await fetchBoard({ ai: false });
      expect(result).toMatchObject({ outcome: 'fetched', added: 2, aiQueued: 0 });
      const rows = await tagRows();
      expect(rows.map((r) => r.external_id)).toEqual([ANALYTICS, CI]);
      for (const raw of metabase()) {
        const parsed = leverSource.parse(raw, 'metabase');
        const row = rows.find((r) => r.external_id === parsed.externalId)!;
        const expected = codeTags(contentHash(parsed), parsed);
        expect(row.content_hash).toBe(contentHash(parsed));
        expect(row.tagger_version).toBe(CODE_TAGGER_VERSION);
        expect(row.role).toBe(expected.tags.role.value);
        expect(row.ai_path).toBeNull();
      }
    });

    it('with the AI tagger off nothing is queued', async () => {
      expect(await fetchBoard({ ai: false })).toMatchObject({ added: 2, aiQueued: 0 });
      expect(await queued()).toEqual([]);
    });

    it('with it on, each new posting is queued once, keyed by posting and content hash, with the text the tagger reads', async () => {
      const result = await fetchBoard({ ai: true });
      expect(result).toMatchObject({ outcome: 'fetched', added: 2, aiQueued: 2 });
      const ids = await postingIds();
      const jobs = await queued();
      expect(jobs).toHaveLength(2);
      for (const raw of metabase()) {
        const parsed = leverSource.parse(raw, 'metabase');
        const id = ids.get(parsed.externalId)!;
        const hash = contentHash(parsed);
        const job = jobs.find((j) => j.data.postingId === id)!;
        expect(job.singleton_key).toBe(`${id}:${hash}`);
        expect(job.data).toEqual({
          postingId: id,
          contentHash: hash,
          input: {
            title: parsed.title,
            locationText: parsed.locationText,
            descriptionText: parsed.descriptionText,
          },
          // The posting's date travels too, for a job the worker attaches the posting to.
          postedAt: parsed.postedAt?.toISOString() ?? null,
        });
      }
    });

    it('an unchanged board queues nothing; a changed posting is queued again under its new hash', async () => {
      await fetchBoard({ ai: true });
      now = T2;
      expect(await fetchBoard({ ai: true })).toMatchObject({ unchanged: 2, aiQueued: 0 });
      expect(await queued()).toHaveLength(2);

      const changed = metabase();
      changed[0]!.descriptionPlain = `${String(changed[0]!.descriptionPlain)} We also use dbt.`;
      boards.answer(METABASE_URL, changed);
      expect(await fetchBoard({ ai: true })).toMatchObject({ changed: 1, aiQueued: 1 });
      const jobs = await queued();
      expect(jobs).toHaveLength(3);
      const ids = await postingIds();
      const newest = jobs.filter((j) => j.data.postingId === ids.get(ANALYTICS));
      expect(newest.map((j) => j.data.contentHash)).toHaveLength(2);
      expect(new Set(newest.map((j) => j.singleton_key)).size).toBe(2);
      // The stored code tags follow the new content right away.
      const row = (await tagRows()).find((r) => r.external_id === ANALYTICS)!;
      expect(row.content_hash).toBe(newest[1]!.data.contentHash);
    });

    describe('a backfill fetch also queues unchanged postings the model has not read', () => {
      beforeEach(async () => {
        // First seen with the AI tagger off: code tags only, nothing queued.
        await fetchBoard({ ai: false });
        now = T2;
      });

      it('postings first seen since the given day are queued, newest first; an ordinary fetch queues none', async () => {
        expect(await fetchBoard({ ai: true })).toMatchObject({ unchanged: 2, aiQueued: 0 });
        const ids = await postingIds();
        await t.db
          .updateTable('postings')
          .set({ first_seen: new Date('2026-11-30T02:00:00Z') })
          .where('external_id', '=', CI)
          .execute();

        const result = await fetchBoard({
          ai: true,
          backfillSince: new Date('2026-11-29T00:00:00Z'),
        });
        expect(result).toMatchObject({ unchanged: 2, aiQueued: 2 });
        // Newest first: Analytics (first seen 2026-12-01) before CI (2026-11-30).
        expect((await queued()).map((j) => j.data.postingId)).toEqual([
          ids.get(ANALYTICS),
          ids.get(CI),
        ]);
      });

      it('a posting first seen before that day is not queued', async () => {
        const result = await fetchBoard({
          ai: true,
          backfillSince: new Date('2026-12-01T12:00:00Z'),
        });
        expect(result).toMatchObject({ aiQueued: 0 });
      });

      it('a posting the model already read at its current hash is not queued; one whose call failed is', async () => {
        const ids = await postingIds();
        await t.db
          .updateTable('posting_tags')
          .set({ tagger_version: AI_VERSION, ai_path: 'full_read' })
          .where('posting_id', '=', ids.get(ANALYTICS)!)
          .execute();
        await t.db
          .updateTable('posting_tags')
          .set({
            tagger_version: AI_VERSION,
            ai_path: 'full_read',
            ai_fallback: 'model_error',
            ai_fallback_detail: 'TagModelError: claude timed out after 120000 ms',
          })
          .where('posting_id', '=', ids.get(CI)!)
          .execute();
        const result = await fetchBoard({
          ai: true,
          backfillSince: new Date('2026-11-29T00:00:00Z'),
        });
        expect(result).toMatchObject({ aiQueued: 1 });
        expect((await queued()).map((j) => j.data.postingId)).toEqual([ids.get(CI)]);
      });
    });
  },
);
