import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type { BoardImportStore, BoardToAdd } from '../application/ports/board-import.js';

/** Boards written per statement. */
const BATCH = 500;

/** One lock for every board load, so two at once cannot make one company twice. */
const LOCK_KEY = 'catalog.boards-import';

export class KyselyBoardImport implements BoardImportStore {
  constructor(private readonly db: Database) {}

  async addMissing(boards: BoardToAdd[]): Promise<number> {
    return this.db.transaction().execute(async (trx) => {
      await sql`select pg_advisory_xact_lock(hashtext(${LOCK_KEY}))`.execute(trx);
      let added = 0;
      for (let start = 0; start < boards.length; start += BATCH) {
        const batch = boards.slice(start, start + BATCH);
        const stored = await trx
          .selectFrom('boards')
          .select(['ats', 'slug'])
          .where((eb) =>
            eb.or(batch.map((b) => eb.and([eb('ats', '=', b.ats), eb('slug', '=', b.slug)]))),
          )
          .execute();
        const known = new Set(stored.map((b) => `${b.ats}/${b.slug}`));
        const fresh = batch.filter((b) => !known.has(`${b.ats}/${b.slug}`));
        if (fresh.length === 0) continue;

        const names = [...new Set(fresh.map((b) => b.company))];
        const companies = new Map<string, string>();
        const existing = await trx
          .selectFrom('companies')
          .select(['name', sql<string>`min(id)::text`.as('id')])
          .where('name', 'in', names)
          .groupBy('name')
          .execute();
        for (const c of existing) companies.set(c.name, c.id);
        const missing = names.filter((n) => !companies.has(n));
        if (missing.length > 0) {
          const made = await trx
            .insertInto('companies')
            .values(missing.map((name) => ({ name })))
            .returning(['id', 'name'])
            .execute();
          for (const c of made) companies.set(c.name, c.id);
        }

        const inserted = await trx
          .insertInto('boards')
          .values(
            fresh.map((b) => ({
              company_id: companies.get(b.company)!,
              ats: b.ats,
              slug: b.slug,
              region: b.region,
              state: 'active' as const,
            })),
          )
          .onConflict((oc) => oc.columns(['ats', 'slug']).doNothing())
          .returning('id')
          .execute();
        added += inserted.length;
      }
      return added;
    });
  }
}
