import type { Database } from '../../../database/database.js';
import { holdUser } from '../../../database/hold-user.js';
import { userScoped } from '../../../database/user-scope.js';
import { isUuid } from '../../identity/infrastructure/uuid.js';
import type {
  JobAnswerStore,
  SavedAnswerStore,
  SaveOutcome,
} from '../application/ports/answers.js';
import { type KeyedAnswer, planSave, type StoredAnswer } from '../domain/answers.js';

const COLUMNS = ['question_key', 'question', 'answer', 'updated_at'] as const;

interface Row {
  question_key: string;
  question: string;
  answer: string;
  updated_at: Date;
}

const stored = (r: Row): StoredAnswer => ({
  key: r.question_key,
  question: r.question,
  answer: r.answer,
  updatedAt: r.updated_at,
});
const row = (a: StoredAnswer): Row => ({
  question_key: a.key,
  question: a.question,
  answer: a.answer,
  updated_at: a.updatedAt,
});

/** A user's answers for all jobs (data rule 7): every query runs through the user-scope guard. */
export class KyselySavedAnswers implements SavedAnswerStore {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = userScoped(db);
  }

  async list(userId: string): Promise<StoredAnswer[]> {
    return isUuid(userId) ? listSaved(this.db, userId) : [];
  }

  async save(userId: string, answers: KeyedAnswer[], at: Date, max: number): Promise<SaveOutcome> {
    if (!isUuid(userId)) throw new Error('not a user id');
    return this.db.transaction().execute(async (trx) => {
      // The user's row is the lock: a second save waits here, then counts what the first one wrote.
      if (!(await holdUser(trx, userId))) throw new Error('no such user');
      const { write, saved, full } = planSave(await listSaved(trx, userId), answers, max, at);
      if (write.length > 0)
        await trx
          .insertInto('saved_answers')
          .values(write.map((a) => ({ user_id: userId, ...row(a) })))
          .onConflict((oc) =>
            oc.columns(['user_id', 'question_key']).doUpdateSet((eb) => ({
              question: eb.ref('excluded.question'),
              answer: eb.ref('excluded.answer'),
              updated_at: eb.ref('excluded.updated_at'),
            })),
          )
          .execute();
      return { saved, full };
    });
  }

  async delete(userId: string, key: string): Promise<boolean> {
    if (!isUuid(userId)) return false;
    const deleted = await this.db
      .deleteFrom('saved_answers')
      .where('user_id', '=', userId)
      .where('question_key', '=', key)
      .returning('question_key')
      .executeTakeFirst();
    return deleted !== undefined;
  }
}

async function listSaved(db: Database, userId: string): Promise<StoredAnswer[]> {
  const rows = await db
    .selectFrom('saved_answers')
    .select(COLUMNS)
    .where('user_id', '=', userId)
    .orderBy('question_key')
    .execute();
  return rows.map(stored);
}

/** The answers of one job, kept with its card (data rule 7). Job ids come checked (jobIdOf). */
export class KyselyJobAnswers implements JobAnswerStore {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = userScoped(db);
  }

  async list(userId: string, jobId: string): Promise<StoredAnswer[]> {
    return isUuid(userId) ? listOfJob(this.db, userId, jobId) : [];
  }

  async save(
    userId: string,
    jobId: string,
    answers: KeyedAnswer[],
    at: Date,
    max: number,
  ): Promise<SaveOutcome | null> {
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
      const kept = await listOfJob(trx, userId, jobId);
      const { write, saved, full } = planSave(kept, answers, max, at);
      if (write.length > 0)
        await trx
          .insertInto('application_answers')
          .values(write.map((a) => ({ user_id: userId, job_id: jobId, ...row(a) })))
          .onConflict((oc) =>
            oc.columns(['user_id', 'job_id', 'question_key']).doUpdateSet((eb) => ({
              question: eb.ref('excluded.question'),
              answer: eb.ref('excluded.answer'),
              updated_at: eb.ref('excluded.updated_at'),
            })),
          )
          .execute();
      return { saved, full };
    });
  }
}

async function listOfJob(db: Database, userId: string, jobId: string): Promise<StoredAnswer[]> {
  const rows = await db
    .selectFrom('application_answers')
    .select(COLUMNS)
    .where('user_id', '=', userId)
    .where('job_id', '=', jobId)
    .orderBy('question_key')
    .execute();
  return rows.map(stored);
}
