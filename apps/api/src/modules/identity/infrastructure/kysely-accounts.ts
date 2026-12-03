import type { Database } from '../../../database/database.js';
import { userScoped } from '../../../database/user-scope.js';
import type { Account, Accounts } from '../application/ports/accounts.js';
import { sha256 } from '../domain/secrets.js';
import { isUuid } from './uuid.js';

/** A user's own account row (data rule 7): every query runs through the user-scope guard. */
export class KyselyAccounts implements Accounts {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = userScoped(db);
  }

  async find(userId: string): Promise<Account | null> {
    if (!isUuid(userId)) return null;
    const row = await this.db
      .selectFrom('users')
      .select(['id', 'email', 'created_at'])
      .where('id', '=', userId)
      .executeTakeFirst();
    return row ? { id: row.id, email: row.email, createdAt: row.created_at } : null;
  }

  async delete(userId: string): Promise<boolean> {
    if (!isUuid(userId)) return false;
    return this.db.transaction().execute(async (trx) => {
      // Identities and sessions go with the user (on delete cascade, data rule 1).
      const user = await trx
        .deleteFrom('users')
        .where('id', '=', userId)
        .returning('email')
        .executeTakeFirst();
      if (!user) return false;
      // Rows keyed by the email, not the user: an unused link would sign the address up again.
      await trx.deleteFrom('email_sign_in_tokens').where('email', '=', user.email).execute();
      await trx
        .deleteFrom('sign_in_rate_limits')
        .where('scope', '=', 'email')
        .where('key_hash', '=', sha256(user.email))
        .execute();
      return true;
    });
  }
}
