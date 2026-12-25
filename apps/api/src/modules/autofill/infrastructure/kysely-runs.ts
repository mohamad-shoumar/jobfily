import { FormQuestion } from '@jobfily/shared';
import type { Database } from '../../../database/database.js';
import { holdUser } from '../../../database/hold-user.js';
import { userScoped } from '../../../database/user-scope.js';
import { isUuid } from '../../identity/infrastructure/uuid.js';
import type { RunStore } from '../application/ports/runs.js';
import type { StoredRun } from '../domain/run.js';

/** Stored questions, read through the contract; one that no longer fits it is left out. */
const questionsOf = (saved: readonly unknown[]): FormQuestion[] =>
  saved.flatMap((value) => {
    const parsed = FormQuestion.safeParse(value);
    return parsed.success ? [parsed.data] : [];
  });

/** A user's runs (data rule 7): every query runs through the user-scope guard. Job ids come checked. */
export class KyselyRuns implements RunStore {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = userScoped(db);
  }

  async change(
    userId: string,
    jobId: string,
    update: (before: StoredRun | null) => StoredRun,
  ): Promise<StoredRun | null> {
    if (!isUuid(userId)) return null;
    return this.db.transaction().execute(async (trx) => {
      // The user's row first, as deleting the account holds it. Then the card, which must be there.
      if (!(await holdUser(trx, userId))) return null;
      const card = await trx
        .selectFrom('applications')
        .select('job_id')
        .where('user_id', '=', userId)
        .where('job_id', '=', jobId)
        .forNoKeyUpdate()
        .executeTakeFirst();
      if (!card) return null;
      const row = await trx
        .selectFrom('autofill_runs')
        .selectAll()
        .where('user_id', '=', userId)
        .where('job_id', '=', jobId)
        .executeTakeFirst();
      const run = update(
        row
          ? {
              state: row.state,
              failure: row.failure,
              filled: row.filled,
              total: row.total,
              needsYou: row.needs_you as string[],
              questions: questionsOf(row.questions),
              startedAt: row.started_at,
              updatedAt: row.updated_at,
            }
          : null,
      );
      await trx
        .insertInto('autofill_runs')
        .values({
          user_id: userId,
          job_id: jobId,
          state: run.state,
          failure: run.failure,
          filled: run.filled,
          total: run.total,
          needs_you: JSON.stringify(run.needsYou),
          questions: JSON.stringify(run.questions),
          started_at: run.startedAt,
          updated_at: run.updatedAt,
        })
        .onConflict((oc) =>
          oc.columns(['user_id', 'job_id']).doUpdateSet((eb) => ({
            state: eb.ref('excluded.state'),
            failure: eb.ref('excluded.failure'),
            filled: eb.ref('excluded.filled'),
            total: eb.ref('excluded.total'),
            needs_you: eb.ref('excluded.needs_you'),
            questions: eb.ref('excluded.questions'),
            started_at: eb.ref('excluded.started_at'),
            updated_at: eb.ref('excluded.updated_at'),
          })),
        )
        .execute();
      return run;
    });
  }

  async questions(userId: string, jobId: string): Promise<FormQuestion[]> {
    if (!isUuid(userId)) return [];
    const row = await this.db
      .selectFrom('autofill_runs')
      .select('questions')
      .where('user_id', '=', userId)
      .where('job_id', '=', jobId)
      .executeTakeFirst();
    return questionsOf(row?.questions ?? []);
  }
}
