import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type { TitleWordWeights } from '../application/ports/shortlist-catalog.js';

/**
 * `title_word_weights`: each word of an open job's title, weighted ln(open jobs / open jobs whose
 * title has it), so a word in every title weighs 0 and a rare one more. The shortlist reads the few
 * words it ranks by and sends their weights with its query, instead of looking them up per row.
 */
export class KyselyTitleWordWeights implements TitleWordWeights {
  constructor(private readonly db: Database) {}

  async weightsOf(words: string[]): Promise<Map<string, number>> {
    if (words.length === 0) return new Map();
    const rows = await this.db
      .selectFrom('title_word_weights')
      .select(['word', 'weight'])
      .where(sql<boolean>`word = any(${words}::text[])`)
      .execute();
    return new Map(rows.map((r) => [r.word, r.weight]));
  }

  /**
   * One statement over the open jobs' title words: a word whose weight is the same is not written,
   * and a word no open title holds any more is removed (data rule 3).
   */
  async refresh(at: Date): Promise<{ written: number; removed: number }> {
    const { rows } = await sql<{ written: number; removed: number }>`
      with open_jobs as (
        select id, title_words from jobs where status = 'open'
      ), counts as (
        select w.word, count(distinct o.id) as jobs
        from open_jobs o cross join lateral unnest(o.title_words) as w(word)
        group by w.word
      ), fresh as (
        select word, ln((select count(*) from open_jobs)::float8 / jobs)::real as weight
        from counts
      ), removed as (
        delete from title_word_weights t
        where not exists (select 1 from fresh f where f.word = t.word)
        returning 1
      ), written as (
        insert into title_word_weights (word, weight, updated_at)
        select word, weight, ${at}::timestamptz from fresh
        on conflict (word) do update set weight = excluded.weight, updated_at = excluded.updated_at
          where title_word_weights.weight is distinct from excluded.weight
        returning 1
      )
      select (select count(*) from written)::int as written,
             (select count(*) from removed)::int as removed`.execute(this.db);
    return rows[0]!;
  }
}
