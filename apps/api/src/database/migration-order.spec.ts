import { describe, expect, it } from 'vitest';
import { migrationOrderProblems } from './migration-order.js';

/** Both files of each migration, as they sit in the migrations folder. */
const files = (...keys: string[]): string[] =>
  keys.flatMap((key) => [`${key}.up.sql`, `${key}.down.sql`]);

// The three migrations main has today.
const MAIN = ['0001_app_meta', '0002_catalog', '0003_board_region'];

describe('migration order against main (Kysely refuses a migration older than one already run)', () => {
  it('a branch whose new migration is numbered above every migration on main passes', () => {
    expect(migrationOrderProblems(files(...MAIN), files(...MAIN, '0004_tracker'))).toEqual([]);
  });

  it('a branch with no new migration passes', () => {
    expect(migrationOrderProblems(files(...MAIN), files(...MAIN))).toEqual([]);
  });

  it('a branch given 0004 while another branch already merged 0005 fails, naming both and the number to use', () => {
    const main = files(...MAIN, '0005_profile');
    const branch = files(...MAIN, '0004_tracker', '0005_profile');
    const problems = migrationOrderProblems(main, branch);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('0004_tracker');
    expect(problems[0]).toContain('0005_profile');
    expect(problems[0]).toContain('0006');
  });

  it('two branches that took the same number: the second to merge fails', () => {
    const main = files(...MAIN, '0004_profile');
    const branch = files(...MAIN, '0004_profile', '0004_tracker');
    expect(migrationOrderProblems(main, branch)).toEqual([expect.stringContaining('0004_tracker')]);
  });

  it('renaming or deleting a migration that is on main fails, since a database that ran it can no longer find it', () => {
    const renamed = files('0001_app_meta', '0002_catalog', '0003_board_regions');
    const problems = migrationOrderProblems(files(...MAIN), renamed);
    expect(problems).toEqual(
      expect.arrayContaining([
        expect.stringContaining('0003_board_region is on main'),
        expect.stringContaining('0003_board_regions'),
      ]),
    );

    const deleted = files('0001_app_meta', '0002_catalog');
    expect(migrationOrderProblems(files(...MAIN), deleted)).toEqual([
      expect.stringContaining('0003_board_region is on main'),
    ]);
  });

  it('a new migration with only its up file still counts, so the order check does not wait for the pair check', () => {
    expect(migrationOrderProblems(files(...MAIN), [...files(...MAIN), '0002_late.up.sql'])).toEqual(
      [expect.stringContaining('0002_late')],
    );
  });

  it('files that are not migrations are ignored', () => {
    expect(migrationOrderProblems(files(...MAIN), [...files(...MAIN), 'README.md'])).toEqual([]);
  });
});
