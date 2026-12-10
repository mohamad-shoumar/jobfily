import type { Database } from '../../../database/database.js';
import { userScoped } from '../../../database/user-scope.js';
import { isUuid } from '../../identity/infrastructure/uuid.js';
import type { ProfileStore } from '../application/ports/profiles.js';
import type { ProfileField } from '../domain/fields.js';
import { emptyProfile, type StoredProfile } from '../domain/profile.js';

const COLUMNS = [
  'field',
  'answers',
  'onboarded_at',
  'field_notify_at',
  'created_at',
  'updated_at',
] as const;

interface Row {
  field: ProfileField | null;
  answers: Record<string, unknown>;
  onboarded_at: Date | null;
  field_notify_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const stored = (r: Row): StoredProfile => ({
  field: r.field,
  answers: r.answers,
  onboardedAt: r.onboarded_at,
  fieldNotifyAt: r.field_notify_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** A user's one profile (data rule 7): every query runs through the user-scope guard. */
export class KyselyProfiles implements ProfileStore {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = userScoped(db);
  }

  async find(userId: string): Promise<StoredProfile | null> {
    if (!isUuid(userId)) return null;
    const row = await this.db
      .selectFrom('profiles')
      .select(COLUMNS)
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return row ? stored(row) : null;
  }

  /**
   * In one transaction: makes the row when there is none (an empty profile, created at `at`), holds
   * it (for update), and writes what `update` makes of it. A second change waits for the first, so
   * it reads the first's groups and keeps them. When `update` throws, the transaction rolls back.
   */
  async change(
    userId: string,
    at: Date,
    update: (current: StoredProfile) => StoredProfile,
  ): Promise<StoredProfile> {
    if (!isUuid(userId)) throw new Error('not a user id');
    return this.db.transaction().execute(async (trx) => {
      const empty = emptyProfile(at);
      await trx
        .insertInto('profiles')
        .values({
          user_id: userId,
          answers: JSON.stringify(empty.answers),
          created_at: empty.createdAt,
          updated_at: empty.updatedAt,
        })
        .onConflict((oc) => oc.column('user_id').doNothing())
        .execute();
      const current = await trx
        .selectFrom('profiles')
        .select(COLUMNS)
        .where('user_id', '=', userId)
        .forUpdate()
        .executeTakeFirstOrThrow();
      const next = update(stored(current));
      const row = await trx
        .updateTable('profiles')
        .set({
          field: next.field,
          answers: JSON.stringify(next.answers),
          onboarded_at: next.onboardedAt,
          field_notify_at: next.fieldNotifyAt,
          updated_at: next.updatedAt,
        })
        .where('user_id', '=', userId)
        .returning(COLUMNS)
        .executeTakeFirstOrThrow();
      return stored(row);
    });
  }
}
