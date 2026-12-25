import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Clock } from '../../../shared/clock.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { dedupKey } from '../domain/dedup/dedup-key.js';
import { jobTags } from '../domain/jobs/job-tags.js';
import { excerptOf } from '../domain/jobs/job-text.js';
import iosPosting from '../domain/tagger/__fixtures__/ios-developer-proto-town.json' with { type: 'json' };
import { codeTags, sameStoredTags, type StoredTags } from '../domain/tagger/stored-tags.js';
import type { TaggerInput } from '../domain/tagger/types.js';
import { KyselyCatalogStore } from '../infrastructure/kysely-catalog-store.js';
import { KyselyPostingTags } from '../infrastructure/kysely-posting-tags.js';
import { KyselySpendLedger } from '../infrastructure/kysely-spend-ledger.js';
import recorded from './ai-tagger/__fixtures__/deepseek-replies-2026-12-03.json' with { type: 'json' };
import { AiTagger } from './ai-tagger/ai-tagger.js';
import { AiTagPosting } from './ai-tag-posting.js';
import type { AiTagJob } from './ports/ai-tag-queue.js';
import type { ModelReply, TagModel } from './ports/tag-model.js';

// Real Postgres, repositories and use case. The model is stood in for by recorded real DeepSeek
// replies (ai-tagger/__fixtures__/deepseek-replies-2026-12-03.json) to two trimmed real postings: the
// Ashby proto-town "iOS Developer" and the Lever aogarciaagency sales posting. One reply is
// hand-written and marked as such.

const ios: TaggerInput = {
  title: iosPosting.title,
  locationText: iosPosting.locationText,
  descriptionText: iosPosting.descriptionText,
};
const sales: TaggerInput = {
  title: recorded.salesPosting.title,
  locationText: recorded.salesPosting.locationText,
  descriptionText: recorded.salesPosting.descriptionText,
};
const HASH = 'v1:ios';
const NOW = new Date('2026-12-03T10:00:00Z');
const LATER = new Date('2026-12-03T11:00:00Z');
const POSTED = '2026-11-20T00:00:00.000Z';
const AI_VERSION = 'code-v2+claude-haiku-5-5/prompt-v4';

function model(...answers: (ModelReply | Error)[]): TagModel {
  return {
    name: 'claude-haiku-5-5',
    complete: async () => {
      const answer = answers.shift();
      if (answer === undefined) throw new Error('no more replies');
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
}
const IOS_READ: ModelReply = {
  content: recorded.replies['ios-read'].content,
  usage: { ...recorded.replies['ios-read'].usage, costUsd: 0.0011 },
};

describe('AI tags on real Postgres', { timeout: 60_000 }, () => {
  let t: TestDatabase;
  let boardId: string;
  let companyId: string;
  let postingId: string;
  let now: Date;
  const clock: Clock = { now: () => new Date(now) };

  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => t?.destroy());

  beforeEach(async () => {
    now = NOW;
    await sql`truncate companies, boards, postings, jobs, catalog_ai_spend restart identity cascade`.execute(
      t.db,
    );
    ({ id: companyId } = await t.db
      .insertInto('companies')
      .values({ name: 'Proto Town' })
      .returning('id')
      .executeTakeFirstOrThrow());
    ({ id: boardId } = await t.db
      .insertInto('boards')
      .values({ company_id: companyId, ats: 'ashby', slug: 'proto-town', state: 'active' })
      .returning('id')
      .executeTakeFirstOrThrow());
    postingId = await insertPosting('07f1c6dd-90e5-43da-a111-4032835db16c', HASH);
    await new KyselyPostingTags(t.db).save([{ postingId, tags: codeTags(HASH, ios) }], NOW);
  });

  const insertPosting = async (externalId: string, hash: string, board = boardId) =>
    (
      await t.db
        .insertInto('postings')
        .values({
          board_id: board,
          external_id: externalId,
          url: `https://jobs.ashbyhq.com/proto-town/${externalId}`,
          content_hash: hash,
          verdict: 'developer',
          verdict_reason: 'mobile: "iOS Developer"',
        })
        .returning('id')
        .executeTakeFirstOrThrow()
    ).id;

  const job: () => AiTagJob = () => ({ postingId, contentHash: HASH, input: ios });
  const run = (tagModel: TagModel, aiJob: AiTagJob = job()) =>
    new AiTagPosting({
      store: new KyselyCatalogStore(t.db),
      tagger: new AiTagger(tagModel),
      ledger: new KyselySpendLedger(t.db),
      clock,
      capUsd: 1,
    }).execute(aiJob);

  const jobIdOf = async (id: string) =>
    (
      await t.db
        .selectFrom('postings')
        .select('job_id')
        .where('id', '=', id)
        .executeTakeFirstOrThrow()
    ).job_id;

  const jobRow = (id: string) =>
    sql<{
      xmin: string;
      status: string;
      title: string;
      role: string;
      skills: string[];
      skill_bits: string;
      evidence: unknown;
      tagger_version: string;
      dedup_key: string;
      description: string | null;
      excerpt: string | null;
      posted_at: Date | null;
    }>`select xmin::text, status, title, role, skills, skill_bits::text, evidence, tagger_version,
              dedup_key, description, excerpt, posted_at from jobs where id = ${id}`
      .execute(t.db)
      .then((r) => r.rows[0]!);

  const xmin = async () =>
    (
      await sql<{ xmin: string }>`
        select xmin::text from posting_tags where posting_id = ${postingId}`.execute(t.db)
    ).rows[0]!.xmin;

  it('tags read back from Postgres compare equal to what was saved: a model read, a code row, a non-developer row', async () => {
    const repo = new KyselyPostingTags(t.db);
    const aiResult = await new AiTagger(model(IOS_READ)).tag(ios);
    const rows: StoredTags[] = [
      {
        contentHash: HASH,
        tags: aiResult.tags,
        taggerVersion: aiResult.taggerVersion,
        aiPath: aiResult.path,
        aiSources: aiResult.sources,
        aiFallback: null,
        aiFallbackDetail: null,
      },
      codeTags(HASH, ios),
      codeTags('v1:sales', sales),
    ];
    expect(rows[2]!.tags.role.value).toBe('not_developer');
    for (const row of rows) {
      await repo.save([{ postingId, tags: row }], NOW);
      const back = await repo.forTagging(postingId);
      expect(sameStoredTags(back!.stored!, row)).toBe(true);
    }
  });

  it('the model read is stored, and a second job for the same content makes no call and no write', async () => {
    expect(await run(model(IOS_READ))).toMatchObject({ outcome: 'tagged', written: true });
    const before = await xmin();
    expect(await run(model())).toEqual({ outcome: 'done_before' });
    expect(await xmin()).toBe(before);
  });

  it('a failed call asked again fails the same way: the row is not rewritten (same xmin)', async () => {
    const failure = () => model(new Error('claude timed out after 120000 ms'));
    expect(await run(failure())).toMatchObject({ outcome: 'tagged', written: true });
    const before = await xmin();
    expect(await run(failure())).toMatchObject({ outcome: 'tagged', written: false });
    expect(await xmin()).toBe(before);
    const spent = await t.db.selectFrom('catalog_ai_spend').select('cost_usd').execute();
    expect(spent.map((s) => Number(s.cost_usd))).toEqual([0.005, 0.005]);
  });

  it('a posting the model reads as not a developer job leaves its job, which closes when nothing else keeps it open', async () => {
    // A failed call keeps the code tags; the posting is attached on them.
    await run(model(new Error('claude timed out after 120000 ms')));
    const jobId = (await jobIdOf(postingId))!;
    expect((await jobRow(jobId)).status).toBe('open');

    // Hand-written reply: the model calls the posting not a developer job, quoting its title.
    const notDeveloper: ModelReply = {
      content: JSON.stringify({
        role: { value: 'not_developer', quote: 'iOS Developer' },
        level: { value: 'not_stated', quote: null },
        yearsMin: { value: 'not_stated', quote: null },
        arrangement: { value: 'not_stated', quote: null },
        countries: { value: 'not_stated', quote: null },
        skills: [],
      }),
      usage: { inputTokens: 2000, cachedInputTokens: 0, outputTokens: 80, costUsd: 0.001 },
    };
    expect(await run(model(notDeveloper))).toMatchObject({ verdictChanged: true });

    const posting = await t.db
      .selectFrom('postings')
      .select(['verdict', 'verdict_reason', 'job_id'])
      .where('id', '=', postingId)
      .executeTakeFirstOrThrow();
    expect(posting).toEqual({
      verdict: 'not_developer',
      verdict_reason: 'not a developer role: "iOS Developer"',
      job_id: null,
    });
    const closed = await t.db
      .selectFrom('jobs')
      .select(['status', 'description'])
      .where('id', '=', jobId)
      .executeTakeFirstOrThrow();
    expect(closed).toEqual({ status: 'closed', description: null });
    // Only the role tag is kept for a non-developer posting.
    const tags = await t.db
      .selectFrom('posting_tags')
      .select(['role', 'level', 'skills'])
      .where('posting_id', '=', postingId)
      .executeTakeFirstOrThrow();
    expect(tags).toEqual({ role: 'not_developer', level: null, skills: [] });
  });

  it('a posting that changed after the job was queued is not read: its newer job will be', async () => {
    await t.db
      .updateTable('postings')
      .set({ content_hash: 'v1:newer' })
      .where('id', '=', postingId)
      .execute();
    expect(await run(model(IOS_READ))).toEqual({ outcome: 'stale', reason: 'changed' });
    expect(await t.db.selectFrom('catalog_ai_spend').select('id').execute()).toEqual([]);
  });
  it('a posting the model turns into a developer job is attached', async () => {
    await t.db
      .updateTable('postings')
      .set({ verdict: 'not_developer', verdict_reason: 'not a developer role: "iOS Developer"' })
      .where('id', '=', postingId)
      .execute();
    await t.db
      .updateTable('posting_tags')
      .set({ role: 'not_developer', level: null, years_min: null, countries: [], skills: [] })
      .where('posting_id', '=', postingId)
      .execute();

    expect(await run(model(IOS_READ))).toMatchObject({ outcome: 'tagged', verdictChanged: true });

    const jobId = await jobIdOf(postingId);
    expect(jobId).not.toBeNull();
    expect(await jobRow(jobId!)).toMatchObject({ status: 'open', role: 'mobile' });
  });

  it("a developer posting with no job is attached by its AI-tag job: the job holds the model's tags, the text and the date the job carried", async () => {
    await run(model(IOS_READ), { ...job(), postedAt: POSTED });

    const jobId = (await jobIdOf(postingId))!;
    const stored = (await new KyselyPostingTags(t.db).forTagging(postingId))!.stored!;
    const tags = jobTags(stored)!;
    expect(await jobRow(jobId)).toMatchObject({
      status: 'open',
      title: 'iOS Developer',
      role: tags.role,
      skills: tags.skills,
      skill_bits: tags.skillBits,
      evidence: tags.evidence,
      tagger_version: AI_VERSION,
      dedup_key: dedupKey({
        company: 'Proto Town',
        title: 'iOS Developer',
        locationText: 'Lockhart',
      }),
      description: ios.descriptionText,
      excerpt: excerptOf(ios.descriptionText),
      posted_at: new Date(POSTED),
    });
  });

  it("the model's tags replace the job's code tags, and a later code-tagged posting of the opening on another board does not take them back", async () => {
    await run(model(new Error('claude timed out after 120000 ms')));
    const jobId = (await jobIdOf(postingId))!;
    expect((await jobRow(jobId)).tagger_version).toBe(AI_VERSION);
    expect(await t.db.selectFrom('posting_tags').select('ai_fallback').executeTakeFirst()).toEqual({
      ai_fallback: 'model_error',
    });
    const codeEvidence = (await jobRow(jobId)).evidence;

    // The model reads it: the job now shows the model's tags.
    await run(model(IOS_READ));
    const read = await jobRow(jobId);
    const modelTags = jobTags((await new KyselyPostingTags(t.db).forTagging(postingId))!.stored!)!;
    expect(read.evidence).toEqual(modelTags.evidence);
    expect(read.evidence).not.toEqual(codeEvidence);

    // The same opening on a second board, tagged later, by the code rules only.
    const { id: secondBoard } = await t.db
      .insertInto('boards')
      .values({ company_id: companyId, ats: 'ashby', slug: 'proto-town-two', state: 'active' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const second = await insertPosting('07f1c6dd-second-board', HASH, secondBoard);
    await new KyselyPostingTags(t.db).save([{ postingId: second, tags: codeTags(HASH, ios) }], NOW);
    now = LATER;
    await run(model(new Error('claude timed out after 120000 ms')), {
      postingId: second,
      contentHash: HASH,
      input: ios,
    });

    expect(await jobIdOf(second)).toBe(jobId);
    const after = await jobRow(jobId);
    expect(after.evidence).toEqual(modelTags.evidence);
    expect(after.xmin).toBe(read.xmin);
  });
});
