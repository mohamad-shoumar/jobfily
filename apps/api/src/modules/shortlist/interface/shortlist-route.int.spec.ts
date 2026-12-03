import type { INestApplication } from '@nestjs/common';
import { ShortlistResponse } from '@jobfily/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi } from '../../../bootstrap.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { storeTuneJobs } from '../../../testing/tune-catalog.js';
import { KyselyTitleWordWeights } from '../infrastructure/kysely-title-word-weights.js';

// Real tune postings (evals/tagger/tune.json), stored as the catalog stores them, listed in the
// last few days so the default window holds them all.
const recent = (daysAgo: number) => new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
const CALDER = 'ashby:calder:def536e4-8ac4-42c9-be4a-a415af316119'; // backend, no level
const SURFSHARK = 'ashby:surfshark:9515358b-ae48-498e-b38b-2ee0525e3d22'; // backend, Senior
const MASTERBORN = 'lever:masterborn-2:449dab93-d089-4094-ab7e-1cea3e2ad4d1'; // backend, Junior
const BUZZ = 'greenhouse:buzzsolutions:5480960008'; // backend, senior
const SUPABASE = 'ashby:supabase:f6035bf8-4f44-4425-9944-d5509a3c8652'; // devops

describe('GET /shortlist (data rule 8)', { timeout: 120_000 }, () => {
  let t: TestDatabase;
  let app: INestApplication;
  let ids: Map<string, string>;

  beforeAll(async () => {
    t = await createTestDatabase();
    const tune = [CALDER, SURFSHARK, MASTERBORN, BUZZ, SUPABASE];
    const stored = await storeTuneJobs(
      t.db,
      tune.map((id, i) => ({ id, postedAt: recent(i + 1), firstSeen: recent(i + 1) })),
    );
    ids = new Map(tune.map((id, i) => [stored[i]!.jobId, id]));
    await new KyselyTitleWordWeights(t.db).refresh(new Date());
    app = await createApi({ DATABASE_URL: t.url, NODE_ENV: 'test' });
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
    await t?.destroy();
  });

  const get = (query: string) => request(app.getHttpServer()).get(`/shortlist${query}`);

  it('returns the ranked jobs with their reasons, and fills in the last 30 days', async () => {
    const res = await get('?roles=backend&levels=entry').expect(200);
    const body = ShortlistResponse.parse(res.body);
    expect(body.postedWithinDays).toBe(30);
    const tuneIds = body.jobs.map((j) => ids.get(j.id));
    expect(tuneIds.sort()).toEqual([CALDER, MASTERBORN].sort());
    const junior = body.jobs.find((j) => ids.get(j.id) === MASTERBORN)!;
    expect(junior.reasons.map((r) => r.filter)).toEqual(['role', 'level', 'posted']);
    expect(junior.url).toMatch(/^https:\/\/jobs\.lever\.co\/masterborn-2\//);
  });

  it('reads lists written with commas or repeated, and countries in any case', async () => {
    const a = await get('?roles=backend,devops_platform_sre&countries=us').expect(200);
    const b = await get('?roles=backend&roles=devops_platform_sre&countries=US').expect(200);
    expect(ShortlistResponse.parse(a.body).jobs.map((j) => j.id)).toEqual(
      ShortlistResponse.parse(b.body).jobs.map((j) => j.id),
    );
  });

  it('a request with no role is a 400 naming roles', async () => {
    const res = await get('?levels=entry').expect(400);
    expect(res.body.problems).toEqual(['roles: pick at least one role (data rule 8)']);
  });

  it('an unknown skill, a cursor it did not write and a level outside the list are 400s naming them', async () => {
    const skill = await get('?roles=backend&skills=go,cobol-on-cogs').expect(400);
    expect(skill.body.problems).toEqual(['skills: not in the skill registry: cobol-on-cogs']);
    const cursor = await get('?roles=backend&cursor=bm90IGEgY3Vyc29y').expect(400);
    expect(cursor.body.problems).toEqual(['cursor: not a cursor from this shortlist']);
    const level = await get('?roles=backend&levels=principal').expect(400);
    expect(level.body.problems).toHaveLength(1);
    expect(level.body.problems[0]).toMatch(/^levels\.0: /);
  });

  it('following nextCursor returns every job once', async () => {
    const whole = ShortlistResponse.parse((await get('?roles=backend').expect(200)).body).jobs;
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const query: string = `?roles=backend&limit=1${cursor ? `&cursor=${cursor}` : ''}`;
      const page = ShortlistResponse.parse((await get(query).expect(200)).body);
      seen.push(...page.jobs.map((j) => j.id));
      cursor = page.nextCursor;
    } while (cursor !== null);
    expect(seen).toEqual(whole.map((j) => j.id));
    expect(whole).toHaveLength(4);
  });
});

describe(
  'GET /shortlist refuses a request with no role before any query',
  { timeout: 120_000 },
  () => {
    let t: TestDatabase;
    let app: INestApplication;

    // No migrations: any query fails, so a 400 here can only come before one.
    beforeAll(async () => {
      t = await createTestDatabase({ migrate: false });
      app = await createApi({ DATABASE_URL: t.url, NODE_ENV: 'test' });
      await app.init();
    });
    afterAll(async () => {
      await app?.close();
      await t?.destroy();
    });

    it('no role is a 400; a request with a role does reach the database, which has no tables', async () => {
      const server = app.getHttpServer();
      const refused = await request(server).get('/shortlist').expect(400);
      expect(refused.body.problems).toEqual(['roles: pick at least one role (data rule 8)']);
      await request(server).get('/shortlist?roles=backend').expect(500);
    });
  },
);
