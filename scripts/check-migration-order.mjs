// Checks that this branch's new migrations are numbered above every migration on the base branch,
// and that none of the base branch's migrations was renamed or deleted (see migration-order.ts).
// Usage, from anywhere in the repo: node scripts/check-migration-order.mjs [base-ref]   (default origin/main)
// Exit 0: fine. Exit 1: a migration is out of order (the reasons are printed). Exit 2: can't compare.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
// Node strips the types itself; migration-order.ts has no imports, so nothing else needs building.
import { migrationOrderProblems } from '../apps/api/src/database/migration-order.ts';

const MIGRATIONS = 'apps/api/src/database/migrations';
const base = process.argv[2] ?? 'origin/main';

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

let root;
let onBase;
try {
  root = git('rev-parse', '--show-toplevel').trim();
  git('rev-parse', '--verify', '--quiet', `${base}^{commit}`);
  onBase = git('ls-tree', '--name-only', `${base}:${MIGRATIONS}`).split('\n').filter(Boolean);
} catch {
  console.error(
    `check-migration-order: can't read ${MIGRATIONS} on ${base}. ` +
      `Fetch it first (git fetch --no-tags --depth=1 origin main) or pass another base ref.`,
  );
  process.exit(2);
}

const problems = migrationOrderProblems(onBase, readdirSync(join(root, MIGRATIONS)));
for (const problem of problems) console.error(problem);
process.exit(problems.length > 0 ? 1 : 0);
