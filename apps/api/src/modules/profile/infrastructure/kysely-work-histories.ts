import { sql } from 'kysely';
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

  async save(
    userId: string,
    history: StoredWorkHistory,
    basedOn?: Date | null,
  ): Promise<Date | 'changed'> {
    if (!isUuid(userId)) throw new Error('not a user id');
    const values = {
      work: JSON.stringify(history.work),
      education: JSON.stringify(history.education),
      updated_at: history.updatedAt,
    };
    const same = sql<boolean>`(work_histories.work, work_histories.education) is not distinct from
      (${values.work}::jsonb, ${values.education}::jsonb)`;
    // One statement reads the date and writes, so of two saves from one date the second finds another.
    const written = basedOn
      ? await this.db
          .updateTable('work_histories')
          .set(values)
          .where('user_id', '=', userId)
          .where('updated_at', '=', basedOn)
          .where(({ not }) => not(same))
          .returning('updated_at')
          .executeTakeFirst()
      : await this.db
          .insertInto('work_histories')
          .values({ user_id: userId, ...values })
          .onConflict((oc) => {
            const taken = oc.column('user_id');
            return basedOn === null
              ? taken.doNothing()
              : taken.doUpdateSet(values).where(({ not }) => not(same));
          })
          .returning('updated_at')
          .executeTakeFirst();
    if (written) return written.updated_at;
    const stored = await this.db
      .selectFrom('work_histories')
      .select(['updated_at', same.as('same')])
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return stored && (stored.same || basedOn === undefined) ? stored.updated_at : 'changed';
  }
}
