/**
 * Kysely refuses to run a migration whose name sorts before one the database already ran, and
 * refuses to start when a migration it ran is gone. Branches are given numbers in parallel, so a
 * branch's 0004 can reach main after another branch's 0005: every deploy after that fails.
 * This compares a branch's migration files with main's, before merging. No imports, so
 * `scripts/check-migration-order.mjs` can load it with plain Node.
 */

const FILE = /^(\d{4})_([a-z0-9_]+)\.(?:up|down)\.sql$/;

/** The migrations named by a folder's files, `NNNN_name`, sorted. Other files are left out. */
function migrations(files: readonly string[]): string[] {
  const keys = new Set<string>();
  for (const file of files) {
    const m = FILE.exec(file);
    if (m) keys.add(`${m[1]}_${m[2]}`);
  }
  return [...keys].sort();
}

const numberOf = (key: string): number => Number(key.slice(0, 4));

/**
 * What is wrong with the branch's migration files compared with main's, one sentence each; empty
 * when the branch can merge. `mainFiles` and `branchFiles` are file names in the migrations folder.
 */
export function migrationOrderProblems(
  mainFiles: readonly string[],
  branchFiles: readonly string[],
): string[] {
  const onMain = migrations(mainFiles);
  const onBranch = migrations(branchFiles);
  const problems: string[] = [];

  for (const key of onMain) {
    if (!onBranch.includes(key))
      problems.push(
        `${key} is on main but not on this branch: merge main in, and never rename or delete a migration that is on main (a database that ran it stops migrating).`,
      );
  }

  const last = onMain.at(-1);
  if (last) {
    const next = String(numberOf(last) + 1).padStart(4, '0');
    for (const key of onBranch) {
      if (!onMain.includes(key) && numberOf(key) <= numberOf(last))
        problems.push(
          `${key} is new on this branch but main already has ${last}: renumber it ${next} or later, or Kysely will refuse it on every database that ran ${last}.`,
        );
    }
  }
  return problems;
}
