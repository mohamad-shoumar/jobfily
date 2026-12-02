/**
 * The fixed vocabularies of the catalog. Listed in evals/LABELLING.md;
 * database CHECK lists and eval labels use exactly these strings.
 */
export const ROLES = [
  'software_engineer', // general software engineer
  'backend',
  'frontend',
  'full_stack',
  'mobile',
  'ai_engineer',
  'ml_researcher',
  'data', // data scientist + data engineer, one category
  'devops_platform_sre',
  'security',
  'qa_test',
  'embedded',
  'solutions_fde', // solutions engineer, forward deployed engineer
  'engineering_manager',
] as const;
export type Role = (typeof ROLES)[number];

/** A posting that is not a developer job is never a Job; it keeps a small posting row with this verdict. */
export const NOT_DEVELOPER = 'not_developer' as const;

/** R3 brackets with fixed edges: Entry 0-1, Mid 2-4, Senior 5-7, Staff+ 8+ years. */
export const LEVELS = ['entry', 'mid', 'senior', 'staff_plus'] as const;
export type Level = (typeof LEVELS)[number];

export const ARRANGEMENTS = ['remote', 'hybrid', 'onsite'] as const;
export type Arrangement = (typeof ARRANGEMENTS)[number];

export const ATS = ['greenhouse', 'ashby', 'lever', 'workable'] as const;
export type Ats = (typeof ATS)[number];

/** Where a board is hosted. Only Lever has a second host today (api.eu.lever.co). */
export const BOARD_REGIONS = ['global', 'eu'] as const;
export type BoardRegion = (typeof BOARD_REGIONS)[number];

/** "Not stated" is a value the rules read, never a failure and never a guess. */
export const NOT_STATED = 'not_stated' as const;
export type NotStated = typeof NOT_STATED;

/** Every tag keeps the words that decided it (quoted from the posting), or null when not stated. */
export interface Tagged<T> {
  value: T | NotStated;
  evidence: string | null;
}
