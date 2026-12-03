import type { Clock } from '../../../shared/clock.js';
import { toSkillBits } from '../../catalog/domain/skills/index.js';
import { decodeCursor, encodeCursor } from '../domain/cursor.js';
import {
  DEFAULT_POSTED_WITHIN_DAYS,
  MAX_PAGE_SIZE,
  MAX_POSTED_WITHIN_DAYS,
  type ShortlistFilters,
  sinceOf,
} from '../domain/filters.js';
import { type Explanation, explain } from '../domain/judge.js';
import { resolveSkills } from '../domain/skills.js';
import { wantedTitleWords } from '../domain/title-words.js';
import type {
  ShortlistCatalog,
  ShortlistRow,
  TitleWordWeights,
} from './ports/shortlist-catalog.js';

/** A request the shortlist will not run, with one line per problem, each naming its field. */
export class ShortlistRefused extends Error {
  override name = 'ShortlistRefused';
  constructor(readonly problems: string[]) {
    super(problems.join('; '));
  }
}

export interface ShortlistRequest {
  /** Skills by any name or alias; the date is optional (data rule 8 fills it in). */
  filters: Omit<ShortlistFilters, 'postedWithinDays'> & { postedWithinDays?: number };
  /** The `nextCursor` of the page before. */
  cursor?: string | null;
  limit: number;
  /** Jobs never to show: GET /me/shortlist sends the user's hidden jobs; GET /shortlist none. */
  excludeJobIds?: string[];
}

export type ShortlistEntry = Omit<ShortlistRow, 'skills' | 'evidence' | 'rank'> & Explanation;

export interface ShortlistPage {
  jobs: ShortlistEntry[];
  nextCursor: string | null;
  postedWithinDays: number;
}

/**
 * The shortlist (ADR 005): one query over the catalog's tags, computed on each visit and never
 * stored. A request is checked whole before anything is read: no role, an unknown skill, a cursor
 * this code did not write or a page size out of range is refused, naming the field.
 */
export class GetShortlist {
  constructor(
    private readonly catalog: ShortlistCatalog,
    private readonly titleWeights: TitleWordWeights,
    private readonly clock: Clock,
  ) {}

  async execute(request: ShortlistRequest): Promise<ShortlistPage> {
    const { filters, problems } = check(request);
    const after = request.cursor ? decodeCursor(request.cursor) : null;
    if (request.cursor && after === null) problems.push('cursor: not a cursor from this shortlist');
    if (problems.length > 0) throw new ShortlistRefused(problems);

    const words = wantedTitleWords(filters.roles, filters.skills);
    const weights = await this.titleWeights.weightsOf(words);
    const rows = await this.catalog.search({
      filters,
      skillBits: toSkillBits(filters.skills),
      since: sinceOf(this.clock.now(), filters.postedWithinDays),
      titleWords: words.flatMap((word) => {
        const weight = weights.get(word);
        return weight === undefined ? [] : [{ word, weight }];
      }),
      after,
      limit: request.limit + 1,
      excludeJobIds: request.excludeJobIds ?? [],
    });

    const page = rows.slice(0, request.limit);
    const last = page.at(-1);
    return {
      jobs: page.map((row) => entry(row, filters)),
      nextCursor:
        rows.length > request.limit && last ? encodeCursor({ ...last.rank, id: last.id }) : null,
      postedWithinDays: filters.postedWithinDays,
    };
  }
}

function check(request: ShortlistRequest): { filters: ShortlistFilters; problems: string[] } {
  const problems: string[] = [];
  const given = request.filters;
  if (given.roles.length === 0) problems.push('roles: pick at least one role (data rule 8)');
  const skills = resolveSkills(given.skills);
  if (skills.unknown.length > 0) {
    problems.push(`skills: not in the skill registry: ${skills.unknown.join(', ')}`);
  }
  const days = given.postedWithinDays ?? DEFAULT_POSTED_WITHIN_DAYS;
  if (!Number.isInteger(days) || days < 1 || days > MAX_POSTED_WITHIN_DAYS) {
    problems.push(`postedWithinDays: a whole number from 1 to ${MAX_POSTED_WITHIN_DAYS}`);
  }
  const { limit } = request;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    problems.push(`limit: a whole number from 1 to ${MAX_PAGE_SIZE}`);
  }
  return { filters: { ...given, skills: skills.known, postedWithinDays: days }, problems };
}

function entry(row: ShortlistRow, filters: ShortlistFilters): ShortlistEntry {
  const { skills: _skills, evidence: _evidence, rank: _rank, ...shown } = row;
  return { ...shown, ...explain(row, filters) };
}
