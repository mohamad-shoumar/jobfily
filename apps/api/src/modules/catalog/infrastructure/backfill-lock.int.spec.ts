import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { holdBackfill } from './backfill-lock.js';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => t?.destroy());

it('one backfill at a time on a database: a second is refused until the first ends', async () => {
  const first = await holdBackfill(t.url, () => {});
  await expect(holdBackfill(t.url, () => {})).rejects.toThrow('another backfill');
  await first();
  await (
    await holdBackfill(t.url, () => {})
  )();
});
