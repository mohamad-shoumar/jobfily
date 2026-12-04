import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import fixture from '../domain/dedup/__fixtures__/tune-pairs.json' with { type: 'json' };
import { openingPrint } from '../domain/dedup/same-opening.js';
import { jobTags } from '../domain/jobs/job-tags.js';
import { codeTags } from '../domain/tagger/stored-tags.js';
import type { Ats } from '../domain/taxonomy.js';
import { KyselyCatalogStore } from '../infrastructure/kysely-catalog-store.js';
import { KyselyPostingTags } from '../infrastructure/kysely-posting-tags.js';
import { type AttachResult, attachToJobs, type PostingInHand } from './attach-jobs.js';

// Real postings from the eval 5 tune split (domain/dedup/__fixtures__/tune-pairs.json names each
// board and posting), stored as a fetch stores them: a posting row and its code tags. The attach
// step runs on them as a fetch or the AI worker runs it, in one transaction on real Postgres.

type Side = (typeof fixture.pairs)[number]['a'];
const pair = (id: string) => fixture.pairs.find((p) => p.id === id)!;
const NOW = new Date('2026-12-03T09:00:00Z');
const LATER = new Date('2026-12-04T09:00:00Z');

describe(
  'Attach by the pair rule on real Postgres (data rule 2, eval 5)',
  { timeout: 60_000 },
  () => {
    let t: TestDatabase;
    let store: KyselyCatalogStore;

    beforeAll(async () => {
      t = await createTestDatabase();
      store = new KyselyCatalogStore(t.db);
    });
    afterAll(async () => t?.destroy());

    beforeEach(async () => {
      await sql`truncate companies, boards, postings, jobs restart identity cascade`.execute(t.db);
    });

    const company = async (name: string) =>
      (
        await t.db
          .insertInto('companies')
          .values({ name })
          .returning('id')
          .executeTakeFirstOrThrow()
      ).id;
    const board = async (companyId: string, ats: string, slug: string) =>
      (
        await t.db
          .insertInto('boards')
          .values({ company_id: companyId, ats: ats as Ats, slug, state: 'active' })
          .returning('id')
          .executeTakeFirstOrThrow()
      ).id;

    /** Stores one posting of a board with its code tags, as a fetch does, and returns it in hand. */
    const stored = async (
      where: { boardId: string; companyId: string; companyName: string },
      p: Side,
    ): Promise<PostingInHand> => {
      const input = {
        title: p.title,
        locationText: p.locationText,
        descriptionText: p.descriptionText,
      };
      const hash = `v1:${p.externalId}`;
      const tags = codeTags(hash, input);
      expect(jobTags(tags), `${p.url} has a role`).not.toBeNull();
      const { id } = await t.db
        .insertInto('postings')
        .values({
          board_id: where.boardId,
          external_id: p.externalId,
          url: p.url,
          content_hash: hash,
          verdict: 'developer',
          verdict_reason: 'tune posting',
          first_seen: NOW,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await new KyselyPostingTags(t.db).save([{ postingId: id, tags }], NOW);
      return { postingId: id, ...where, input, postedAt: null, tags };
    };

    const attach = (
      inHand: PostingInHand[],
      at = NOW,
      touched: string[] = [],
    ): Promise<AttachResult> =>
      store.transaction((repos) => attachToJobs(repos, { inHand, touched }, at));

    const jobOf = async (posting: PostingInHand) =>
      (
        await t.db
          .selectFrom('postings')
          .select('job_id')
          .where('id', '=', posting.postingId)
          .executeTakeFirstOrThrow()
      ).job_id;

    const openJobs = async () =>
      (
        await sql<{ id: string; dedup_key: string; postings: string[] }>`
        select j.id::text, j.dedup_key, array_agg(p.id::text order by p.id) as postings
        from jobs j join postings p on p.job_id = j.id and p.closed_at is null
        where j.status = 'open' group by j.id order by j.id`.execute(t.db)
      ).rows;

    /** xmin of every job and posting row: unchanged means not written (data rule 3). */
    const versions = async () =>
      (
        await sql<{ row: string; xmin: string }>`
        select 'job ' || id as row, xmin::text from jobs
        union all select 'posting ' || id, xmin::text from postings order by 1`.execute(t.db)
      ).rows;

    const NOTHING = { attached: 0, created: 0, reopened: 0, updated: 0, closed: 0 };

    /** One company with one board: its two postings of a tune pair, stored. */
    const oneBoard = async (id: string, name: string) => {
      const companyId = await company(name);
      const where = {
        boardId: await board(companyId, pair(id).a.ats, pair(id).a.board),
        companyId,
        companyName: name,
      };
      return { a: await stored(where, pair(id).a), b: await stored(where, pair(id).b), where };
    };

    it("stores each attached posting's print: its key, text sketch, requisitions and places", async () => {
      const { a } = await oneBoard('pair2-063', 'DigitalOcean');
      await attach([a]);
      const row = await t.db
        .selectFrom('postings')
        .select(['dedup_key', 'text_sketch', 'requisitions', 'places', 'named_places'])
        .where('id', '=', a.postingId)
        .executeTakeFirstOrThrow();
      const print = openingPrint({ company: 'DigitalOcean', board: a.boardId, ...a.input });
      expect(row).toEqual({
        dedup_key: print.key,
        text_sketch: print.sketch,
        requisitions: ['digitalocean|2026-8145'],
        places: ['denver'],
        named_places: ['denver'],
      });
    });

    it("stores the places a posting's text gives as alternatives (Interstates)", async () => {
      const { a } = await oneBoard('pair-126', 'Interstates');
      await attach([a]);
      const row = await t.db
        .selectFrom('postings')
        .select(['places', 'named_places'])
        .where('id', '=', a.postingId)
        .executeTakeFirstOrThrow();
      expect(row.places).toEqual(['sioux center']);
      expect(row.named_places).toEqual(
        expect.arrayContaining(['omaha', 'sioux center', 'sioux falls']),
      );
    });

    describe('one title in two places (decision 14)', () => {
      const orders = [['a first'], ['b first']] as const;
      const inOrder = (order: string, a: PostingInHand, b: PostingInHand) =>
        order === 'a first' ? [a, b] : [b, a];

      it.each(orders)(
        'Interstates in Sioux Center and Sioux Falls, which its text names as alternatives: one job (%s)',
        async (order) => {
          const { a, b } = await oneBoard('pair-126', 'Interstates');
          const [first, second] = inOrder(order, a, b);
          expect(await attach([first!])).toMatchObject({ created: 1 });
          expect(await attach([second!], LATER)).toMatchObject({ attached: 1, created: 0 });
          expect(await openJobs()).toEqual([
            expect.objectContaining({ postings: [a.postingId, b.postingId] }),
          ]);
        },
      );

      it.each(orders)(
        'OpenAI in Seattle and New York, "based in San Francisco, Seattle or New York City": one job (%s)',
        async (order) => {
          const { a, b } = await oneBoard('pair-427', 'OpenAI');
          const [first, second] = inOrder(order, a, b);
          await attach([first!]);
          expect(await attach([second!], LATER)).toMatchObject({ attached: 1, created: 0 });
          expect(await openJobs()).toHaveLength(1);
        },
      );

      it.each(orders)(
        'Vynyl in Seattle and Dallas, identical text and nothing tying the places: two jobs (%s)',
        async (order) => {
          const { a, b } = await oneBoard('pair-387', 'Vynyl');
          const [first, second] = inOrder(order, a, b);
          await attach([first!]);
          expect(await attach([second!], LATER)).toMatchObject({ attached: 1, created: 1 });
          expect(await openJobs()).toHaveLength(2);
        },
      );

      it('in one batch, the tied pair is one job and the untied pair two', async () => {
        const interstates = await oneBoard('pair-126', 'Interstates');
        const vynyl = await oneBoard('pair-387', 'Vynyl');
        await attach([vynyl.b, interstates.b, vynyl.a, interstates.a]);
        const jobs = await openJobs();
        expect(jobs.map((j) => j.postings)).toEqual(
          [
            [interstates.a.postingId, interstates.b.postingId].sort(),
            [vynyl.a.postingId],
            [vynyl.b.postingId],
          ].sort(),
        );
      });

      it('Twitch in Irvine and Seattle, one "Job ID: TW9319": one job', async () => {
        const { a, b } = await oneBoard('pair-378', 'Twitch');
        await attach([b]);
        expect(await attach([a], LATER)).toMatchObject({ attached: 1, created: 0 });
        expect(await openJobs()).toHaveLength(1);
      });
    });

    it("Faculty's two Machine Learning Engineer openings in London, one board, one key, 76% alike: two open jobs with one key, in one batch", async () => {
      const { a, b } = await oneBoard('pair-047', 'Faculty');
      expect(await attach([a, b])).toMatchObject({ attached: 2, created: 2 });
      const jobs = await openJobs();
      expect(jobs).toHaveLength(2);
      expect(jobs[0]!.dedup_key).toBe(jobs[1]!.dedup_key);
    });

    it('...and one fetch after the other', async () => {
      const { a, b } = await oneBoard('pair-047', 'Faculty');
      await attach([a]);
      expect(await attach([b], LATER)).toMatchObject({ attached: 1, created: 1 });
      expect(await openJobs()).toHaveLength(2);
    });

    it("Process Street's re-post, a copy of its text under a new id, joins the first posting's job", async () => {
      const { a, b } = await oneBoard('pair-024', 'Process Street');
      await attach([a]);
      expect(await attach([b], LATER)).toMatchObject({ attached: 1, created: 0 });
      expect(await openJobs()).toEqual([
        expect.objectContaining({ postings: [a.postingId, b.postingId] }),
      ]);
    });

    it("Kalshi's Site Reliability Engineer on its Greenhouse and Ashby boards, a fifth of the text shared: one job", async () => {
      const companyId = await company('Kalshi');
      const on = async (p: Side) =>
        stored(
          { boardId: await board(companyId, p.ats, p.board), companyId, companyName: 'Kalshi' },
          p,
        );
      const greenhouse = await on(pair('pair-271').a);
      const ashby = await on(pair('pair-271').b);
      await attach([greenhouse]);
      expect(await attach([ashby], LATER)).toMatchObject({ attached: 1, created: 0 });
      expect(await openJobs()).toHaveLength(1);
    });

    it('two companies named Flex, one key and no shared text: two jobs', async () => {
      const flex = async (p: Side) => {
        const companyId = await company('Flex');
        return stored(
          { boardId: await board(companyId, p.ats, p.board), companyId, companyName: 'Flex' },
          p,
        );
      };
      const greenhouse = await flex(pair('pair-289').a);
      const lever = await flex(pair('pair-289').b);
      await attach([greenhouse]);
      await attach([lever], LATER);
      const jobs = await openJobs();
      expect(jobs).toHaveLength(2);
      expect(jobs[0]!.dedup_key).toBe(jobs[1]!.dedup_key);
    });

    it("DigitalOcean's Denver and Seattle postings, one requisition (JR: 2026-8145), two keys: one job", async () => {
      const { a, b } = await oneBoard('pair2-063', 'DigitalOcean');
      await attach([a]);
      expect(await attach([b], LATER)).toMatchObject({ attached: 1, created: 0 });
      const jobs = await openJobs();
      expect(jobs).toEqual([expect.objectContaining({ postings: [a.postingId, b.postingId] })]);
    });

    it('attaching the same postings again writes nothing (data rule 3)', async () => {
      const { a, b } = await oneBoard('pair-047', 'Faculty');
      await attach([a, b]);
      const before = await versions();
      expect(await attach([a, b], LATER)).toEqual(NOTHING);
      expect(await versions()).toEqual(before);
    });

    describe('postings attached before prints were kept are judged again', () => {
      /** The catalog as an older attach left it: no prints, and the jobs it chose. */
      const asOldRuleLeftIt = async (jobFor: Map<string, string>) => {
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
        for (const [postingId, jobId] of jobFor) {
          await t.db
            .updateTable('postings')
            .set({ job_id: jobId })
            .where('id', '=', postingId)
            .execute();
        }
        await sql`
        update jobs set status = 'closed', description = null, excerpt = null
        where not exists (select 1 from postings p where p.job_id = jobs.id)`.execute(t.db);
      };

      it("Faculty's two openings on one job are split, and a second run changes nothing", async () => {
        const { a, b } = await oneBoard('pair-047', 'Faculty');
        await attach([a, b]);
        const first = (await jobOf(a))!;
        await asOldRuleLeftIt(new Map([[b.postingId, first]]));
        expect(await openJobs()).toHaveLength(1);

        expect(await attach([a, b], LATER)).toMatchObject({ attached: 1, created: 1, closed: 0 });
        expect(await openJobs()).toHaveLength(2);
        const after = await versions();
        expect(await attach([a, b], LATER)).toEqual(NOTHING);
        expect(await versions()).toEqual(after);
      });

      it("DigitalOcean's Denver and Seattle jobs become one; the other closes; a second run changes nothing", async () => {
        const { a, b } = await oneBoard('pair2-063', 'DigitalOcean');
        await attach([a, b]);
        // An older rule gave Seattle a job of its own: its key differs from Denver's.
        const { rows } = await sql<{ id: string }>`
        insert into jobs (company_id, title, role, level, years_min, arrangement, countries,
          skill_bits, skills, excerpt, description, posted_at, evidence,
          tagger_version, dedup_key)
        select company_id, title, role, level, years_min, arrangement, countries, skill_bits,
          skills, excerpt, description, posted_at, evidence, tagger_version, dedup_key
        from jobs returning id::text`.execute(t.db);
        await asOldRuleLeftIt(new Map([[b.postingId, rows[0]!.id]]));
        expect(await openJobs()).toHaveLength(2);

        expect(await attach([a, b], LATER)).toMatchObject({ attached: 1, created: 0, closed: 1 });
        expect(await openJobs()).toEqual([
          expect.objectContaining({ postings: [a.postingId, b.postingId] }),
        ]);
        const after = await versions();
        expect(await attach([a, b], LATER)).toEqual(NOTHING);
        expect(await versions()).toEqual(after);
      });

      it("a posting whose job's other board is not read yet stays on its job: unknown is not different", async () => {
        const companyId = await company('Kalshi');
        const on = async (p: Side) =>
          stored(
            { boardId: await board(companyId, p.ats, p.board), companyId, companyName: 'Kalshi' },
            p,
          );
        const greenhouse = await on(pair('pair-271').a);
        const ashby = await on(pair('pair-271').b);
        await attach([greenhouse, ashby]);
        const job = (await jobOf(greenhouse))!;
        await asOldRuleLeftIt(new Map());

        expect(await attach([greenhouse], LATER)).toMatchObject({ attached: 0, created: 0 });
        expect(await jobOf(greenhouse)).toBe(job);
        expect(await jobOf(ashby)).toBe(job);
      });
    });
  },
);
