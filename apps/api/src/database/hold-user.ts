import type { Database } from './database.js';

/**
 * Holds the user's row until the transaction ends, so the changes of one user that read one table
 * before writing another (a job hidden, or saved to the tracker) take turns. Writing the user's rows
 * elsewhere does not wait for it. A transaction that also locks one of the user's rows calls this
 * first: deleting the account locks in that order, and the other order is a deadlock. False when there
 * is no such user.
 */
export async function holdUser(trx: Database, userId: string): Promise<boolean> {
  const row = await trx
    .selectFrom('users')
    .select('id')
    .where('id', '=', userId)
    .forNoKeyUpdate()
    .executeTakeFirst();
  return row !== undefined;
}
