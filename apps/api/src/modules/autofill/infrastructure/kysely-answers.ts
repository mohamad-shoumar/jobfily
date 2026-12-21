import type { Database } from '../../../database/database.js';
import { holdUser } from '../../../database/hold-user.js';
import { userScoped } from '../../../database/user-scope.js';
import { isUuid } from '../../identity/infrastructure/uuid.js';
import type {
  JobAnswerStore,
  SavedAnswerStore,
  SaveOutcome,
} from '../application/ports/answers.js';
import {
  type AnswerJob,
  type AnswerSource,
  type KeyedAnswer,
  planSave,
  type StoredAnswer,
} from '../domain/answers.js';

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

const SAVED_COLUMNS = [...COLUMNS, 'source_job_id', 'source_company'] as const;

interface SavedRow extends Row {
  source_job_id: string | null;
  source_company: string | null;
}

const storedWithSource = (r: SavedRow): StoredAnswer => ({
  ...stored(r),
  source:
    r.source_job_id !== null && r.source_company !== null
      ? { jobId: r.source_job_id, company: r.source_company }
      : null,
});
const sourceRow = (a: StoredAnswer) => ({
  source_job_id: a.source?.jobId ?? null,
  source_company: a.source?.company ?? null,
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

  async save(
    userId: string,
    answers: KeyedAnswer[],
    at: Date,
    max: number,
    source?: AnswerSource | null,
  ): Promise<SaveOutcome> {
    if (!isUuid(userId)) throw new Error('not a user id');
    return this.db.transaction().execute(async (trx) => {
      // The user's row is the lock: a second save waits here, then counts what the first one wrote.
      if (!(await holdUser(trx, userId))) throw new Error('no such user');
      const kept = await listSaved(trx, userId);
      const { write, saved, full } = planSave(kept, answers, max, at, source);
      if (write.length > 0)
        await trx
          .insertInto('saved_answers')
          .values(write.map((a) => ({ user_id: userId, ...row(a), ...sourceRow(a) })))
          .onConflict((oc) =>
            oc.columns(['user_id', 'question_key']).doUpdateSet((eb) => ({
              question: eb.ref('excluded.question'),
              answer: eb.ref('excluded.answer'),
              updated_at: eb.ref('excluded.updated_at'),
              source_job_id: eb.ref('excluded.source_job_id'),
              source_company: eb.ref('excluded.source_company'),
            })),
          )
          .execute();
      return { saved, full };
    });
  }

  async takeBack(
    userId: string,
    key: string,
    taken: { answer: string; sourceJobId: string },
    back: StoredAnswer | null,
  ): Promise<void> {
    if (!isUuid(userId)) return;
    await this.db.transaction().execute(async (trx) => {
      if (!(await holdUser(trx, userId))) return;
      const now = await trx
        .selectFrom('saved_answers')
        .select(['answer', 'source_job_id'])
        .where('user_id', '=', userId)
        .where('question_key', '=', key)
        .executeTakeFirst();
      if (now?.answer !== taken.answer || now.source_job_id !== taken.sourceJobId) return;
      if (back)
        await trx
          .updateTable('saved_answers')
          .set({ ...row(back), ...sourceRow(back) })
          .where('user_id', '=', userId)
          .where('question_key', '=', key)
          .execute();
      else
        await trx
          .deleteFrom('saved_answers')
          .where('user_id', '=', userId)
          .where('question_key', '=', key)
          .execute();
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
    .select(SAVED_COLUMNS)
    .where('user_id', '=', userId)
    .orderBy('question_key')
    .execute();
  return rows.map(storedWithSource);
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

  async listAll(userId: string): Promise<(StoredAnswer & { job: AnswerJob })[]> {
    if (!isUuid(userId)) return [];
    const rows = await this.db
      .selectFrom('application_answers as a')
      .innerJoin('jobs as j', 'j.id', 'a.job_id')
      .innerJoin('companies as c', 'c.id', 'j.company_id')
      .select(['a.question_key', 'a.question', 'a.answer', 'a.updated_at', 'a.job_id'])
      .select(['j.title', 'c.name as company'])
      .where('a.user_id', '=', userId)
      .orderBy('c.name')
      .orderBy('a.job_id')
      .orderBy('a.question_key')
      .execute();
    return rows.map((r) => ({
      ...stored(r),
      job: { id: r.job_id, title: r.title, company: r.company },
    }));
  }

  async delete(userId: string, jobId: string, key: string): Promise<boolean> {
    if (!isUuid(userId)) return false;
    const deleted = await this.db
      .deleteFrom('application_answers')
      .where('user_id', '=', userId)
      .where('job_id', '=', jobId)
      .where('question_key', '=', key)
      .returning('question_key')
      .executeTakeFirst();
    return deleted !== undefined;
  }

  async takeBack(
    userId: string,
    jobId: string,
    key: string,
    taken: string,
    back: StoredAnswer | null,
  ): Promise<void> {
    if (isUuid(userId)) await takeBackJobAnswer(this.db, { userId, jobId, key }, taken, back);
  }
}

/** The answer kept for one job, taken back (JobAnswerStore.takeBack). */
async function takeBackJobAnswer(
  db: Database,
  { userId, jobId, key }: { userId: string; jobId: string; key: string },
  taken: string,
  back: StoredAnswer | null,
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    if (!(await holdUser(trx, userId))) return;
    const now = await trx
      .selectFrom('application_answers')
      .select('answer')
      .where('user_id', '=', userId)
      .where('job_id', '=', jobId)
      .where('question_key', '=', key)
      .executeTakeFirst();
    if (now?.answer !== taken) return;
    if (back)
      await trx
        .updateTable('application_answers')
        .set(row(back))
        .where('user_id', '=', userId)
        .where('job_id', '=', jobId)
        .where('question_key', '=', key)
        .execute();
    else
      await trx
        .deleteFrom('application_answers')
        .where('user_id', '=', userId)
        .where('job_id', '=', jobId)
        .where('question_key', '=', key)
        .execute();
  });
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
