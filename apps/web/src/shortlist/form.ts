import type {
  HideReason,
  SavedFilters,
  ShortlistArrangement,
  ShortlistLevel,
  ShortlistQuery,
  ShortlistRole,
} from '@jobfily/shared';

/** What the shortlist form holds, as typed and ticked. */
export interface ShortlistForm {
  roles: ShortlistRole[];
  levels: ShortlistLevel[];
  arrangements: ShortlistArrangement[];
  remote: boolean;
  /** Two-letter codes, separated by commas or spaces. */
  countries: string;
  /** Skill names, separated by commas. */
  skills: string;
  /** '' leaves the date to the api (data rule 8: the last 30 days). */
  postedWithinDays: string;
}

export const EMPTY_FORM: ShortlistForm = {
  roles: [],
  levels: [],
  arrangements: [],
  remote: false,
  countries: '',
  skills: '',
  postedWithinDays: '',
};

export type ShortlistQueryInput = Partial<ShortlistQuery> & Pick<ShortlistQuery, 'roles'>;

const split = (text: string, separators: RegExp): string[] =>
  text
    .split(separators)
    .map((part) => part.trim())
    .filter((part) => part !== '');

/** How many of the form's filters are set; a filter with several choices ticked counts once. */
export function filtersSet(form: ShortlistForm): number {
  return [
    form.roles.length > 0,
    form.levels.length > 0,
    form.arrangements.length > 0,
    split(form.countries, /[\s,]+/).length > 0,
    form.remote,
    split(form.skills, /,/).length > 0,
    form.postedWithinDays !== '',
  ].filter(Boolean).length;
}

/** "none set", "1 set", "3 set": what the folded filters button says after "Filters". */
export function filtersSetLabel(form: ShortlistForm): string {
  const n = filtersSet(form);
  return n === 0 ? 'none set' : `${n} set`;
}

/** The query the form sends: empty filters left out, so the api's defaults apply. */
export function toQuery(form: ShortlistForm): ShortlistQueryInput {
  const query: ShortlistQueryInput = { roles: form.roles };
  if (form.levels.length > 0) query.levels = form.levels;
  if (form.arrangements.length > 0) query.arrangements = form.arrangements;
  if (form.remote) query.remote = true;
  const countries = split(form.countries, /[\s,]+/).map((c) => c.toUpperCase());
  if (countries.length > 0) query.countries = countries;
  const skills = split(form.skills, /,/);
  if (skills.length > 0) query.skills = skills;
  if (form.postedWithinDays !== '') query.postedWithinDays = Number(form.postedWithinDays);
  return query;
}

/** The form filled from saved filters: lists joined for typing, no date as the default window. */
export function fromSaved(saved: SavedFilters): ShortlistForm {
  return {
    roles: saved.roles,
    levels: saved.levels,
    arrangements: saved.arrangements,
    remote: saved.remote,
    countries: saved.countries.join(', '),
    skills: saved.skills.join(', '),
    postedWithinDays: saved.postedWithinDays === null ? '' : String(saved.postedWithinDays),
  };
}

/** The filters to save (PUT /me/filters): every filter as typed, so emptying one saves it empty. */
export function toSaved(form: ShortlistForm): SavedFilters {
  return {
    roles: form.roles,
    levels: form.levels,
    countries: split(form.countries, /[\s,]+/).map((c) => c.toUpperCase()),
    remote: form.remote,
    arrangements: form.arrangements,
    skills: split(form.skills, /,/),
    postedWithinDays: form.postedWithinDays === '' ? null : Number(form.postedWithinDays),
  };
}

export const ROLE_NAMES: Record<ShortlistRole, string> = {
  software_engineer: 'Software engineer',
  backend: 'Backend',
  frontend: 'Frontend',
  full_stack: 'Full stack',
  mobile: 'Mobile',
  ai_engineer: 'AI engineer',
  ml_researcher: 'ML researcher',
  data: 'Data',
  devops_platform_sre: 'DevOps, platform, SRE',
  security: 'Security',
  qa_test: 'QA and test',
  embedded: 'Embedded',
  solutions_fde: 'Solutions, forward deployed',
  engineering_manager: 'Engineering manager',
};

export const LEVEL_NAMES: Record<ShortlistLevel, string> = {
  entry: 'Entry (0-1 years)',
  mid: 'Mid (2-4)',
  senior: 'Senior (5-7)',
  staff_plus: 'Staff+ (8+)',
};

export const ARRANGEMENT_NAMES: Record<ShortlistArrangement, string> = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  onsite: 'On-site',
};

/** Why a job is "not for me", as the shortlist's menu says it. */
export const HIDE_REASON_NAMES: Record<HideReason, string> = {
  wrong_role: 'Not my role',
  wrong_level: 'Wrong level',
  wrong_place: 'Wrong place',
  wrong_stack: 'Not my stack',
  company: 'Not this company',
  other: 'Other',
};

/** A level in one or two words, for a job's row. */
export const LEVEL_SHORT: Record<ShortlistLevel, string> = {
  entry: 'Entry',
  mid: 'Mid',
  senior: 'Senior',
  staff_plus: 'Staff+',
};
