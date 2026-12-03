import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { storeTuneJobs } from '../../../testing/tune-catalog.js';
import type { SavedShortlistFilters } from '../domain/my-filters.js';
import { KyselyHiddenJobs } from './kysely-hidden-jobs.js';
import { KyselySavedFilters } from './kysely-saved-filters.js';

// Real tune postings (evals/tagger/tune.json) stored as the catalog stores them; made-up users.
const CALDER = 'ashby:calder:def536e4-8ac4-42c9-be4a-a415af316119';
const SURFSHARK = 'ashby:surfshark:9515358b-ae48-498e-b38b-2ee0525e3d22';
const T0 = new Date('2026-12-03T10:00:00.000Z');
const T1 = new Date('2026-12-04T10:00:00.000Z');
const NO_SUCH_USER = '6f1c1d2e-0000-4000-8000-000000000001';

const FILTERS: SavedShortlistFilters = {
  roles: ['backend', 'full_stack'],
  levels: ['mid'],
  countries: ['DE', 'GB'],
  remote: true,
  arrangements: ['remote'],
  skills: ['go', 'postgresql'],
  postedWithinDays: 90,
};

describe('saved filters and hidden jobs in Postgres (data rule 7)', () => {
  let t: TestDatabase;
  let filters: KyselySavedFilters;
  let hidden: KyselyHiddenJobs;
  let calder: string;
  let surfshark: string;
  let ada: string;
  let grace: string;

  beforeAll(async () => {
    t = await createTestDatabase();
    [calder, surfshark] = (
      await storeTuneJobs(t.db, [
        { id: CALDER, postedAt: T0, firstSeen: T0 },
        { id: SURFSHARK, postedAt: T0, firstSeen: T0 },
      ])
    ).map((j) => j.jobId) as [string, string];
    filters = new KyselySavedFilters(t.db);
    hidden = new KyselyHiddenJobs(t.db);
  });
  afterAll(async () => {
    await t?.destroy();
  });
  beforeEach(async () => {
    await sql`truncate users cascade`.execute(t.db);
    const user = (email: string) =>
      t.db.insertInto('users').values({ email }).returning('id').executeTakeFirstOrThrow();
    ada = (await user('ada@example.com')).id;
    grace = (await user('grace@example.com')).id;
  });

  describe('KyselySavedFilters', () => {
    it('saves and reads back every filter, and a user with none reads null', async () => {
      expect(await filters.find(ada)).toBeNull();
      expect(await filters.save(ada, FILTERS, T0)).toEqual({
        filters: FILTERS,
        createdAt: T0,
        updatedAt: T0,
      });
      expect(await filters.find(ada)).toEqual({ filters: FILTERS, createdAt: T0, updatedAt: T0 });
      expect(await filters.find(grace)).toBeNull();
    });

    it('saving again replaces the filters, keeps the first save time, and touches no other user', async () => {
      await filters.save(ada, FILTERS, T0);
      await filters.save(grace, { ...FILTERS, roles: ['data'] }, T0);
      const again = { ...FILTERS, roles: ['mobile' as const], postedWithinDays: null };
      expect(await filters.save(ada, again, T1)).toEqual({
        filters: again,
        createdAt: T0,
        updatedAt: T1,
      });
      expect((await filters.find(grace))!.filters.roles).toEqual(['data']);
    });

    it('an id that is not a uuid, or no such user, finds nothing', async () => {
      expect(await filters.find('not-a-uuid')).toBeNull();
      expect(await filters.find(NO_SUCH_USER)).toBeNull();
    });
  });

  describe('KyselyHiddenJobs', () => {
    it('hides a job with its reason and note, lists it with its title and company, and gives its id', async () => {
      expect(
        await hidden.hide(ada, calder, { reason: 'wrong_level', note: 'Too senior' }, T0),
      ).toBe(true);
      expect(await hidden.list(ada)).toEqual([
        {
          jobId: calder,
          title: expect.any(String),
          company: expect.any(String),
          reason: 'wrong_level',
          note: 'Too senior',
          hiddenAt: T0,
        },
      ]);
      expect(await hidden.jobIds(ada)).toEqual([calder]);
      expect(await hidden.jobIds(grace)).toEqual([]);
      expect(await hidden.list(grace)).toEqual([]);
    });

    it('lists the newest first', async () => {
      await hidden.hide(ada, calder, { reason: 'company', note: null }, T0);
      await hidden.hide(ada, surfshark, { reason: 'company', note: null }, T1);
      expect((await hidden.list(ada)).map((j) => j.jobId)).toEqual([surfshark, calder]);
    });

    it('hiding again changes the reason and note and keeps when it was first hidden', async () => {
      await hidden.hide(ada, calder, { reason: 'wrong_level', note: 'Too senior' }, T0);
      expect(await hidden.hide(ada, calder, { reason: 'other', note: null }, T1)).toBe(true);
      expect(await hidden.list(ada)).toMatchObject([
        { jobId: calder, reason: 'other', note: null, hiddenAt: T0 },
      ]);
    });

    it('a job that does not exist is not hidden', async () => {
      expect(await hidden.hide(ada, '999999999', { reason: 'other', note: null }, T0)).toBe(false);
      expect(await hidden.jobIds(ada)).toEqual([]);
    });

    it("undo removes only the user's own row: another user's undo of the same job finds nothing", async () => {
      await hidden.hide(ada, calder, { reason: 'company', note: null }, T0);
      expect(await hidden.unhide(grace, calder)).toBe(false);
      expect(await hidden.jobIds(ada)).toEqual([calder]);
      expect(await hidden.unhide(ada, calder)).toBe(true);
      expect(await hidden.unhide(ada, calder)).toBe(false);
      expect(await hidden.jobIds(ada)).toEqual([]);
    });

    it('two users hiding one job each keep their own reason', async () => {
      await hidden.hide(ada, calder, { reason: 'company', note: null }, T0);
      await hidden.hide(grace, calder, { reason: 'wrong_place', note: 'On-site only' }, T1);
      expect((await hidden.list(ada))[0]!.reason).toBe('company');
      expect((await hidden.list(grace))[0]).toMatchObject({
        reason: 'wrong_place',
        note: 'On-site only',
      });
    });

    it('an id that is not a uuid finds nothing and hides nothing', async () => {
      expect(await hidden.hide('not-a-uuid', calder, { reason: 'other', note: null }, T0)).toBe(
        false,
      );
      expect(await hidden.unhide('not-a-uuid', calder)).toBe(false);
      expect(await hidden.jobIds('not-a-uuid')).toEqual([]);
      expect(await hidden.list('not-a-uuid')).toEqual([]);
    });
  });
});
