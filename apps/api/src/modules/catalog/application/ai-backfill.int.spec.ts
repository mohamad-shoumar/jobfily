import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Clock } from '../../../shared/clock.js';
import { boardFixture, RecordedBoards } from '../../../testing/recorded-boards.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { boardSources } from '../infrastructure/board-sources.js';
import { HttpStatusError } from '../infrastructure/http/fetch-http-client.js';
import { KyselyCatalogStore } from '../infrastructure/kysely-catalog-store.js';
import { KyselySpendLedger } from '../infrastructure/kysely-spend-ledger.js';
import { AiBackfill, HeldAiTagJobs } from './ai-backfill.js';
import { AiTagPosting } from './ai-tag-posting.js';
import { AiTagger } from './ai-tagger/ai-tagger.js';
import { FetchBoard } from './fetch-board.js';
import {
  type ModelPrompt,
  type ModelReply,
  ModelUnavailableError,
  type TagModel,
} from './ports/tag-model.js';

// Recorded real replies: Lever metabase (2 developer postings) and Greenhouse GitLab (an AI Engineer
// and a non-developer posting), 2026-09. Postgres and the use cases are real. The model is the other
// outside service: it is stood in for by the hand-written replies below.
const METABASE_URL = 'https://api.lever.co/v0/postings/metabase?mode=json';
const GITLAB_URL = 'https://boards-api.greenhouse.io/v1/boards/gitlab/jobs?content=true';
const NOW = new Date('2026-12-03T09:00:00Z');
const COST = 0.001;

/** "no" to every title check, and a read that tags the role from the title; `before` runs first. */
class StandInModel implements TagModel {
  readonly name = 'claude-haiku-5-5';
  calls = 0;
  before: (call: number) => void = () => {};

  async complete(prompt: ModelPrompt): Promise<ModelReply> {
    this.before(++this.calls);
    const usage = { inputTokens: 1000, cachedInputTokens: 0, outputTokens: 50, costUsd: COST };
    const title = /^Title: (.*)$/m.exec(prompt.user)?.[1];
    if (title === undefined) return { content: '{"developer":"no"}', usage };
    const none = { value: 'not_stated', quote: null };
    return {
      content: JSON.stringify({
        role: { value: 'data', quote: title },
        level: none,
        yearsMin: none,
        arrangement: none,
        countries: none,
        skills: [],
      }),
      usage,
    };
  }
}

describe('AiBackfill: recent postings the model has not read', { timeout: 60_000 }, () => {
  let t: TestDatabase;
  let metabase: string;
  let gitlab: string;
  let boards: RecordedBoards;
  let model: StandInModel;
  const clock: Clock = { now: () => new Date(NOW) };

  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => t?.destroy());

  beforeEach(async () => {
    await sql`truncate companies, boards, postings, jobs, catalog_ai_spend
      restart identity cascade`.execute(t.db);
    model = new StandInModel();
    const { id: companyId } = await t.db
      .insertInto('companies')
      .values({ name: 'Metabase' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const insert = async (ats: 'lever' | 'greenhouse', slug: string) =>
      (
        await t.db
          .insertInto('boards')
          .values({ company_id: companyId, ats, slug, state: 'active' })
          .returning('id')
          .executeTakeFirstOrThrow()
      ).id;
    metabase = await insert('lever', 'metabase');
    gitlab = await insert('greenhouse', 'gitlab');
    boards = new RecordedBoards()
      .answer(METABASE_URL, boardFixture('lever-metabase-2026-09.json'))
      .answer(GITLAB_URL, boardFixture('greenhouse-gitlab-2026-09.json'));
    // The daily fetch on a server with the AI tagger off: code tags, and nothing queued.
    const daily = new FetchBoard({
      store: new KyselyCatalogStore(t.db),
      sources: boardSources,
      http: boards,
      clock,
      aiTaggerVersion: null,
    });
    await daily.execute(metabase);
    await daily.execute(gitlab);
    // Metabase's postings were first seen 40 days ago; GitLab's 2 and 5 days ago.
    await t.db
      .updateTable('postings')
      .set({ first_seen: new Date('2026-10-24T02:00:00Z') })
      .where('board_id', '=', metabase)
      .execute();
    await sql`update postings set first_seen = ${new Date('2026-12-01T02:00:00Z')}
      where board_id = ${gitlab} and id = (select min(id) from postings where board_id = ${gitlab})`.execute(
      t.db,
    );
    await sql`update postings set first_seen = ${new Date('2026-11-28T02:00:00Z')}
      where board_id = ${gitlab} and id = (select max(id) from postings where board_id = ${gitlab})`.execute(
      t.db,
    );
    boards.requests.length = 0;
  });

  const aiVersion = () => new AiTagger(model).version;

  function backfill(capUsd = 1) {
    const held = new HeldAiTagJobs();
    const store = new KyselyCatalogStore(t.db, () => held);
    const tagger = new AiTagger(model);
    const ledger = new KyselySpendLedger(t.db);
    return new AiBackfill({
      postings: store.postings,
      fetchBoard: new FetchBoard({
        store,
        sources: boardSources,
        http: boards,
        clock,
        aiTaggerVersion: tagger.version,
      }),
      held,
      tagPosting: new AiTagPosting({ store, tagger, ledger, clock, capUsd }),
      clock,
      aiVersion: tagger.version,
      log: () => {},
    });
  }

  const run = async (
    options: { limit?: number; signal?: AbortSignal; capUsd?: number; days?: number } = {},
  ) => {
    const b = backfill(options.capUsd);
    return b.run(await b.plan(options.days ?? 60), {
      limit: options.limit ?? null,
      concurrency: 1,
      signal: options.signal ?? new AbortController().signal,
    });
  };

  /** Postings the model has read, oldest id first. */
  const readByModel = async () =>
    (
      await t.db
        .selectFrom('posting_tags')
        .select('posting_id')
        .where('tagger_version', '=', aiVersion())
        .where('ai_fallback', 'is', null)
        .execute()
    ).map((r) => r.posting_id);
  const spend = () => new KyselySpendLedger(t.db).total('2026-12-03');

  describe('the plan', () => {
    it('counts the open postings first seen in the last N days, by verdict, with a cost estimate', async () => {
      const plan = await backfill().plan(30);
      expect(plan.since).toEqual(new Date('2026-11-03T09:00:00Z'));
      expect(plan.boardIds).toEqual([gitlab]);
      expect(plan.developer + plan.notDeveloper).toBe(2);
      // $0.95 per 1,000 full reads, $0.16 per 1,000 title checks (evals/tagger/README.md).
      expect(plan.estimateUsd).toBeCloseTo(
        (plan.developer * 0.95 + plan.notDeveloper * 0.16) / 1000,
        9,
      );
    });

    it('lists the board with the newest posting first', async () => {
      expect((await backfill().plan(60)).boardIds).toEqual([gitlab, metabase]);
    });

    it('postings the model already read at their current content, and closed ones, are not counted', async () => {
      const ids = (
        await t.db.selectFrom('postings').select('id').where('board_id', '=', gitlab).execute()
      ).map((r) => r.id);
      await t.db
        .updateTable('posting_tags')
        .set({ tagger_version: aiVersion(), ai_path: 'full_read' })
        .where('posting_id', '=', ids[0]!)
        .execute();
      await t.db
        .updateTable('postings')
        .set({ closed_at: new Date('2026-12-02T02:00:00Z') })
        .where('id', '=', ids[1]!)
        .execute();
      expect(await backfill().plan(30)).toMatchObject({
        boardIds: [],
        developer: 0,
        notDeveloper: 0,
      });
    });

    it('a posting whose model call failed, or that waited on the cap, is counted again', async () => {
      const ids = (
        await t.db.selectFrom('postings').select('id').where('board_id', '=', gitlab).execute()
      ).map((r) => r.id);
      await t.db
        .updateTable('posting_tags')
        .set({
          tagger_version: aiVersion(),
          ai_path: 'full_read',
          ai_fallback: 'model_error',
          ai_fallback_detail: 'TagModelError: claude timed out after 120000 ms',
        })
        .where('posting_id', '=', ids[0]!)
        .execute();
      await t.db
        .updateTable('posting_tags')
        .set({ ai_fallback: 'over_cap', ai_fallback_detail: 'the daily spend cap was reached' })
        .where('posting_id', '=', ids[1]!)
        .execute();
      const plan = await backfill().plan(30);
      expect(plan.developer + plan.notDeveloper).toBe(2);
    });
  });

  describe('the run', () => {
    it('reads every planned posting in this process and stores its tags and cost; no queue is touched, so no other worker can take the work', async () => {
      const report = await run();
      expect(report).toMatchObject({ stop: 'done', read: 4, failed: 0, boardsFailed: 0 });
      expect(await readByModel()).toHaveLength(4);
      expect(await spend()).toMatchObject({ postings: 4, calls: model.calls });
      expect(report.spentUsd).toBeCloseTo((await spend()).spentUsd, 9);
      const { rows } = await sql`select 1 from pg_namespace where nspname = 'pgboss'`.execute(t.db);
      expect(rows).toEqual([]);
    });

    it('stops at the limit, newest postings first, and the next run goes on from there', async () => {
      expect(await run({ limit: 1 })).toMatchObject({ stop: 'limit', read: 1 });
      const [first] = await readByModel();
      const newest = await t.db
        .selectFrom('postings')
        .select('id')
        .orderBy('first_seen', 'desc')
        .limit(1)
        .executeTakeFirstOrThrow();
      expect(first).toBe(newest.id);
      // Metabase's board comes later: it was not even fetched.
      expect(boards.requests).toEqual([GITLAB_URL]);

      expect(await run()).toMatchObject({ stop: 'done', read: 3 });
      expect(await readByModel()).toHaveLength(4);
      expect(await run()).toMatchObject({ stop: 'done', read: 0 });
    });

    it('asked to stop, it finishes the posting being read, stores it, and reads no more', async () => {
      const controller = new AbortController();
      model.before = () => controller.abort();
      expect(await run({ signal: controller.signal })).toMatchObject({ stop: 'stopped', read: 1 });
      expect(await readByModel()).toHaveLength(1);
      expect((await spend()).postings).toBe(1);
    });

    it('stops at the daily cap, before the call that would pass it', async () => {
      // $0.007 holds one reservation of $0.005 after two $0.001 reads, not after three.
      const report = await run({ capUsd: 0.007 });
      expect(report).toMatchObject({ stop: 'cap', read: 3 });
      expect((await spend()).spentUsd).toBeLessThanOrEqual(0.007);
      expect(await readByModel()).toHaveLength(3);
    });

    it('a model no call can reach stops the run with its message; nothing is written or charged', async () => {
      model.before = () => {
        throw new ModelUnavailableError('claude is not signed in');
      };
      expect(await run()).toMatchObject({
        stop: 'unavailable',
        reason: 'claude is not signed in',
        read: 0,
      });
      expect(model.calls).toBe(1);
      expect(await readByModel()).toEqual([]);
      expect(await spend()).toMatchObject({ spentUsd: 0, postings: 0 });
      expect((await backfill().plan(60)).boardIds).toHaveLength(2);
    });

    it('a board that cannot be fetched is counted and the others are read', async () => {
      boards.fail(GITLAB_URL, new HttpStatusError(503, GITLAB_URL));
      expect(await run()).toMatchObject({ stop: 'done', read: 2, boardsFailed: 1 });
    });
  });
});
