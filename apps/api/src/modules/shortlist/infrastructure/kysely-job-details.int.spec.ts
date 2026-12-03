import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { storeTuneJobs, tunePosting } from '../../../testing/tune-catalog.js';
import { KyselyJobDetails } from './kysely-job-details.js';

// Real tune postings (evals/tagger/tune.json) stored as the catalog stores them.
const CALDER = 'ashby:calder:def536e4-8ac4-42c9-be4a-a415af316119';
const SURFSHARK = 'ashby:surfshark:9515358b-ae48-498e-b38b-2ee0525e3d22';
const T0 = new Date('2026-12-03T10:00:00.000Z');

describe('one job read in full from Postgres', () => {
  let t: TestDatabase;
  let calder: { jobId: string; url: string; title: string };
  let closed: { jobId: string };

  beforeAll(async () => {
    t = await createTestDatabase();
    [calder] = (await storeTuneJobs(t.db, [{ id: CALDER, postedAt: T0, firstSeen: T0 }])) as [
      { jobId: string; url: string; title: string },
    ];
    [closed] = (await storeTuneJobs(t.db, [
      { id: SURFSHARK, postedAt: T0, firstSeen: T0, status: 'closed' },
    ])) as [{ jobId: string }];
  });
  afterAll(async () => {
    await t?.destroy();
  });

  it('gives the title, company, tags with the words behind them, the lead link and the text', async () => {
    const job = await new KyselyJobDetails(t.db).find(calder.jobId);
    const posting = tunePosting(CALDER);
    expect(job).toMatchObject({
      id: calder.jobId,
      title: calder.title,
      company: posting.board,
      status: 'open',
      url: calder.url,
      postedAt: T0,
    });
    expect(job!.description).toContain(posting.descriptionText.slice(0, 60).trim());
    expect(job!.evidence.role).toEqual(expect.any(String));
    for (const skill of job!.skills)
      expect(job!.evidence.skills[skill]).toEqual(expect.any(String));
  });

  it('a closed job keeps its tags but no text and no link', async () => {
    const job = await new KyselyJobDetails(t.db).find(closed.jobId);
    expect(job).toMatchObject({ status: 'closed', description: null, url: null });
  });

  it('an id with no job is null', async () => {
    expect(await new KyselyJobDetails(t.db).find('999999999')).toBeNull();
  });
});
