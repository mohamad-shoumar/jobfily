import type { Database } from './database.js';

/**
 * Holds the user's row until the transaction ends, so the changes of one user that read one table
 * before writing another (a job hidden, or saved to the tracker) take turns. Writing the user's rows
 * elsewhere does not wait for it. False when there is no such user.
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
