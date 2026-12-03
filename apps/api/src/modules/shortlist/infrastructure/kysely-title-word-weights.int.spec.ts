import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { storeTuneJobs } from '../../../testing/tune-catalog.js';
import { KyselyTitleWordWeights } from './kysely-title-word-weights.js';

// Real titles from evals/tagger/tune.json: "Backend Engineer" (sphinxdefense), "Senior Backend
// Engineer, Integrations" (horizon3ai), "Lead Backend Engineer" (zeely), "Software Engineer (.NET)"
// (Skydropx), and "Senior Backend Developer" (roofstacks), stored closed.
const T1 = new Date('2026-12-01T05:00:00.000Z');
const T2 = new Date('2026-12-02T05:00:00.000Z');
const at = new Date('2026-11-30T08:00:00.000Z');

describe('title word weights: rarer words among open titles count more', () => {
  let t: TestDatabase;
  let weights: KyselyTitleWordWeights;

  beforeAll(async () => {
    t = await createTestDatabase();
    await storeTuneJobs(t.db, [
      { id: 'greenhouse:sphinxdefense:5294849008', postedAt: at, firstSeen: at },
      { id: 'ashby:horizon3ai:2f20ccd7-cdeb-44c0-8aef-3981be23602f', postedAt: at, firstSeen: at },
      { id: 'ashby:zeely:192b8f44-f011-49ec-8370-62333c35ad55', postedAt: at, firstSeen: at },
      { id: 'ashby:Skydropx:8c01a3d3-90b7-46f2-a846-a860d9cf3a66', postedAt: at, firstSeen: at },
      {
        id: 'lever:roofstacks:3b558b4c-4521-4283-9543-ee8ba9220c41',
        postedAt: at,
        firstSeen: at,
        status: 'closed',
      },
    ]);
    weights = new KyselyTitleWordWeights(t.db);
  });
  afterAll(async () => t?.destroy());

  const stored = async () =>
    (
      await sql<{ word: string; weight: number; xmin: string }>`
        select word, weight, xmin::text as xmin from title_word_weights order by word`.execute(t.db)
    ).rows;

  it('each word of an open title weighs ln(open jobs / open jobs whose title has it); closed jobs count for nothing', async () => {
    expect(await weights.refresh(T1)).toEqual({ written: 7, removed: 0 });
    const got = Object.fromEntries((await stored()).map((r) => [r.word, r.weight]));
    const n = 4;
    expect(Object.keys(got).sort()).toEqual(
      ['backend', 'engineer', 'integrations', 'lead', 'net', 'senior', 'software'].sort(),
    );
    expect(got.engineer).toBeCloseTo(Math.log(n / 4), 5);
    expect(got.backend).toBeCloseTo(Math.log(n / 3), 5);
    expect(got.lead).toBeCloseTo(Math.log(n / 1), 5);
    expect(got).not.toHaveProperty('developer');
  });

  it('a second refresh with nothing changed writes nothing (data rule 3)', async () => {
    const before = await stored();
    expect(await weights.refresh(T2)).toEqual({ written: 0, removed: 0 });
    expect(await stored()).toEqual(before);
  });

  it('a word no open title holds any more is removed; the others move with the counts', async () => {
    await t.db
      .updateTable('jobs')
      .set({ status: 'closed', description: null, excerpt: null })
      .where('title', '=', 'Lead Backend Engineer')
      .execute();
    expect(await weights.refresh(T2)).toEqual({ written: 5, removed: 1 });
    const got = Object.fromEntries((await stored()).map((r) => [r.word, r.weight]));
    expect(got).not.toHaveProperty('lead');
    expect(got.backend).toBeCloseTo(Math.log(3 / 2), 5);
  });

  it('weightsOf answers only the words asked, leaving out words no open title holds', async () => {
    const got = await weights.weightsOf(['backend', 'net', 'kotlin']);
    expect([...got.keys()].sort()).toEqual(['backend', 'net']);
    expect(got.get('backend')).toBeCloseTo(Math.log(3 / 2), 5);
    expect(await weights.weightsOf([])).toEqual(new Map());
  });
});
