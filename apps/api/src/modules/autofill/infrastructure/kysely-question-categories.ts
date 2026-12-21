import { UNKNOWN_CATEGORY } from '@jobfily/shared';
import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type {
  CategorisedQuestion,
  QuestionCategoryStore,
} from '../application/ports/question-categories.js';
import type { SeenQuestion } from '../domain/question-inventory.js';
import { type KnownCategory, storedCategory } from '../domain/stored-category.js';

/** Rows written in one statement. */
const CHUNK = 500;

/** The categories table on Postgres. It holds no user's data, so it runs on the plain handle. */
export class KyselyQuestionCategories implements QuestionCategoryStore {
  constructor(private readonly db: Database) {}

  async addSeen(questions: readonly SeenQuestion[], at: Date): Promise<number> {
    let added = 0;
    for (let i = 0; i < questions.length; i += CHUNK) {
      const rows = questions.slice(i, i + CHUNK).map((q) => ({
        question_key: q.key,
        question: q.question,
        kind: q.kind,
        options: JSON.stringify(q.options),
        first_seen_at: at,
      }));
      const result = await this.db
        .insertInto('question_categories')
        .values(rows)
        .onConflict((oc) => oc.column('question_key').doNothing())
        .executeTakeFirst();
      added += Number(result.numInsertedOrUpdatedRows ?? 0);
    }
    return added;
  }

  async toCategorise(after: string | null, limit: number): Promise<SeenQuestion[]> {
    if (limit <= 0) return [];
    let query = this.db
      .selectFrom('question_categories')
      .select(['question_key', 'question', 'kind', 'options'])
      .where('category', 'is', null)
      .orderBy(sql`question_key collate "C"`)
      .limit(limit);
    if (after !== null) query = query.where(sql<boolean>`question_key collate "C" > ${after}`);
    const rows = await query.execute();
    return rows.map((r) => ({
      key: r.question_key,
      question: r.question,
      kind: r.kind,
      options: r.options as string[],
    }));
  }

  async countToCategorise(): Promise<number> {
    const row = await this.db
      .selectFrom('question_categories')
      .select(sql<string>`count(*)`.as('n'))
      .where('category', 'is', null)
      .executeTakeFirstOrThrow();
    return Number(row.n);
  }

  async save(results: readonly CategorisedQuestion[], setBy: string, at: Date): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      for (const r of results) {
        await trx
          .updateTable('question_categories')
          .set({
            category: r.category,
            subject: r.subject,
            confident: r.confident,
            set_by: setBy,
            categorized_at: at,
          })
          .where('question_key', '=', r.key)
          .where('category', 'is', null)
          .execute();
      }
    });
  }

  async categoriesOf(keys: readonly string[]): Promise<Map<string, KnownCategory>> {
    const known = new Map<string, KnownCategory>();
    if (keys.length === 0) return known;
    const rows = await this.db
      .selectFrom('question_categories')
      .select(['question_key', 'category', 'subject', 'confident'])
      .where('question_key', 'in', [...new Set(keys)])
      .where('category', 'is not', null)
      .execute();
    for (const row of rows) {
      const category = storedCategory(row);
      if (category) known.set(row.question_key, category);
    }
    return known;
  }

  async sameCategories(
    pairs: readonly { category: string; subject: string | null }[],
    limit: number,
  ): Promise<Map<string, KnownCategory>> {
    const known = new Map<string, KnownCategory>();
    if (pairs.length === 0 || limit <= 0) return known;
    const rows = await this.db
      .selectFrom('question_categories')
      .select(['question_key', 'category', 'subject', 'confident'])
      .where('confident', '=', true)
      .where((eb) =>
        eb.or(
          pairs.map(({ category, subject }) =>
            eb.and([
              eb('category', '=', category),
              subject === null ? eb('subject', 'is', null) : eb('subject', '=', subject),
            ]),
          ),
        ),
      )
      .orderBy('question_key')
      .limit(limit)
      .execute();
    for (const row of rows) {
      const category = storedCategory(row);
      if (category?.confident) known.set(row.question_key, category);
    }
    return known;
  }

  async counts() {
    const row = await this.db
      .selectFrom('question_categories')
      .select([
        sql<string>`count(*)`.as('seen'),
        sql<string>`count(category)`.as('categorised'),
        sql<string>`count(*) filter (where confident)`.as('confident'),
        sql<string>`count(*) filter (where category = ${UNKNOWN_CATEGORY})`.as('unknown'),
      ])
      .executeTakeFirstOrThrow();
    return {
      seen: Number(row.seen),
      categorised: Number(row.categorised),
      confident: Number(row.confident),
      unknown: Number(row.unknown),
    };
  }
}
