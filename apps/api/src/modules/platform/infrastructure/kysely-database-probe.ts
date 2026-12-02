import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type { DatabaseProbe } from '../application/check-health.js';

export class KyselyDatabaseProbe implements DatabaseProbe {
  constructor(private readonly db: Database) {}

  async isUp(): Promise<boolean> {
    try {
      await sql`select 1`.execute(this.db);
      return true;
    } catch {
      return false;
    }
  }
}
