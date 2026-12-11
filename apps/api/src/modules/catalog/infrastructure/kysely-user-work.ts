import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type { UserWork } from '../application/ports/user-work.js';

/**
 * Moves users' cards and "not for me" marks from job to job, on the fetch's own transaction. It works
 * across every user, choosing rows only by their job, and gives nothing back: the fifth documented
 * exception to data rule 7.
 */
export class KyselyUserWork implements UserWork {
  constructor(private readonly db: Database) {}

  async carry(from: string, to: string): Promise<void> {
    const { rows: users } = await sql<{ id: string }>`
      select id from users
      where id in (select user_id from applications where job_id = ${from}
                   union all select user_id from hidden_jobs where job_id = ${from})
      order by id for no key update`.execute(this.db);
    if (users.length === 0) return;
    // Held as saving and hiding hold them (hold-user.ts), and read again after: what they were doing
    // with these jobs is done. Their cards too, for a move or a report in progress.
    await sql`select 1 from applications where job_id = ${from} order by user_id for update`.execute(
      this.db,
    );
    const { rows: free } = await sql<{ id: string }>`
      select u.id from unnest(${users.map((u) => u.id)}::uuid[]) as u(id)
      where not exists (select 1 from applications a where a.user_id = u.id and a.job_id = ${to})
        and not exists (select 1 from hidden_jobs h where h.user_id = u.id and h.job_id = ${to})`.execute(
      this.db,
    );
    const ids = free.map((u) => u.id);
    const theirs = sql`job_id = ${from} and user_id = any(${ids}::uuid[])`;
    // A copy of the whole row, whatever its columns, so that its answers and run have a card to go to.
    await sql`
      insert into applications
      select card.* from applications a
      cross join lateral
        jsonb_populate_record(a, jsonb_build_object('job_id', ${to}::bigint)) as card
      where a.job_id = ${from} and a.user_id = any(${ids}::uuid[])`.execute(this.db);
    for (const table of ['application_answers', 'autofill_runs', 'hidden_jobs'])
      await sql`update ${sql.table(table)} set job_id = ${to} where ${theirs}`.execute(this.db);
    await sql`delete from applications where ${theirs}`.execute(this.db);
  }
}
