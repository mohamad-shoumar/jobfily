import type {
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
