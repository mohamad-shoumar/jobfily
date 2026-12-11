import type { Database } from '../../../database/database.js';
import { userScoped } from '../../../database/user-scope.js';
import { isUuid } from '../../identity/infrastructure/uuid.js';
import type { StoredWorkHistory, WorkHistoryStore } from '../application/ports/work-histories.js';

/** A user's one work history (data rule 7): every query runs through the user-scope guard. */
export class KyselyWorkHistories implements WorkHistoryStore {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = userScoped(db);
  }

  async find(userId: string): Promise<StoredWorkHistory | null> {
    if (!isUuid(userId)) return null;
    const row = await this.db
      .selectFrom('work_histories')
      .select(['work', 'education', 'updated_at'])
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return row ? { work: row.work, education: row.education, updatedAt: row.updated_at } : null;
  }

  async save(userId: string, history: StoredWorkHistory): Promise<void> {
    if (!isUuid(userId)) throw new Error('not a user id');
    const values = {
      work: JSON.stringify(history.work),
      education: JSON.stringify(history.education),
      updated_at: history.updatedAt,
    };
    await this.db
      .insertInto('work_histories')
      .values({ user_id: userId, ...values })
      .onConflict((oc) => oc.column('user_id').doUpdateSet(values))
      .execute();
  }
}
