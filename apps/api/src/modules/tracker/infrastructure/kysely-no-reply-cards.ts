import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type { NoReplyCards } from '../application/close-no-reply.js';

/**
 * The daily close of cards with no reply, on the plain database handle. It works across every user,
 * choosing cards only by their stage and when it last changed, and gives back a count, never a row:
 * the fourth documented exception to data rule 7, next to the daily clean-up of expired rows.
 */
export class KyselyNoReplyCards implements NoReplyCards {
  constructor(private readonly db: Database) {}

  async closeBatch(cutoff: Date, at: Date, limit: number): Promise<number> {
    // `for update` waits for a move in progress and then reads the card again, so a card the user
    // has just moved is left alone.
    const result = await sql`
      update applications a
      set stage = 'closed', closed_reason = 'no_reply', stage_changed_at = ${at}
      from (
        select user_id, job_id from applications
        where stage = 'applied' and stage_changed_at <= ${cutoff}
        order by stage_changed_at, user_id, job_id
        limit ${limit}
        for update) quiet
      where a.user_id = quiet.user_id and a.job_id = quiet.job_id`.execute(this.db);
    return Number(result.numAffectedRows ?? 0);
  }
}
