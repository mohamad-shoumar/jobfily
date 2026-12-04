import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Clock } from '../../../shared/clock.js';
import { boardFixture, RecordedBoards } from '../../../testing/recorded-boards.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { contentHash } from '../domain/content-hash.js';
import { dedupKey } from '../domain/dedup/dedup-key.js';
import { jobTags } from '../domain/jobs/job-tags.js';
import { excerptOf } from '../domain/jobs/job-text.js';
import { codeTags } from '../domain/tagger/stored-tags.js';
import { verdictFor } from '../domain/verdict.js';
import { boardSources } from '../infrastructure/board-sources.js';
import { greenhouseSource } from '../infrastructure/boards/greenhouse.js';
import { leverSource } from '../infrastructure/boards/lever.js';
import { KyselyCatalogStore } from '../infrastructure/kysely-catalog-store.js';
import { FetchBoard, type FetchBoardResult } from './fetch-board.js';

// Recorded real replies (boards/__fixtures__): Lever metabase (Analytics Engineer, CI Engineer,
// 2026-09) and Greenhouse GitLab (AI Engineer and a non-developer posting, 2026-09). A company that
// lists its openings on two boards is the metabase reply served for a second Lever board of the
// same company. The boards are played back; Postgres, the repositories and the use case are real.

const METABASE_URL = 'https://api.lever.co/v0/postings/metabase?mode=json';
const METABASE_TWO_URL = 'https://api.lever.co/v0/postings/metabase-two?mode=json';
const GITLAB_URL = 'https://boards-api.greenhouse.io/v1/boards/gitlab/jobs?content=true';

const ANALYTICS = '5eca795c-48dd-496a-be23-2181068a5450'; // Analytics Engineer
const CI = 'ee8203b5-2cf7-4eae-afd6-3f9724761ad9'; // CI Engineer
const AI_ENGINEER = '8556658002';
const AI_OWNER = '8638232002'; // AI Transformation Owner, CRO: not a developer job

type Raw = Record<string, unknown>;
const metabase = () => boardFixture('lever-metabase-2026-09.json') as Raw[];
const gitlab = () => boardFixture('greenhouse-gitlab-2026-09.json') as { jobs: Raw[] };

const T1 = new Date('2026-12-01T02:00:00.000Z');
const T2 = new Date('2026-12-02T02:00:00.000Z');
const T3 = new Date('2026-12-03T02:00:00.000Z');

interface JobRow {
  id: string;
  xmin: string;
  company_id: string;
  title: string;
  role: string;
  level: string | null;
  years_min: number | null;
  arrangement: string | null;
  countries: string[];
  skills: string[];
  skill_bits: string;
  evidence: Record<string, unknown>;
  tagger_version: string;
  dedup_key: string;
  description: string | null;
  excerpt: string | null;
  posted_at: Date | null;
  status: 'open' | 'closed';
}

describe('Attach on real Postgres: one job per opening (data rule 2)', { timeout: 60_000 }, () => {
  let t: TestDatabase;
  let boards: RecordedBoards;
  let now: Date;
  const clock: Clock = { now: () => new Date(now) };
  let metabaseCompany: string;
  let gitlabCompany: string;
  let metabaseBoard: string;
  let metabaseTwoBoard: string;
  let gitlabBoard: string;

  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => t?.destroy());

  beforeEach(async () => {
    await sql`truncate companies, boards, postings, jobs restart identity cascade`.execute(t.db);
    const company = async (name: string) =>
      (
        await t.db
          .insertInto('companies')
          .values({ name })
          .returning('id')
          .executeTakeFirstOrThrow()
      ).id;
    metabaseCompany = await company('Metabase');
    gitlabCompany = await company('GitLab');
    const board = async (companyId: string, ats: 'lever' | 'greenhouse', slug: string) =>
      (
        await t.db
          .insertInto('boards')
          .values({ company_id: companyId, ats, slug, state: 'active' })
          .returning('id')
          .executeTakeFirstOrThrow()
      ).id;
    metabaseBoard = await board(metabaseCompany, 'lever', 'metabase');
    metabaseTwoBoard = await board(metabaseCompany, 'lever', 'metabase-two');
    gitlabBoard = await board(gitlabCompany, 'greenhouse', 'gitlab');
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

  const jobs = async (): Promise<JobRow[]> =>
    (
      await sql<JobRow>`
        select id::text, xmin::text, company_id::text, title, role, level, years_min, arrangement,
               countries, skills, skill_bits::text, evidence, tagger_version, dedup_key, description,
               excerpt, posted_at, status
        from jobs order by id`.execute(t.db)
    ).rows;

  const jobById = async (id: string): Promise<JobRow> => (await jobs()).find((j) => j.id === id)!;

  /** The job id of one posting, by board and external id. */
  const jobOf = async (boardId: string, externalId: string): Promise<string | null> =>
    (
      await t.db
        .selectFrom('postings')
        .select('job_id')
        .where('board_id', '=', boardId)
        .where('external_id', '=', externalId)
        .executeTakeFirstOrThrow()
    ).job_id;

  /** The open postings of a job. A closed posting keeps pointing to its job, so it can bring it back. */
  const postingsOfJob = async (jobId: string): Promise<string[]> =>
    (
      await t.db
        .selectFrom('postings')
        .select(['board_id', 'external_id'])
        .where('job_id', '=', jobId)
        .where('closed_at', 'is', null)
        .orderBy('board_id')
        .execute()
    ).map((p) => `${p.board_id}/${p.external_id}`);

  /** What the job should hold for one posting read alone: its code tags, its text and its date. */
  const expectedJob = (raw: Raw, company: { id: string; name: string }) => {
    const parsed = leverSource.parse(raw, 'metabase');
    const tags = jobTags(codeTags(contentHash(parsed), parsed))!;
    return {
      company_id: company.id,
      title: parsed.title,
      role: tags.role,
      level: tags.level,
      years_min: tags.yearsMin,
      arrangement: tags.arrangement,
      countries: tags.countries,
      skills: tags.skills,
      skill_bits: tags.skillBits,
      evidence: tags.evidence,
      tagger_version: 'code-v1',
      dedup_key: dedupKey({
        company: company.name,
        title: parsed.title,
        locationText: parsed.locationText,
      }),
      description: parsed.descriptionText,
      excerpt: excerptOf(parsed.descriptionText),
      posted_at: parsed.postedAt,
      status: 'open',
    };
  };

  it("a board's first fetch gives each developer posting its own job, holding the posting's tags, words, text and date", async () => {
    const result = await fetchBoard(metabaseBoard);

    expect(result).toMatchObject({ outcome: 'fetched', attached: 2, jobsCreated: 2 });
    const stored = await jobs();
    expect(stored).toHaveLength(2);
    for (const raw of metabase()) {
      const jobId = await jobOf(metabaseBoard, String(raw.id));
      expect(jobId).not.toBeNull();
      expect(await jobById(jobId!)).toMatchObject(
        expectedJob(raw, { id: metabaseCompany, name: 'Metabase' }),
      );
    }
  });

  it("the job's words are the posting's stored words, so a tag and its quote never disagree", async () => {
    await fetchBoard(metabaseBoard);
    const { rows } = await sql<{ posting: unknown; job: unknown; pv: string; jv: string }>`
      select t.evidence as posting, j.evidence as job, t.tagger_version as pv, j.tagger_version as jv
      from postings p join posting_tags t on t.posting_id = p.id join jobs j on j.id = p.job_id`.execute(
      t.db,
    );
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.job).toEqual(row.posting);
      expect(row.jv).toBe(row.pv);
    }
  });

  it('a posting that is not a developer job gets no job', async () => {
    const result = await fetchBoard(gitlabBoard);

    expect(result).toMatchObject({ outcome: 'fetched', attached: 1, jobsCreated: 1 });
    expect(await jobOf(gitlabBoard, AI_OWNER)).toBeNull();
    const jobId = (await jobOf(gitlabBoard, AI_ENGINEER))!;
    const parsed = greenhouseSource.parse(
      gitlab().jobs.find((j) => String(j.id) === AI_ENGINEER)!,
      'gitlab',
    );
    expect(await jobById(jobId)).toMatchObject({
      company_id: gitlabCompany,
      title: 'AI Engineer',
      dedup_key: dedupKey({
        company: 'GitLab',
        title: 'AI Engineer',
        locationText: parsed.locationText,
      }),
    });
  });

  it("the same opening on a second board of the company joins the first board's job: one job, two postings", async () => {
    await fetchBoard(metabaseBoard);
    now = T2;
    const result = await fetchBoard(metabaseTwoBoard);

    expect(result).toMatchObject({ outcome: 'fetched', attached: 2, jobsCreated: 0 });
    const stored = await jobs();
    expect(stored).toHaveLength(2);
    for (const id of [ANALYTICS, CI]) {
      const jobId = (await jobOf(metabaseBoard, id))!;
      expect(await jobOf(metabaseTwoBoard, id)).toBe(jobId);
      expect(await postingsOfJob(jobId)).toEqual([
        `${metabaseBoard}/${id}`,
        `${metabaseTwoBoard}/${id}`,
      ]);
    }
  });

  it('a second board listing the same words leaves the job row untouched (data rule 3)', async () => {
    await fetchBoard(metabaseBoard);
    const before = await jobs();
    now = T2;
    const result = await fetchBoard(metabaseTwoBoard);

    expect(result).toMatchObject({ jobsUpdated: 0 });
    expect((await jobs()).map((j) => j.xmin)).toEqual(before.map((j) => j.xmin));
  });

  it('a fetch that changes nothing writes no job row and attaches nothing (data rule 3)', async () => {
    await fetchBoard(metabaseBoard);
    const before = await jobs();
    now = T2;
    const result = await fetchBoard(metabaseBoard);

    expect(result).toMatchObject({
      outcome: 'fetched',
      unchanged: 2,
      attached: 0,
      jobsCreated: 0,
      jobsUpdated: 0,
      jobsClosed: 0,
    });
    expect(await jobs()).toEqual(before);
  });

  it("a changed posting keeps its job, and the job's tags, words and text follow the new content", async () => {
    await fetchBoard(metabaseBoard);
    const jobId = (await jobOf(metabaseBoard, CI))!;
    const before = await jobById(jobId);
    const analytics = await jobById((await jobOf(metabaseBoard, ANALYTICS))!);
    const reply = metabase();
    const ci = reply.find((p) => p.id === CI)!;
    ci.descriptionPlain = `${String(ci.descriptionPlain)}\nYou will run our CI on Kubernetes, with Terraform.`;
    boards.answer(METABASE_URL, reply);

    now = T2;
    const result = await fetchBoard(metabaseBoard);

    expect(result).toMatchObject({ changed: 1, attached: 0, jobsCreated: 0, jobsUpdated: 1 });
    expect(await jobOf(metabaseBoard, CI)).toBe(jobId);
    const after = await jobById(jobId);
    const expected = expectedJob(ci, { id: metabaseCompany, name: 'Metabase' });
    expect(after).toMatchObject(expected);
    expect(after.skills).toContain('kubernetes');
    expect(after.skills).not.toEqual(before.skills);
    expect(after.description).toContain('Kubernetes, with Terraform');
    expect(after.xmin).not.toBe(before.xmin);
    // The analytics job beside it is not rewritten.
    expect((await jobById(analytics.id)).xmin).toBe(analytics.xmin);
  });

  it('a changed posting whose new title is another opening leaves its job, which closes, and gets the job for its new key', async () => {
    await fetchBoard(metabaseBoard);
    const oldJob = (await jobOf(metabaseBoard, CI))!;
    const reply = metabase();
    reply.find((p) => p.id === CI)!.text = 'Senior CI Engineer';
    boards.answer(METABASE_URL, reply);

    now = T2;
    const result = await fetchBoard(metabaseBoard);

    expect(result).toMatchObject({ changed: 1, attached: 1, jobsCreated: 1, jobsClosed: 1 });
    const newJob = (await jobOf(metabaseBoard, CI))!;
    expect(newJob).not.toBe(oldJob);
    expect(await jobById(newJob)).toMatchObject({ title: 'Senior CI Engineer', status: 'open' });
    expect((await jobById(newJob)).dedup_key).toContain('senior ci engineer');
    expect(await jobById(oldJob)).toMatchObject({
      status: 'closed',
      title: 'CI Engineer',
      description: null,
      excerpt: null,
    });
  });

  it('a posting that is no longer a developer job leaves its job, which closes when nothing else keeps it open', async () => {
    await fetchBoard(metabaseBoard);
    const jobId = (await jobOf(metabaseBoard, CI))!;
    const reply = metabase();
    const ci = reply.find((p) => p.id === CI)!;
    ci.text = 'Account Executive';
    // The test's premise: the code rules read this title as not a developer job.
    const parsed = leverSource.parse(ci, 'metabase');
    expect(verdictFor(codeTags(contentHash(parsed), parsed).tags.role).verdict).toBe(
      'not_developer',
    );
    boards.answer(METABASE_URL, reply);

    now = T2;
    const result = await fetchBoard(metabaseBoard);

    expect(result).toMatchObject({ changed: 1, attached: 0, jobsClosed: 1 });
    expect(await jobOf(metabaseBoard, CI)).toBeNull();
    expect(await jobById(jobId)).toMatchObject({ status: 'closed', description: null });
  });

  it('a posting gone from its board closes its job: the text goes, company, title, tags and dates stay', async () => {
    await fetchBoard(metabaseBoard);
    const jobId = (await jobOf(metabaseBoard, ANALYTICS))!;
    const open = await jobById(jobId);
    boards.answer(
      METABASE_URL,
      metabase().filter((p) => p.id !== ANALYTICS),
    );

    now = T2;
    const result = await fetchBoard(metabaseBoard);

    expect(result).toMatchObject({ closed: 1, jobsClosed: 1 });
    const { xmin: _a, ...kept } = open;
    const { xmin: _b, ...closed } = await jobById(jobId);
    expect(closed).toEqual({ ...kept, status: 'closed', description: null, excerpt: null });
  });

  it("a job stays open, text and all, while another board still lists its opening, and takes its tags from that board's posting", async () => {
    await fetchBoard(metabaseBoard);
    now = T2;
    await fetchBoard(metabaseTwoBoard);
    const jobId = (await jobOf(metabaseBoard, ANALYTICS))!;
    const before = await jobById(jobId);
    boards.answer(
      METABASE_TWO_URL,
      metabase().filter((p) => p.id !== ANALYTICS),
    );

    now = T3;
    const result = await fetchBoard(metabaseTwoBoard);

    expect(result).toMatchObject({ closed: 1, jobsClosed: 0 });
    const after = await jobById(jobId);
    expect(after.status).toBe('open');
    expect(after.description).toBe(before.description);
    // The posting left holds the same words, so nothing in the row changes.
    expect(after.xmin).toBe(before.xmin);
    expect(await postingsOfJob(jobId)).toEqual([`${metabaseBoard}/${ANALYTICS}`]);
  });

  it('a closed posting listed again reopens its own job: same id, text back', async () => {
    await fetchBoard(metabaseBoard);
    const jobId = (await jobOf(metabaseBoard, ANALYTICS))!;
    const open = await jobById(jobId);
    boards.answer(
      METABASE_URL,
      metabase().filter((p) => p.id !== ANALYTICS),
    );
    now = T2;
    await fetchBoard(metabaseBoard);
    expect((await jobById(jobId)).status).toBe('closed');

    boards.answer(METABASE_URL, metabase());
    now = T3;
    const result = await fetchBoard(metabaseBoard);

    expect(result).toMatchObject({ added: 1, attached: 0, jobsReopened: 1, jobsCreated: 0 });
    expect(await jobOf(metabaseBoard, ANALYTICS)).toBe(jobId);
    const { xmin: _a, ...was } = open;
    const { xmin: _b, ...reopened } = await jobById(jobId);
    expect(reopened).toEqual(was);
    expect(await jobs()).toHaveLength(2);
  });

  it("another board's posting of a job that already closed starts a new job; the closed one stays closed", async () => {
    await fetchBoard(metabaseBoard);
    const closedJob = (await jobOf(metabaseBoard, ANALYTICS))!;
    boards.answer(
      METABASE_URL,
      metabase().filter((p) => p.id !== ANALYTICS),
    );
    now = T2;
    await fetchBoard(metabaseBoard);

    now = T3;
    const result = await fetchBoard(metabaseTwoBoard);

    expect(result).toMatchObject({ attached: 2, jobsCreated: 1, jobsReopened: 0 });
    const newJob = (await jobOf(metabaseTwoBoard, ANALYTICS))!;
    expect(newJob).not.toBe(closedJob);
    expect((await jobById(closedJob)).status).toBe('closed');
    expect((await jobById(newJob)).dedup_key).toBe((await jobById(closedJob)).dedup_key);
  });

  it('developer postings saved before they had a job are attached by the next fetch of their board, unchanged or not', async () => {
    await fetchBoard(metabaseBoard);
    const expected = await jobs();
    // The catalog as it was before the attach step: postings and their tags, no jobs.
    await t.db.updateTable('postings').set({ job_id: null }).execute();
    await t.db.deleteFrom('jobs').execute();

    now = T2;
    const result = await fetchBoard(metabaseBoard);

    expect(result).toMatchObject({ unchanged: 2, attached: 2, jobsCreated: 2 });
    const strip = ({ id: _i, xmin: _x, ...rest }: JobRow) => rest;
    expect((await jobs()).map(strip)).toEqual(expected.map(strip));
  });

  it('developer postings attached before prints were kept are judged again by the next fetch of their board, unchanged: their print is stored and their jobs stay as they were', async () => {
    await fetchBoard(metabaseBoard);
    const before = await jobs();
    await t.db
      .updateTable('postings')
      .set({
        dedup_key: null,
        text_sketch: null,
        requisitions: null,
        places: null,
        named_places: null,
      })
      .execute();

    now = T2;
    const result = await fetchBoard(metabaseBoard);

    expect(result).toMatchObject({
      unchanged: 2,
      attached: 0,
      jobsCreated: 0,
      jobsUpdated: 0,
      jobsClosed: 0,
    });
    expect(await jobs()).toEqual(before);
    const prints = await t.db.selectFrom('postings').select(['dedup_key', 'text_sketch']).execute();
    expect(prints).toHaveLength(2);
    for (const p of prints) {
      expect(p.dedup_key).toMatch(/^metabase\|/);
      expect(p.text_sketch!.length).toBeGreaterThan(100);
    }
  });

  it('a developer posting with no stored tags is tagged by the code rules and attached', async () => {
    await fetchBoard(metabaseBoard);
    const expected = await jobs();
    await t.db.updateTable('postings').set({ job_id: null }).execute();
    await t.db.deleteFrom('jobs').execute();
    await t.db.deleteFrom('posting_tags').execute();

    now = T2;
    const result = await fetchBoard(metabaseBoard);

    expect(result).toMatchObject({ unchanged: 2, attached: 2 });
    const tags = await t.db.selectFrom('posting_tags').select('tagger_version').execute();
    expect(tags).toEqual([{ tagger_version: 'code-v1' }, { tagger_version: 'code-v1' }]);
    const strip = ({ id: _i, xmin: _x, ...rest }: JobRow) => rest;
    expect((await jobs()).map(strip)).toEqual(expected.map(strip));
  });
});
