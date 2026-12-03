import type { Database } from '../../../database/database.js';
import type { BoardRepository, BoardToFetch } from '../application/ports/catalog-store.js';

export class KyselyBoards implements BoardRepository {
  constructor(private readonly db: Database) {}

  async get(boardId: string): Promise<BoardToFetch | null> {
    const row = await this.db
      .selectFrom('boards')
      .innerJoin('companies', 'companies.id', 'boards.company_id')
      .select([
        'boards.id',
        'boards.ats',
        'boards.slug',
        'boards.region',
        'companies.id as companyId',
        'companies.name as companyName',
      ])
      .where('boards.id', '=', boardId)
      .executeTakeFirst();
    return row ?? null;
  }

  async activeIds(): Promise<string[]> {
    const rows = await this.db
      .selectFrom('boards')
      .select('id')
      .where('state', '=', 'active')
      .orderBy('last_fetched_at', (ob) => ob.asc().nullsFirst())
      .orderBy('id')
      .execute();
    return rows.map((r) => r.id);
  }

  async lockForFetch(boardId: string): Promise<void> {
    await this.db.selectFrom('boards').select('id').where('id', '=', boardId).forUpdate().execute();
  }

  async markFetched(boardId: string, at: Date): Promise<void> {
    await this.db
      .updateTable('boards')
      .set({ last_fetched_at: at })
      .where('id', '=', boardId)
      .execute();
  }
}
