import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Kysely, sql } from 'kysely';
import { type Migration, type MigrationProvider, Migrator, NO_MIGRATIONS } from 'kysely/migration';

export const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'migrations');

const FILE = /^(\d{4})_([a-z0-9_]+)\.(up|down)\.sql$/;

export class MigrationFilesError extends Error {
  override name = 'MigrationFilesError';
}

/**
 * Plain SQL migrations: `NNNN_name.up.sql` and `NNNN_name.down.sql`.
 * Every up needs a down, and numbers are unique, checked before anything runs.
 */
export class SqlFileMigrationProvider implements MigrationProvider {
  constructor(private readonly dir: string) {}

  async getMigrations(): Promise<Record<string, Migration>> {
    const files = (await readdir(this.dir)).filter((f) => f.endsWith('.sql')).sort();
    const pairs = new Map<string, { number: string; up?: string; down?: string }>();
    for (const file of files) {
      const m = FILE.exec(file);
      if (!m)
        throw new MigrationFilesError(
          `${file}: name must be NNNN_name.up.sql or NNNN_name.down.sql`,
        );
      const [, number, name, direction] = m as unknown as [string, string, string, 'up' | 'down'];
      const key = `${number}_${name}`;
      const pair = pairs.get(key) ?? { number };
      pair[direction] = join(this.dir, file);
      pairs.set(key, pair);
    }

    const seen = new Map<string, string>();
    for (const [key, pair] of pairs) {
      if (!pair.up) throw new MigrationFilesError(`${key}: has a down file but no up file`);
      if (!pair.down)
        throw new MigrationFilesError(`${key}: has no down file; every migration must be undoable`);
      const other = seen.get(pair.number);
      if (other) throw new MigrationFilesError(`${pair.number}: used by both ${other} and ${key}`);
      seen.set(pair.number, key);
    }

    const migrations: Record<string, Migration> = {};
    for (const [key, pair] of pairs) {
      const up = await readFile(pair.up!, 'utf8');
      const down = await readFile(pair.down!, 'utf8');
      migrations[key] = {
        up: async (db) => void (await sql.raw(up).execute(db)),
        down: async (db) => void (await sql.raw(down).execute(db)),
      };
    }
    return migrations;
  }
}

// Migrations run raw SQL, so they don't need the table types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = Kysely<any>;

function migrator(db: AnyDb, dir: string): Migrator {
  // Postgres runs DDL inside a transaction, so Kysely runs the whole batch in one:
  // a failure halfway leaves the schema exactly as it was.
  return new Migrator({ db, provider: new SqlFileMigrationProvider(dir) });
}

function raise(error: unknown): never {
  throw error instanceof Error ? error : new Error(String(error));
}

export async function migrateToLatest(db: AnyDb, dir = MIGRATIONS_DIR): Promise<void> {
  const { error } = await migrator(db, dir).migrateToLatest();
  if (error) raise(error);
}

export async function migrateDown(
  db: AnyDb,
  options: { all?: boolean } = {},
  dir = MIGRATIONS_DIR,
): Promise<void> {
  const m = migrator(db, dir);
  const { error } = options.all ? await m.migrateTo(NO_MIGRATIONS) : await m.migrateDown();
  if (error) raise(error);
}
