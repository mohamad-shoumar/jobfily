import { z } from 'zod';

/**
 * The shortlist's filters and answer, shared by the api (GET /shortlist) and the web app.
 * The vocabularies equal the catalog's (apps/api/src/modules/catalog/domain/taxonomy.ts); an api
 * test compares them.
 */
export const SHORTLIST_ROLES = [
  'software_engineer',
  'backend',
  'frontend',
  'full_stack',
  'mobile',
  'ai_engineer',
  'ml_researcher',
  'data',
  'devops_platform_sre',
  'security',
  'qa_test',
  'embedded',
  'solutions_fde',
  'engineering_manager',
] as const;
export const SHORTLIST_LEVELS = ['entry', 'mid', 'senior', 'staff_plus'] as const;
export const SHORTLIST_ARRANGEMENTS = ['remote', 'hybrid', 'onsite'] as const;

/** Data rule 8: a request that names no date gets the last 30 days. */
export const DEFAULT_POSTED_WITHIN_DAYS = 30;
export const MAX_POSTED_WITHIN_DAYS = 365;
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 50;

/**
 * The most items a filter list may hold: one problem for a longer list, where a problem per wrong
 * item could answer a long request with megabytes.
 */
export const MAX_FILTER_CHOICES = 50;
export const MAX_FILTER_COUNTRIES = 250;

/**
 * A list from a query string: `roles=backend,frontend` and `roles=backend&roles=frontend` read the
 * same. Blank items are dropped and a repeated item is kept once.
 */
const list = <T extends z.ZodType<string>>(
  item: T,
  max = MAX_FILTER_CHOICES,
  map: (s: string) => string = (s) => s,
) =>
  z.preprocess((value) => {
    if (value === undefined || value === null) return [];
    const parts = (Array.isArray(value) ? value : [value]).flatMap((v) =>
      typeof v === 'string' ? v.split(',') : [v],
    );
    const items = parts
      .map((p) => (typeof p === 'string' ? map(p.trim()) : p))
      .filter((p) => p !== '');
    return [...new Set(items)];
  }, z.array(item).max(max));

/** A country's code as jobs carry it: capitals, and "UK", which people write, is GB. */
export const countryCode = (text: string): string => {
  const code = text.trim().toUpperCase();
  return code === 'UK' ? 'GB' : code;
};

const wholeNumber = (min: number, max: number, fallback: number) =>
  z.preprocess(
    (value) => (value === undefined || value === '' ? fallback : Number(value)),
    z.number().int().min(min).max(max),
  );

export const ShortlistRole = z.enum(SHORTLIST_ROLES);
export type ShortlistRole = z.infer<typeof ShortlistRole>;
export const ShortlistLevel = z.enum(SHORTLIST_LEVELS);
export type ShortlistLevel = z.infer<typeof ShortlistLevel>;
export const ShortlistArrangement = z.enum(SHORTLIST_ARRANGEMENTS);
export type ShortlistArrangement = z.infer<typeof ShortlistArrangement>;

/** GET /shortlist's query parameters. */
export const ShortlistQuery = z.object({
  /** Required: one role at least (data rule 8). */
  roles: list(ShortlistRole).pipe(
    z.array(ShortlistRole).min(1, 'pick at least one role (data rule 8)'),
  ),
  levels: list(ShortlistLevel),
  /** ISO 3166-1 alpha-2 codes of the countries you can work in. */
  countries: list(
    z.string().regex(/^[A-Z]{2}$/, 'a two-letter country code'),
    MAX_FILTER_COUNTRIES,
    countryCode,
  ),
  /** You take remote jobs too: with no countries, any remote job. */
  remote: z.preprocess(
    (value) => (value === undefined || value === '' ? 'false' : value),
    z.enum(['true', 'false']).transform((v) => v === 'true'),
  ),
  arrangements: list(ShortlistArrangement),
  /** Skills you have, by name or alias ("Postgres"); ranks jobs that name them first. */
  skills: list(z.string().max(60), 250),
  postedWithinDays: wholeNumber(1, MAX_POSTED_WITHIN_DAYS, DEFAULT_POSTED_WITHIN_DAYS),
  /** The `nextCursor` of the page before. */
  cursor: z.string().min(1).max(400).optional(),
  limit: wholeNumber(1, MAX_PAGE_SIZE, DEFAULT_PAGE_SIZE),
});
export type ShortlistQuery = z.infer<typeof ShortlistQuery>;

/** The query string for a set of filters: lists joined with commas, empty filters left out. */
export function shortlistSearch(
  query: Partial<ShortlistQuery> & Pick<ShortlistQuery, 'roles'>,
): string {
  const pairs: string[] = [];
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || (Array.isArray(value) && value.length === 0)) continue;
    const text = Array.isArray(value) ? value.join(',') : String(value);
    pairs.push(`${key}=${encodeURIComponent(text)}`);
  }
  return pairs.join('&');
}

/** Which filter a reason is for. */
export const ShortlistFilter = z.enum(['role', 'level', 'place', 'arrangement', 'posted']);
export type ShortlistFilter = z.infer<typeof ShortlistFilter>;

/** A job's tag fields that can be "not stated". */
export const ShortlistField = z.enum(['level', 'years', 'place', 'arrangement']);
export type ShortlistField = z.infer<typeof ShortlistField>;

/** One filter a job met, the tag that met it and the posting's words behind that tag. */
export const ShortlistReason = z.object({
  filter: ShortlistFilter,
  /** The tag that decided it: `level`, or `years` when the level is not stated. */
  tag: z.enum(['role', 'level', 'years', 'countries', 'arrangement', 'listed']),
  value: z.string(),
  /** The posting's own words; null only for the listing date, which is not a quote. */
  quote: z.string().nullable(),
});
export type ShortlistReason = z.infer<typeof ShortlistReason>;

export const ShortlistJob = z.object({
  id: z.string(),
  title: z.string(),
  company: z.string(),
  /** The lead posting's link; null only if the job has no open posting left. */
  url: z.string().nullable(),
  role: ShortlistRole,
  level: ShortlistLevel.nullable(),
  yearsMin: z.number().nullable(),
  arrangement: ShortlistArrangement.nullable(),
  countries: z.array(z.string()),
  excerpt: z.string().nullable(),
  /** The newest listing of the opening: what "posted within N days" reads (ADR 005). */
  listedAt: z.string(),
  /** The earliest date a board gave for the opening; null when no board gave one. */
  postedAt: z.string().nullable(),
  reasons: z.array(ShortlistReason),
  /** Your skills the posting names, each with the posting's words. */
  matchedSkills: z.array(z.object({ name: z.string(), quote: z.string().nullable() })),
  notStated: z.array(ShortlistField),
});
export type ShortlistJob = z.infer<typeof ShortlistJob>;

export const ShortlistResponse = z.object({
  jobs: z.array(ShortlistJob),
  /** Pass as `cursor` for the next page; null on the last page. */
  nextCursor: z.string().nullable(),
  /** The filters as applied, with the date filled in when none was given. */
  postedWithinDays: z.number(),
});
export type ShortlistResponse = z.infer<typeof ShortlistResponse>;
