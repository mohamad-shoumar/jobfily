import { levelOfYears } from '../../catalog/domain/tagger/level.js';
import type { Arrangement, Level, Role } from '../../catalog/domain/taxonomy.js';
import type { ShortlistFilters } from './filters.js';

/** The posting's words behind each tag, as `jobs.evidence` holds them; a missing key is no quote. */
export interface ShortlistEvidence {
  role?: string | null;
  level?: string | null;
  yearsMin?: string | null;
  arrangement?: string | null;
  countries?: string | null;
  skills: Record<string, string>;
}

/** What the shortlist reads of a job. Null and [] mean "not stated", as in `jobs`. */
export interface ShortlistJobFacts {
  role: Role;
  level: Level | null;
  yearsMin: number | null;
  arrangement: Arrangement | null;
  /** ISO codes; ["*"] means open to anywhere. */
  countries: string[];
  skills: string[];
  evidence: ShortlistEvidence;
  /** The newest listing of the opening (ADR 005): what "posted within N days" reads. */
  listedAt: Date;
}

export type ShortlistFilter = 'role' | 'level' | 'place' | 'arrangement' | 'posted';
export type ShortlistField = 'level' | 'years' | 'place' | 'arrangement';
export type ReasonTag = 'role' | 'level' | 'years' | 'countries' | 'arrangement' | 'listed';

/** One filter a job met, the tag that met it, and the posting's words behind that tag. */
export interface ShortlistReason {
  filter: ShortlistFilter;
  tag: ReasonTag;
  value: string;
  quote: string | null;
}

export interface Explanation {
  reasons: ShortlistReason[];
  matchedSkills: { name: string; quote: string | null }[];
  notStated: ShortlistField[];
}

/**
 * How one filter judges a job: `met` by a tag (with its reason), `open` when the filter was not
 * given or the tag it reads is not stated (missing information never drops a job), or `against`
 * when a stated tag contradicts it. Only `against` drops a job (ADR 005).
 */
type Verdict = { kind: 'met'; reason: ShortlistReason } | { kind: 'open' } | { kind: 'against' };

const OPEN: Verdict = { kind: 'open' };
const AGAINST: Verdict = { kind: 'against' };
const met = (
  filter: ShortlistFilter,
  tag: ReasonTag,
  value: string,
  quote: string | null | undefined,
): Verdict => ({ kind: 'met', reason: { filter, tag, value, quote: quote ?? null } });

const ANYWHERE = '*';

function role(job: ShortlistJobFacts, filters: ShortlistFilters): Verdict {
  return filters.roles.includes(job.role)
    ? met('role', 'role', job.role, job.evidence.role)
    : AGAINST;
}

/** A stated level decides; with none, required years decide by the same brackets; with neither, open. */
function level(job: ShortlistJobFacts, filters: ShortlistFilters): Verdict {
  if (filters.levels.length === 0) return OPEN;
  if (job.level !== null) {
    return filters.levels.includes(job.level)
      ? met('level', 'level', job.level, job.evidence.level)
      : AGAINST;
  }
  if (job.yearsMin === null) return OPEN;
  const bracket = levelOfYears(job.yearsMin);
  return filters.levels.includes(bracket)
    ? met('level', 'years', bracket, job.evidence.yearsMin)
    : AGAINST;
}

/**
 * Place. With countries given, a job is in place when it is open to anywhere or names one of them;
 * a job naming only other countries is out, remote or not. With only `remote`, where you are is not
 * known, so the arrangement decides: remote is in, on-site or hybrid is out. With neither, open.
 */
function place(job: ShortlistJobFacts, filters: ShortlistFilters): Verdict {
  const { countries, remote } = filters;
  if (countries.length === 0) {
    if (!remote) return OPEN;
    if (job.arrangement === null) return OPEN;
    return job.arrangement === 'remote'
      ? met('place', 'arrangement', 'remote', job.evidence.arrangement)
      : AGAINST;
  }
  if (job.countries.length === 0) return OPEN;
  if (job.countries.includes(ANYWHERE)) {
    return met('place', 'countries', 'anywhere', job.evidence.countries);
  }
  const shared = countries.filter((c) => job.countries.includes(c)).sort();
  return shared.length > 0
    ? met('place', 'countries', shared.join(', '), job.evidence.countries)
    : AGAINST;
}

function arrangement(job: ShortlistJobFacts, filters: ShortlistFilters): Verdict {
  if (filters.arrangements.length === 0 || job.arrangement === null) return OPEN;
  return filters.arrangements.includes(job.arrangement)
    ? met('arrangement', 'arrangement', job.arrangement, job.evidence.arrangement)
    : AGAINST;
}

const day = (at: Date): string => at.toISOString().slice(0, 10);

function verdicts(job: ShortlistJobFacts, filters: ShortlistFilters): Verdict[] {
  return [role(job, filters), level(job, filters), place(job, filters), arrangement(job, filters)];
}

/**
 * Whether a job is on the shortlist: no filter has evidence against it, and its newest listing is
 * not before `since`. The SQL query (infrastructure/kysely-shortlist.ts) applies the same rule over
 * the whole catalog; an integration test compares the two on real tune postings.
 */
export function fits(job: ShortlistJobFacts, filters: ShortlistFilters, since: Date): boolean {
  if (job.listedAt.getTime() < since.getTime()) return false;
  return verdicts(job, filters).every((v) => v.kind !== 'against');
}

/**
 * Why a job on the shortlist is there: each filter it met with the tag and quote that met it (a
 * filter met only because the tag is not stated gives no reason), your skills the posting names with
 * its words, and which of its fields are not stated.
 */
export function explain(job: ShortlistJobFacts, filters: ShortlistFilters): Explanation {
  const reasons = verdicts(job, filters).flatMap((v) => (v.kind === 'met' ? [v.reason] : []));
  reasons.push({ filter: 'posted', tag: 'listed', value: day(job.listedAt), quote: null });
  const matchedSkills = job.skills
    .filter((name) => filters.skills.includes(name))
    .map((name) => ({ name, quote: job.evidence.skills[name] ?? null }));
  const notStated: ShortlistField[] = [];
  if (job.level === null) notStated.push('level');
  if (job.yearsMin === null) notStated.push('years');
  if (job.countries.length === 0) notStated.push('place');
  if (job.arrangement === null) notStated.push('arrangement');
  return { reasons, matchedSkills, notStated };
}
