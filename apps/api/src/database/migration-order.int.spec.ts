import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(
  new URL('../../../../scripts/check-migration-order.mjs', import.meta.url),
);
const MIGRATIONS = 'apps/api/src/database/migrations';

/** git with no user or system config, so a signing hook or alias on this machine can't change the result. */
const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

function git(repo: string, ...args: string[]): void {
  const run = spawnSync('git', args, { cwd: repo, env, encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`git ${args.join(' ')}: ${run.stderr}`);
}

function addMigrations(repo: string, ...keys: string[]): void {
  for (const key of keys) {
    writeFileSync(join(repo, MIGRATIONS, `${key}.up.sql`), 'select 1;\n');
    writeFileSync(join(repo, MIGRATIONS, `${key}.down.sql`), 'select 1;\n');
  }
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', keys.join(' '));
}

function check(repo: string, base: string) {
  return spawnSync(process.execPath, [SCRIPT, base], { cwd: repo, env, encoding: 'utf8' });
}

describe('scripts/check-migration-order.mjs in a real git repo', () => {
  let repo: string;
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  function repoWithMain(): string {
    repo = mkdtempSync(join(tmpdir(), 'jobfily-migration-order-'));
    mkdirSync(join(repo, MIGRATIONS), { recursive: true });
    git(repo, 'init', '-q', '-b', 'main');
    addMigrations(repo, '0001_app_meta', '0002_catalog', '0003_board_region');
    git(repo, 'switch', '-q', '-c', 'feature');
    return repo;
  }

  it('exits 0 when the branch adds a migration above every one on main', () => {
    addMigrations(repoWithMain(), '0004_tracker');
    const run = check(repo, 'main');
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
  });

  it('exits 1, naming the migrations, when main took the number first', () => {
    addMigrations(repoWithMain(), '0004_tracker');
    git(repo, 'switch', '-q', 'main');
    addMigrations(repo, '0004_profile');
    git(repo, 'switch', '-q', 'feature');

    const run = check(repo, 'main');
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('0004_tracker');
    expect(run.stderr).toContain('0004_profile');
  });

  it('exits 2, not 0, when the base branch is not there to compare with', () => {
    addMigrations(repoWithMain(), '0004_tracker');
    const run = check(repo, 'origin/main');
    expect(run.status).toBe(2);
    expect(run.stderr).toContain('origin/main');
  });
});
