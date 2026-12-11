import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import { holdUser } from '../../../database/hold-user.js';
import { userScoped } from '../../../database/user-scope.js';
import { isUuid } from '../../identity/infrastructure/uuid.js';
import type {
  ApplicationStore,
  StoredApplication,
} from '../application/ports/application-store.js';
import type { AutofillRun } from '../domain/autofill-run.js';
import { type Card, newCard } from '../domain/card.js';
import type { Stage } from '../domain/vocabulary.js';

const CARD = [
  'stage',
  'closed_reason',
  'saved_at',
  'applied_at',
  'applied_how',
  'stage_changed_at',
] as const;

/** A card as its columns: what an insert or a move writes. */
const columns = (card: Card) => ({
  stage: card.stage,
  closed_reason: card.closedReason,
  saved_at: card.savedAt,
  applied_at: card.appliedAt,
  applied_how: card.appliedHow,
  stage_changed_at: card.stageChangedAt,
});

const cardOf = (r: ReturnType<typeof columns>): Card => ({
  stage: r.stage,
  closedReason: r.closed_reason,
  savedAt: r.saved_at,
  appliedAt: r.applied_at,
  appliedHow: r.applied_how,
  stageChangedAt: r.stage_changed_at,
});

/**
 * A user's tracker (data rule 7): every query runs through the user-scope guard. Job ids come
 * checked from the use cases (`jobIdOf`).
 */
export class KyselyApplications implements ApplicationStore {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = userScoped(db);
  }

  /** Holds the user's row, as hiding a job does (KyselyHiddenJobs.hide), so the two take turns. */
  async save(userId: string, jobId: string, at: Date): Promise<'saved' | 'hidden' | 'not_found'> {
    if (!isUuid(userId)) return 'not_found';
    return this.db.transaction().execute(async (trx) => {
      if (!(await holdUser(trx, userId))) return 'not_found';
      const job = await trx
        .selectFrom('jobs')
        .select('id')
        .where('id', '=', jobId)
        .executeTakeFirst();
      if (!job) return 'not_found';
      const card = await trx
        .selectFrom('applications')
        .select('job_id')
        .where('user_id', '=', userId)
        .where('job_id', '=', jobId)
        .executeTakeFirst();
      if (card) return 'saved';
      const hidden = await trx
        .selectFrom('hidden_jobs')
        .select('job_id')
        .where('user_id', '=', userId)
        .where('job_id', '=', jobId)
        .executeTakeFirst();
      if (hidden) return 'hidden';
      await trx
        .insertInto('applications')
        .values({ user_id: userId, job_id: jobId, ...columns(newCard(at)) })
        .execute();
      return 'saved';
    });
  }

  async change(
    userId: string,
    jobId: string,
    update: (current: Card) => Card | null,
  ): Promise<boolean> {
    if (!isUuid(userId)) return false;
    return this.db.transaction().execute(async (trx) => {
      const row = await trx
        .selectFrom('applications')
        .select(CARD)
        .where('user_id', '=', userId)
        .where('job_id', '=', jobId)
        .forUpdate()
        .executeTakeFirst();
      if (!row) return false;
      const next = update(cardOf(row));
      if (next)
        await trx
          .updateTable('applications')
          .set(columns(next))
          .where('user_id', '=', userId)
          .where('job_id', '=', jobId)
          .execute();
      return true;
    });
  }

  async remove(userId: string, jobId: string, onlyIn?: Stage): Promise<boolean> {
    if (!isUuid(userId)) return false;
    // Its answers and its Autofill run go with it (on delete cascade).
    const row = await this.db
      .deleteFrom('applications')
      .where('user_id', '=', userId)
      .where('job_id', '=', jobId)
      .$if(onlyIn !== undefined, (q) => q.where('stage', '=', onlyIn!))
      .returning('job_id')
      .executeTakeFirst();
    return row !== undefined;
  }

  async find(userId: string, jobId: string): Promise<StoredApplication | null> {
    return (await this.read(userId, jobId))[0] ?? null;
  }

  list(userId: string): Promise<StoredApplication[]> {
    return this.read(userId);
  }

  async stagesOf(userId: string, jobIds: string[]): Promise<Map<string, Stage>> {
    if (!isUuid(userId) || jobIds.length === 0) return new Map();
    const rows = await this.db
      .selectFrom('applications')
      .select(['job_id', 'stage'])
      .where('user_id', '=', userId)
      .where('job_id', 'in', jobIds)
      .execute();
    return new Map(rows.map((r) => [r.job_id, r.stage]));
  }

  /** The user's cards, or the one for a job: the cards, their runs and their answers, a query each. */
  private async read(userId: string, jobId?: string): Promise<StoredApplication[]> {
    if (!isUuid(userId)) return [];
    const cards = await this.db
      .selectFrom('applications as a')
      .innerJoin('jobs as j', 'j.id', 'a.job_id')
      .innerJoin('companies as c', 'c.id', 'j.company_id')
      .leftJoinLateral(
        // The lead posting's link, in the shortlist's order (KyselyJobDetails).
        (eb) =>
          eb
            .selectFrom('postings as p')
            .leftJoin('posting_tags as t', 't.posting_id', 'p.id')
            .select('p.url')
            .whereRef('p.job_id', '=', 'j.id')
            .where('p.closed_at', 'is', null)
            .where('p.verdict', '=', 'developer')
            .orderBy(sql`coalesce(t.ai_path is not null and t.ai_fallback is null, false)`, 'desc')
            .orderBy('t.tagged_at', (o) => o.desc().nullsLast())
            .orderBy('p.id')
            .limit(1)
            .as('lead'),
        (join) => join.onTrue(),
      )
      .select(CARD.map((column) => `a.${column}` as const))
      .select([
        'a.job_id',
        'j.title',
        'j.status',
        'j.arrangement',
        'j.countries',
        'c.name as company',
        'lead.url',
      ])
      .where('a.user_id', '=', userId)
      .$if(jobId !== undefined, (q) => q.where('a.job_id', '=', jobId!))
      .orderBy('a.stage_changed_at', 'desc')
      .orderBy('a.job_id', 'desc')
      .execute();
    if (cards.length === 0) return [];

    const runs = await this.db
      .selectFrom('autofill_runs')
      .select([
        'job_id',
        'state',
        'failure',
        'filled',
        'total',
        'needs_you',
        'started_at',
        'updated_at',
      ])
      .where('user_id', '=', userId)
      .$if(jobId !== undefined, (q) => q.where('job_id', '=', jobId!))
      .execute();
    const runOf = new Map(
      runs.map((r): [string, AutofillRun] => [
        r.job_id,
        {
          state: r.state,
          failure: r.failure,
          filled: r.filled,
          total: r.total,
          needsYou: r.needs_you as string[],
          startedAt: r.started_at,
          updatedAt: r.updated_at,
        },
      ]),
    );

    const answers = await this.db
      .selectFrom('application_answers')
      .select(['job_id', 'question', 'answer', 'updated_at'])
      .where('user_id', '=', userId)
      .$if(jobId !== undefined, (q) => q.where('job_id', '=', jobId!))
      .orderBy('question_key')
      .execute();
    const answersOf = new Map<string, StoredApplication['answers']>();
    for (const a of answers) {
      const kept = answersOf.get(a.job_id) ?? [];
      answersOf.set(a.job_id, kept);
      kept.push({ question: a.question, answer: a.answer, updatedAt: a.updated_at });
    }

    return cards.map((r) => ({
      ...cardOf(r),
      jobId: r.job_id,
      title: r.title,
      company: r.company,
      url: r.url,
      jobStatus: r.status,
      arrangement: r.arrangement,
      countries: r.countries,
      autofill: runOf.get(r.job_id) ?? null,
      answers: answersOf.get(r.job_id) ?? [],
    }));
  }
}
