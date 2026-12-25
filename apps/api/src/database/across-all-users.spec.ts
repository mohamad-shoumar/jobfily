import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Every source file under src/, tests left out. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [path] : [];
  });
}

describe('acrossAllUsers: the one named way to count per-user rows across users (data rule 7)', () => {
  it('only the owner stats counts use it, so no other code reads every user’s rows through it', () => {
    const users = sourceFiles(src)
      .filter((file) => /\bacrossAllUsers\b/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(src, file))
      .sort();
    expect(users).toEqual([
      'database/user-scope.ts',
      'modules/stats/infrastructure/kysely-site-counts.ts',
    ]);
  });
});
