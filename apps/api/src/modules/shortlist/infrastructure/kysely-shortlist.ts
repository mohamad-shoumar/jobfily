import { type CompiledQuery, sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type { Arrangement, Level, Role } from '../../catalog/domain/taxonomy.js';
import type {
  ShortlistCatalog,
  ShortlistRow,
  ShortlistSearch,
} from '../application/ports/shortlist-catalog.js';
import type { ShortlistEvidence } from '../domain/judge.js';

interface Row {
  id: string;
  title: string;
  company: string;
  url: string | null;
  role: Role;
  level: Level | null;
  years_min: number | null;
  arrangement: Arrangement | null;
  countries: string[];
  skills: string[];
  evidence: unknown;
  excerpt: string | null;
  posted_at: Date | null;
  listed_at: Date;
  skill_score: number;
  title_score: number;
  listed_us: string;
}

/**
 * The shortlist as one SQL query (ADR 005). It applies the rule of `fits` (domain/judge.ts) to the
 * open catalog, and an integration test compares the two on real tune postings:
 * - the date comes first: the open listings in the window, grouped by job, give each job its newest
 *   listing (a posting's board date, or the day the catalog first saw it when the board gives
 *   none). A job's newest listing is in the window exactly when one of its listings is, so only
 *   those postings are read;
 * - role and level decide what is in; a level that is not stated falls back to the required years,
 *   by the brackets of `levelOfYears` (0-1, 2-4, 5-7, 8+), and with neither the job stays;
 * - place and arrangement drop a job only on a stated tag that contradicts them.
 * Rows are ranked by your skills the posting names (one AND and a bit count on `skill_bits`, data
 * rule 4), then the summed weights of your title words its title holds (in thousandths, an integer,
 * so the cursor compares exactly), then the newest listing (in microseconds), then the newest id.
 * Every key descends, so the page after a cursor is one row comparison. Only the page's rows read
 * the wide columns, and their link is the lead posting's, chosen in the order of `leadPosting`
 * (catalog/domain/jobs/lead-posting.ts).
 *
 * Measured with `pnpm bench-shortlist` on a seeded catalog of 56k open jobs (docs/data-model.md):
 * the existing indexes serve it; an index on the listing date did not make it faster.
 */
export class KyselyShortlist implements ShortlistCatalog {
  constructor(private readonly db: Database) {}

  async search(search: ShortlistSearch): Promise<ShortlistRow[]> {
    const { rows } = await this.db.executeQuery<Row>(this.compile(search));
    return rows.map(toRow);
  }

  /** The query for one search, as sent: also what `pnpm bench-shortlist --explain` explains. */
  compile(search: ShortlistSearch): CompiledQuery<unknown> {
    const { filters, after } = search;
    const weightsByWord = JSON.stringify(
      Object.fromEntries(search.titleWords.map((w) => [w.word, w.weight])),
    );
    return sql<Row>`
      with listed as (
        select p.job_id, max(coalesce(p.posted_at, p.first_seen)) as listed_at
        from postings p
        where p.closed_at is null and p.job_id is not null
          and coalesce(p.posted_at, p.first_seen) >= ${search.since}::timestamptz
        group by p.job_id
      ), ranked as (
        select j.id, l.listed_at,
               bit_count(j.skill_bits & ${search.skillBits}::bit(320))::int as skill_score,
               coalesce((
                 select round(sum((${weightsByWord}::jsonb ->> t.word)::real) * 1000)::int
                 from (select distinct unnest(j.title_words) as word) as t), 0) as title_score,
               (extract(epoch from l.listed_at) * 1000000)::bigint as listed_us
        from listed l
        join jobs j on j.id = l.job_id
        where j.status = 'open'
          and j.role = any(${filters.roles}::text[])
          and (cardinality(${filters.levels}::text[]) = 0
            or j.level = any(${filters.levels}::text[])
            or (j.level is null and (j.years_min is null or (case
                  when j.years_min <= 1 then 'entry'
                  when j.years_min <= 4 then 'mid'
                  when j.years_min <= 7 then 'senior'
                  else 'staff_plus' end) = any(${filters.levels}::text[]))))
          and (case when cardinality(${filters.countries}::text[]) = 0
            then (not ${filters.remote}::boolean or j.arrangement is null
              or j.arrangement = 'remote')
            else (cardinality(j.countries) = 0
              or j.countries && array_append(${filters.countries}::text[], '*'))
            end)
          and (cardinality(${filters.arrangements}::text[]) = 0 or j.arrangement is null
            or j.arrangement = any(${filters.arrangements}::text[]))
          and j.id <> all(${search.excludeJobIds}::bigint[])
      ), page as (
        select * from ranked
        where ${after === null}::boolean
          or (skill_score, title_score, listed_us, id)
            < (${after?.skills ?? 0}::int, ${after?.titleWords ?? 0}::int,
               ${after?.listedUs ?? '0'}::bigint, ${after?.id ?? '0'}::bigint)
        order by skill_score desc, title_score desc, listed_us desc, id desc
        limit ${search.limit}
      )
      select page.id::text, j.title, c.name as company, lead.url, j.role, j.level,
             j.years_min, j.arrangement, j.countries, j.skills, j.evidence, j.excerpt,
             j.posted_at, page.listed_at, page.skill_score, page.title_score,
             page.listed_us::text
      from page
      join jobs j on j.id = page.id
      join companies c on c.id = j.company_id
      left join lateral (
        select p.url
        from postings p
        left join posting_tags t on t.posting_id = p.id
        where p.job_id = page.id and p.closed_at is null and p.verdict = 'developer'
        order by coalesce(t.ai_path is not null and t.ai_fallback is null, false) desc,
                 t.tagged_at desc nulls last, p.id
        limit 1) as lead on true
      order by page.skill_score desc, page.title_score desc, page.listed_us desc, page.id desc`.compile(
      this.db,
    );
  }
}

function toRow(r: Row): ShortlistRow {
  return {
    id: r.id,
    title: r.title,
    company: r.company,
    url: r.url,
    excerpt: r.excerpt,
    postedAt: r.posted_at,
    role: r.role,
    level: r.level,
    yearsMin: r.years_min,
    arrangement: r.arrangement,
    countries: r.countries,
    skills: r.skills,
    evidence: evidenceOf(r.evidence),
    listedAt: r.listed_at,
    rank: { skills: r.skill_score, titleWords: r.title_score, listedUs: r.listed_us },
  };
}

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** `jobs.evidence` as stored by the attach step; anything not a string reads as no quote. */
export function evidenceOf(value: unknown): ShortlistEvidence {
  const e = (value !== null && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const skills = (e.skills !== null && typeof e.skills === 'object' ? e.skills : {}) as Record<
    string,
    unknown
  >;
  return {
    role: text(e.role),
    level: text(e.level),
    yearsMin: text(e.yearsMin),
    arrangement: text(e.arrangement),
    countries: text(e.countries),
    skills: Object.fromEntries(
      Object.entries(skills).flatMap(([name, words]) =>
        typeof words === 'string' ? [[name, words]] : [],
      ),
    ),
  };
}
