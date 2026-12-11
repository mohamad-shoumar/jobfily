import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Clock } from '../../../shared/clock.js';
import { boardFixture, RecordedBoards } from '../../../testing/recorded-boards.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { contentHash } from '../domain/content-hash.js';
import { tagPosting } from '../domain/tagger/tag-posting.js';
import { verdictFor } from '../domain/verdict.js';
import { boardSources } from '../infrastructure/board-sources.js';
import { greenhouseSource } from '../infrastructure/boards/greenhouse.js';
import { leverSource } from '../infrastructure/boards/lever.js';
import { HttpStatusError } from '../infrastructure/http/fetch-http-client.js';
import { KyselyCatalogStore } from '../infrastructure/kysely-catalog-store.js';
import { FetchBoard, type FetchBoardResult } from './fetch-board.js';

// Recorded real replies (boards/__fixtures__): Lever metabase (2 developer postings, 2026-09),
// Greenhouse GitLab (2 postings, 2026-09) and the live Lever EU peppy board (2026-12-01). A second
// Lever board of the same company serves the metabase reply too, as one company on two boards.
// The boards are played back by RecordedBoards; Postgres, the repositories and the use case are real.

const METABASE_URL = 'https://api.lever.co/v0/postings/metabase?mode=json';
const METABASE_TWO_URL = 'https://api.lever.co/v0/postings/metabase-two?mode=json';
const GITLAB_URL = 'https://boards-api.greenhouse.io/v1/boards/gitlab/jobs?content=true';
const PEPPY_EU_URL = 'https://api.eu.lever.co/v0/postings/peppy?mode=json';

const ANALYTICS = '5eca795c-48dd-496a-be23-2181068a5450'; // Analytics Engineer
const CI = 'ee8203b5-2cf7-4eae-afd6-3f9724761ad9'; // CI Engineer
const AI_ENGINEER = '8556658002';

type Raw = Record<string, unknown>;
const metabase = () => boardFixture('lever-metabase-2026-09.json') as Raw[];
const gitlab = () => boardFixture('greenhouse-gitlab-2026-09.json') as { jobs: Raw[] };

const T1 = new Date('2026-12-01T02:00:00.000Z');
const T2 = new Date('2026-12-02T02:00:00.000Z');

interface PostingRow {
  external_id: string;
  xmin: string;
  content_hash: string;
  verdict: string;
  verdict_reason: string;
  job_id: string | null;
  first_seen: Date;
  closed_at: Date | null;
}

describe('FetchBoard on real Postgres: writes only what changed (data rule 3)', () => {
  let t: TestDatabase;
  let boards: RecordedBoards;
  let now: Date;
  const clock: Clock = { now: () => new Date(now) };
  let companyId: string;
  let metabaseBoard: string;
  let metabaseTwoBoard: string;
  let gitlabBoard: string;

  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => t?.destroy());

  beforeEach(async () => {
    await sql`truncate companies, boards, postings, jobs restart identity cascade`.execute(t.db);
    companyId = (
      await t.db
        .insertInto('companies')
        .values({ name: 'Metabase' })
        .returning('id')
        .executeTakeFirstOrThrow()
    ).id;
    const board = async (ats: 'lever' | 'greenhouse', slug: string, region?: 'eu') =>
      (
        await t.db
          .insertInto('boards')
          .values({ company_id: companyId, ats, slug, state: 'active', region })
          .returning('id')
          .executeTakeFirstOrThrow()
      ).id;
    metabaseBoard = await board('lever', 'metabase');
    metabaseTwoBoard = await board('lever', 'metabase-two');
    gitlabBoard = await board('greenhouse', 'gitlab');
    boards = new RecordedBoards()
      .answer(METABASE_URL, metabase())
      .answer(METABASE_TWO_URL, metabase())
      .answer(GITLAB_URL, gitlab());
    now = T1;
  });

  const fetchBoard = (boardId: string): Promise<FetchBoardResult> =>
    new FetchBoard({
      store: new KyselyCatalogStore(t.db),
      sources: boardSources,
      http: boards,
      clock,
      aiTaggerVersion: null,
    }).execute(boardId);

  const rows = async (boardId: string): Promise<Map<string, PostingRow>> => {
    const { rows } = await sql<PostingRow>`
      select external_id, xmin::text as xmin, content_hash, verdict, verdict_reason, job_id::text,
             first_seen, closed_at
      from postings where board_id = ${boardId}`.execute(t.db);
    return new Map(rows.map((r) => [r.external_id, r]));
  };

  const lastFetchedAt = async (boardId: string): Promise<Date | null> =>
    (
      await t.db
        .selectFrom('boards')
        .select('last_fetched_at')
        .where('id', '=', boardId)
        .executeTakeFirstOrThrow()
    ).last_fetched_at;

  /** The job the attach step gave one posting of a board. */
  const jobOf = async (boardId: string, externalId: string): Promise<string> =>
    (
      await t.db
        .selectFrom('postings')
        .select('job_id')
        .where('board_id', '=', boardId)
        .where('external_id', '=', externalId)
        .executeTakeFirstOrThrow()
    ).job_id!;

  /** The description the attach step copies from a metabase posting. */
  const metabaseText = (externalId: string): string =>
    leverSource.parse(
      metabase().find((p) => p.id === externalId)!,
      'metabase',
    ).descriptionText;

  const job = (id: string) =>
    t.db
      .selectFrom('jobs')
      .select(['status', 'title', 'company_id', 'description', 'excerpt'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow();

  /** Marks every stored posting as judged by an older tagger, so a rewrite is visible. */
  const markStale = () =>
    t.db.updateTable('postings').set({ verdict_reason: 'judged by an older tagger' }).execute();

  it("a board's first fetch stores each posting with its hash and the tagger's verdict, and gives a developer posting a job", async () => {
    const result = await fetchBoard(metabaseBoard);

    expect(result).toMatchObject({ outcome: 'fetched', added: 2, changed: 0, unchanged: 0 });
    const stored = await rows(metabaseBoard);
    expect([...stored.keys()].sort()).toEqual([ANALYTICS, CI]);
    for (const raw of metabase()) {
      const parsed = leverSource.parse(raw, 'metabase');
      const expected = verdictFor(tagPosting(parsed).role);
      const row = stored.get(parsed.externalId)!;
      expect(row.content_hash).toBe(contentHash(parsed));
      expect(row.verdict).toBe(expected.verdict);
      expect(row.verdict_reason).toBe(expected.reason);
      expect(row.job_id === null).toBe(expected.verdict !== 'developer');
      expect(row.first_seen).toEqual(T1);
      expect(row.closed_at).toBeNull();
    }
    expect(await lastFetchedAt(metabaseBoard)).toEqual(T1);
  });

  it("each posting keeps the date its board gives (the shortlist's listing date), and a re-dated posting the new one", async () => {
    await fetchBoard(gitlabBoard);
    const postedAt = async (externalId: string) =>
      (
        await t.db
          .selectFrom('postings')
          .select('posted_at')
          .where('board_id', '=', gitlabBoard)
          .where('external_id', '=', externalId)
          .executeTakeFirstOrThrow()
      ).posted_at;
    for (const raw of gitlab().jobs) {
      const parsed = greenhouseSource.parse(raw, 'gitlab');
      expect(parsed.postedAt, parsed.title).not.toBeNull();
      expect(await postedAt(parsed.externalId)).toEqual(parsed.postedAt);
    }

    const reply = gitlab();
    const reposted = reply.jobs.find((j) => String(j.id) === AI_ENGINEER)!;
    reposted.first_published = '2026-11-30T09:00:00-05:00';
    boards.answer(GITLAB_URL, reply);
    now = T2;
    await fetchBoard(gitlabBoard);
    expect(await postedAt(AI_ENGINEER)).toEqual(new Date('2026-11-30T14:00:00Z'));
  });

  it("an unchanged posting's row is not rewritten: same xmin, no daily last_seen", async () => {
    await fetchBoard(metabaseBoard);
    await markStale();
    const before = await rows(metabaseBoard);

    now = T2;
    const result = await fetchBoard(metabaseBoard);

    expect(result).toMatchObject({ outcome: 'fetched', added: 0, changed: 0, unchanged: 2 });
    const after = await rows(metabaseBoard);
    for (const id of [ANALYTICS, CI]) {
      expect(after.get(id)!.xmin, `${id} was rewritten`).toBe(before.get(id)!.xmin);
      expect(after.get(id)!.verdict_reason).toBe('judged by an older tagger');
    }
    // The fetch itself is recorded once, on the board.
    expect(await lastFetchedAt(metabaseBoard)).toEqual(T2);
  });

  it('an unchanged posting tagged by older code rules is tagged again, and its job follows; once', async () => {
    await fetchBoard(metabaseBoard);
    const jobId = await jobOf(metabaseBoard, ANALYTICS);
    const level = async () =>
      await t.db
        .selectFrom('jobs')
        .select(['level', 'tagger_version'])
        .where('id', '=', jobId!)
        .executeTakeFirstOrThrow();
    const right = await level();
    for (const table of ['posting_tags', 'jobs'] as const)
      await t.db.updateTable(table).set({ level: 'entry', tagger_version: 'code-v1' }).execute();

    now = T2;
    const result = await fetchBoard(metabaseBoard);
    expect(result).toMatchObject({ added: 0, changed: 0, unchanged: 2, aiQueued: 0 });
    expect(await level()).toEqual(right);

    const before = await rows(metabaseBoard);
    await fetchBoard(metabaseBoard);
    expect((await rows(metabaseBoard)).get(ANALYTICS)!.xmin).toBe(before.get(ANALYTICS)!.xmin);
  });

  it('a whitespace-only edit on the board is not a change', async () => {
    await fetchBoard(metabaseBoard);
    const before = await rows(metabaseBoard);
    const reply = metabase();
    reply[0]!.text = `  ${String(reply[0]!.text)}  `;
    boards.answer(METABASE_URL, reply);

    now = T2;
    await fetchBoard(metabaseBoard);

    const after = await rows(metabaseBoard);
    expect(after.get(ANALYTICS)!.xmin).toBe(before.get(ANALYTICS)!.xmin);
  });

  it('a changed posting is rewritten and tagged again; the unchanged one beside it is not', async () => {
    await fetchBoard(gitlabBoard);
    await markStale();
    const before = await rows(gitlabBoard);
    const reply = gitlab();
    const changed = reply.jobs.find((j) => String(j.id) === AI_ENGINEER)!;
    changed.title = 'Senior AI Engineer';
    boards.answer(GITLAB_URL, reply);

    now = T2;
    const result = await fetchBoard(gitlabBoard);

    expect(result).toMatchObject({ outcome: 'fetched', added: 0, changed: 1, unchanged: 1 });
    const after = await rows(gitlabBoard);
    const parsed = greenhouseSource.parse(changed, 'gitlab');
    const row = after.get(AI_ENGINEER)!;
    expect(row.xmin).not.toBe(before.get(AI_ENGINEER)!.xmin);
    expect(row.content_hash).toBe(contentHash(parsed));
    expect(row.content_hash).not.toBe(before.get(AI_ENGINEER)!.content_hash);
    expect(row.verdict_reason).toBe(verdictFor(tagPosting(parsed).role).reason);
    expect(row.first_seen).toEqual(T1);

    const other = [...after.keys()].find((id) => id !== AI_ENGINEER)!;
    expect(after.get(other)!.xmin).toBe(before.get(other)!.xmin);
    expect(after.get(other)!.verdict_reason).toBe('judged by an older tagger');
  });

  it('a posting missing from a successful fetch is closed, and its job loses description and excerpt', async () => {
    await fetchBoard(metabaseBoard);
    const analyticsJob = await jobOf(metabaseBoard, ANALYTICS);
    const ciJob = await jobOf(metabaseBoard, CI);
    boards.answer(
      METABASE_URL,
      metabase().filter((p) => p.id !== ANALYTICS),
    );

    now = T2;
    const result = await fetchBoard(metabaseBoard);

    expect(result).toMatchObject({ outcome: 'fetched', closed: 1, jobsClosed: 1, unchanged: 1 });
    const after = await rows(metabaseBoard);
    expect(after.get(ANALYTICS)!.closed_at).toEqual(T2);
    expect(after.get(CI)!.closed_at).toBeNull();
    // Retention rule: the closed job keeps company, title and dates, not the text.
    expect(await job(analyticsJob)).toEqual({
      status: 'closed',
      title: 'Analytics Engineer',
      company_id: companyId,
      description: null,
      excerpt: null,
    });
    expect(await job(ciJob)).toMatchObject({ status: 'open', description: metabaseText(CI) });
  });

  it('a job stays open while another board still lists one of its postings', async () => {
    await fetchBoard(metabaseBoard);
    await fetchBoard(metabaseTwoBoard);
    const shared = await jobOf(metabaseBoard, ANALYTICS);
    expect(await jobOf(metabaseTwoBoard, ANALYTICS)).toBe(shared);
    boards.answer(
      METABASE_URL,
      metabase().filter((p) => p.id !== ANALYTICS),
    );

    now = T2;
    const result = await fetchBoard(metabaseBoard);

    expect(result).toMatchObject({ outcome: 'fetched', closed: 1, jobsClosed: 0 });
    expect(await job(shared)).toMatchObject({
      status: 'open',
      description: metabaseText(ANALYTICS),
    });
  });

  describe('a failed fetch closes nothing and leaves last_fetched_at unchanged', () => {
    const failures: [string, () => void][] = [
      [
        'the board answers 503',
        () => boards.fail(METABASE_URL, new HttpStatusError(503, METABASE_URL)),
      ],
      [
        'the board is gone (404)',
        () => boards.fail(METABASE_URL, new HttpStatusError(404, METABASE_URL)),
      ],
      [
        'the request times out',
        () => boards.fail(METABASE_URL, new Error(`timed out after 30000 ms: ${METABASE_URL}`)),
      ],
      // A Greenhouse-shaped reply where Lever's array belongs: never read as an empty board.
      ['the reply is not a list of postings', () => boards.answer(METABASE_URL, gitlab())],
      [
        'the reply is an error object',
        () => boards.answer(METABASE_URL, { ok: false, error: 'Document not found' }),
      ],
    ];

    it.each(failures)('%s', async (_case, fail) => {
      await fetchBoard(metabaseBoard);
      const jobId = await jobOf(metabaseBoard, ANALYTICS);
      const jobBefore = await job(jobId);
      const before = await rows(metabaseBoard);
      fail();

      now = T2;
      const result = await fetchBoard(metabaseBoard);

      expect(result.outcome).toBe('failed');
      expect(result.outcome === 'failed' && result.reason).toBeTruthy();
      const after = await rows(metabaseBoard);
      for (const id of [ANALYTICS, CI]) {
        expect(after.get(id)!.closed_at).toBeNull();
        expect(after.get(id)!.xmin).toBe(before.get(id)!.xmin);
      }
      expect(await job(jobId)).toEqual(jobBefore);
      expect(jobBefore.status).toBe('open');
      expect(await lastFetchedAt(metabaseBoard)).toEqual(T1);
    });

    it('a board never fetched before keeps last_fetched_at null after a failure', async () => {
      boards.fail(METABASE_URL, new HttpStatusError(500, METABASE_URL));
      const result = await fetchBoard(metabaseBoard);
      expect(result.outcome).toBe('failed');
      expect(await lastFetchedAt(metabaseBoard)).toBeNull();
      expect((await rows(metabaseBoard)).size).toBe(0);
    });
  });

  it('a broken posting costs only itself: it is neither closed nor rewritten, and the others are written', async () => {
    await fetchBoard(metabaseBoard);
    const jobId = await jobOf(metabaseBoard, ANALYTICS);
    await markStale();
    const before = await rows(metabaseBoard);
    const reply = metabase();
    delete reply.find((p) => p.id === ANALYTICS)!.text; // Lever's title: parse refuses it
    const ci = reply.find((p) => p.id === CI)!;
    ci.descriptionPlain = `${String(ci.descriptionPlain)}\nThe role is fully remote.`;
    // A new posting with no id at all cannot be stored or matched; it is only reported.
    const noId = structuredClone(ci);
    delete noId.id;
    reply.push(noId);
    boards.answer(METABASE_URL, reply);

    now = T2;
    const result = await fetchBoard(metabaseBoard);

    expect(result).toMatchObject({ outcome: 'fetched', changed: 1, closed: 0, jobsClosed: 0 });
    expect(result.outcome === 'fetched' && result.unread).toHaveLength(2);
    const after = await rows(metabaseBoard);
    expect(after.size).toBe(2);
    expect(after.get(ANALYTICS)!.closed_at).toBeNull();
    expect(after.get(ANALYTICS)!.xmin).toBe(before.get(ANALYTICS)!.xmin);
    expect(after.get(CI)!.xmin).not.toBe(before.get(CI)!.xmin);
    expect(after.get(CI)!.verdict_reason).not.toBe('judged by an older tagger');
    expect(await job(jobId)).toMatchObject({ status: 'open' });
    expect(await lastFetchedAt(metabaseBoard)).toEqual(T2);
  });

  it('a closed posting listed again is open again, back on its own job, which opens again', async () => {
    await fetchBoard(metabaseBoard);
    const jobId = await jobOf(metabaseBoard, ANALYTICS);
    boards.answer(
      METABASE_URL,
      metabase().filter((p) => p.id !== ANALYTICS),
    );
    now = T2;
    await fetchBoard(metabaseBoard);
    expect(await job(jobId)).toMatchObject({ status: 'closed' });

    boards.answer(METABASE_URL, metabase());
    now = new Date('2026-12-03T02:00:00.000Z');
    const result = await fetchBoard(metabaseBoard);

    expect(result).toMatchObject({ outcome: 'fetched', added: 1, unchanged: 1 });
    const row = (await rows(metabaseBoard)).get(ANALYTICS)!;
    expect(row.closed_at).toBeNull();
    expect(row.job_id).toBe(jobId);
    expect(row.first_seen).toEqual(T1);
    expect(await job(jobId)).toMatchObject({
      status: 'open',
      description: metabaseText(ANALYTICS),
    });
  });

  it('a Lever board hosted in the EU is fetched from api.eu.lever.co', async () => {
    const eu = (
      await t.db
        .insertInto('boards')
        .values({
          company_id: companyId,
          ats: 'lever',
          slug: 'peppy',
          state: 'active',
          region: 'eu',
        })
        .returning('id')
        .executeTakeFirstOrThrow()
    ).id;
    boards.answer(PEPPY_EU_URL, boardFixture('lever-peppy-eu-live-2026-12-01.json'));

    const result = await fetchBoard(eu);

    expect(boards.requests).toEqual([PEPPY_EU_URL]);
    expect(result).toMatchObject({ outcome: 'fetched', added: 2 });
  });

  it('boards.region is global unless set, and refuses a region that is not in the list', async () => {
    const row = await t.db
      .selectFrom('boards')
      .select('region')
      .where('id', '=', metabaseBoard)
      .executeTakeFirstOrThrow();
    expect(row.region).toBe('global');
    const refused = await sql`update boards set region = 'us' where id = ${metabaseBoard}`
      .execute(t.db)
      .then(
        () => null,
        (e: { constraint?: string }) => e.constraint,
      );
    expect(refused).toBe('boards_region_check');
  });

  it('a board id that does not exist is reported, and nothing is fetched', async () => {
    const result = await fetchBoard('999999');
    expect(result.outcome).toBe('no_board');
    expect(boards.requests).toEqual([]);
  });
});
