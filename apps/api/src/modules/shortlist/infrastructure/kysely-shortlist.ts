import { sql } from 'kysely';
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
 * - role and level decide what is in; a level that is not stated falls back to the required years,
 *   by the brackets of `levelOfYears` (0-1, 2-4, 5-7, 8+), and with neither the job stays;
 * - place, arrangement and date drop a job only on a stated tag that contradicts them;
 * - the date is the newest of the job's open listings: each posting's board date, or the day the
 *   catalog first saw it when the board gives none.
 * Rows are ranked by your skills the posting names (one AND and a bit count on `skill_bits`, data
 * rule 4), then the weights of your title words its title holds (in thousandths, an integer, so the
 * cursor compares exactly), then the newest listing (in microseconds), then the newest id; every key
 * descends, so the page after a cursor is one row comparison. The link shown is the lead posting's,
 * chosen in the order of `leadPosting` (catalog/domain/jobs/lead-posting.ts).
 */
export class KyselyShortlist implements ShortlistCatalog {
  constructor(private readonly db: Database) {}

  async search(search: ShortlistSearch): Promise<ShortlistRow[]> {
    const { filters, after } = search;
    const words = search.titleWords.map((w) => w.word);
    const weights = search.titleWords.map((w) => w.weight);
    const { rows } = await sql<Row>`
      with ranked as (
        select j.id, j.company_id, j.title, j.role, j.level, j.years_min, j.arrangement,
               j.countries, j.skills, j.evidence, j.excerpt, j.posted_at, l.listed_at,
               bit_count(j.skill_bits & ${search.skillBits}::bit(320))::int as skill_score,
               coalesce((
                 select round(sum(w.weight) * 1000)::int
                 from unnest(${words}::text[], ${weights}::real[]) as w(word, weight)
                 where w.word = any(j.title_words)), 0) as title_score,
               (extract(epoch from l.listed_at) * 1000000)::bigint as listed_us
        from jobs j
        cross join lateral (
          select max(coalesce(p.posted_at, p.first_seen)) as listed_at
          from postings p
          where p.job_id = j.id and p.closed_at is null) as l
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
          and l.listed_at >= ${search.since}::timestamptz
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
      select page.id::text, page.title, c.name as company, lead.url, page.role, page.level,
             page.years_min, page.arrangement, page.countries, page.skills, page.evidence,
             page.excerpt, page.posted_at, page.listed_at, page.skill_score, page.title_score,
             page.listed_us::text
      from page
      join companies c on c.id = page.company_id
      left join lateral (
        select p.url
        from postings p
        left join posting_tags t on t.posting_id = p.id
        where p.job_id = page.id and p.closed_at is null and p.verdict = 'developer'
        order by coalesce(t.ai_path is not null and t.ai_fallback is null, false) desc,
                 t.tagged_at desc nulls last, p.id
        limit 1) as lead on true
      order by page.skill_score desc, page.title_score desc, page.listed_us desc, page.id desc`.execute(
      this.db,
    );
    return rows.map(toRow);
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
function evidenceOf(value: unknown): ShortlistEvidence {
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
