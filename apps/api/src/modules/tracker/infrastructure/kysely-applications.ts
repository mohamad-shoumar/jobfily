import { type ExpressionBuilder, sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import { holdUser } from '../../../database/hold-user.js';
import type { DB } from '../../../database/schema.js';
import { userScoped } from '../../../database/user-scope.js';
import { isUuid } from '../../identity/infrastructure/uuid.js';
import type {
  ApplicationStore,
  Standing,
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

type Cards = DB & { a: DB['applications'] };

/** How many answers card `a` holds. */
const keptAnswers = (userId: string) => (eb: ExpressionBuilder<Cards, 'a'>) =>
  eb
    .selectFrom('application_answers as k')
    .select(sql<number>`count(*)::int`.as('n'))
    .where('k.user_id', '=', userId)
    .whereRef('k.job_id', '=', 'a.job_id')
    .$asScalar()
    .$notNull()
    .as('kept_answers');

/**
 * Whether card `a` is on the board. The saved card of a job the user hid is not: it waits, with its
 * answers, for the job to be shown again, and until then nothing finds or changes it.
 */
const onBoard = (userId: string) => (eb: ExpressionBuilder<Cards, 'a'>) =>
  eb.or([
    eb('a.stage', '!=', 'saved'),
    eb.not(
      eb.exists(
        eb
          .selectFrom('hidden_jobs as h')
          .select('h.job_id')
          .where('h.user_id', '=', userId)
          .whereRef('h.job_id', '=', 'a.job_id'),
      ),
    ),
  ]);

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
  async save(
    userId: string,
    jobId: string,
    at: Date,
    max: number,
  ): Promise<'saved' | 'hidden' | 'too_many' | 'not_found'> {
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
        .selectFrom('applications as a')
        .select('a.job_id')
        .where('a.user_id', '=', userId)
        .where('a.job_id', '=', jobId)
        .where(onBoard(userId))
        .executeTakeFirst();
      if (card) return 'saved';
      const hidden = await trx
        .selectFrom('hidden_jobs')
        .select('job_id')
        .where('user_id', '=', userId)
        .where('job_id', '=', jobId)
        .executeTakeFirst();
      if (hidden) return 'hidden';
      const { cards } = await trx
        .selectFrom('applications')
        .select(sql<number>`count(*)::int`.as('cards'))
        .where('user_id', '=', userId)
        .executeTakeFirstOrThrow();
      if (cards >= max) return 'too_many';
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
        .selectFrom('applications as a')
        .select(CARD)
        .where('a.user_id', '=', userId)
        .where('a.job_id', '=', jobId)
        .where(onBoard(userId))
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
      .deleteFrom('applications as a')
      .where('a.user_id', '=', userId)
      .where('a.job_id', '=', jobId)
      .where(onBoard(userId))
      .$if(onlyIn !== undefined, (q) => q.where('a.stage', '=', onlyIn!))
      .returning('a.job_id')
      .executeTakeFirst();
    return row !== undefined;
  }

  async find(userId: string, jobId: string): Promise<StoredApplication | null> {
    return (await this.read(userId, { jobId }))[0] ?? null;
  }

  list(userId: string): Promise<StoredApplication[]> {
    return this.read(userId);
  }

  page(
    userId: string,
    page: { stage?: Stage; limit: number; offset: number },
  ): Promise<StoredApplication[]> {
    return this.read(userId, page);
  }

  async counts(userId: string): Promise<Partial<Record<Stage, number>>> {
    if (!isUuid(userId)) return {};
    const rows = await this.db
      .selectFrom('applications as a')
      .select(['a.stage', sql<number>`count(*)::int`.as('cards')])
      .where('a.user_id', '=', userId)
      .where(onBoard(userId))
      .groupBy('a.stage')
      .execute();
    return Object.fromEntries(rows.map((r) => [r.stage, r.cards]));
  }

  async standingOf(userId: string, jobIds: string[]): Promise<Map<string, Standing>> {
    if (!isUuid(userId) || jobIds.length === 0) return new Map();
    const rows = await this.db
      .selectFrom('applications as a')
      .select(['a.job_id', 'a.stage', keptAnswers(userId)])
      .where('a.user_id', '=', userId)
      .where('a.job_id', 'in', jobIds)
      .where(onBoard(userId))
      .execute();
    return new Map(rows.map((r) => [r.job_id, { stage: r.stage, keptAnswers: r.kept_answers }]));
  }

  /** Cards with their job, their last fill and the number of their answers: never the answers. */
  private async read(
    userId: string,
    which: { jobId?: string; stage?: Stage; limit?: number; offset?: number } = {},
  ): Promise<StoredApplication[]> {
    if (!isUuid(userId)) return [];
    const { jobId, stage, limit, offset } = which;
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
        keptAnswers(userId),
      ])
      .where('a.user_id', '=', userId)
      .$if(jobId !== undefined, (q) => q.where('a.job_id', '=', jobId!))
      .where(onBoard(userId))
      .$if(stage !== undefined, (q) => q.where('a.stage', '=', stage!))
      .orderBy('a.stage_changed_at', 'desc')
      .orderBy('a.job_id', 'desc')
      .$if(limit !== undefined, (q) => q.limit(limit!))
      .$if(offset !== undefined, (q) => q.offset(offset!))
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
      .where(
        'job_id',
        'in',
        cards.map((c) => c.job_id),
      )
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
      keptAnswers: r.kept_answers,
    }));
  }
}
