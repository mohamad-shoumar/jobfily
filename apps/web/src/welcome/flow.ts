import {
  FIELD_ROLES,
  type Field,
  type ProfileAnswers,
  type SavedFilters,
  type ShortlistArrangement,
  type ShortlistLevel,
  type ShortlistRole,
} from '@jobfily/shared';

/** The onboarding's steps, in order. Each saves as you leave it; the optional ones can be skipped. */
export const STEPS = [
  'field',
  'cv',
  'roles',
  'home',
  'contact',
  'countries',
  'answers',
  'assistant',
] as const;
export type Step = (typeof STEPS)[number];

export const STEP_NAMES: Record<Step, string> = {
  field: 'Field',
  cv: 'CV',
  roles: 'Roles',
  home: 'Home',
  contact: 'Contact',
  countries: 'Countries',
  answers: 'Answers',
  assistant: 'Assistant',
};

export const FIELD_NAMES: Record<Field, { name: string; hint: string }> = {
  software: {
    name: 'Software engineering',
    hint: 'Backend, frontend, full stack, mobile, embedded',
  },
  ai_ml: { name: 'AI and machine learning', hint: 'AI engineering, ML research' },
  data: { name: 'Data', hint: 'Data engineering and analytics' },
  infrastructure: { name: 'Infrastructure', hint: 'DevOps, platform, SRE' },
  security: { name: 'Security', hint: 'Application and cloud security' },
  quality: { name: 'Quality', hint: 'QA and test engineering' },
  customer_engineering: { name: 'Customer engineering', hint: 'Solutions, forward deployed' },
  management: { name: 'Engineering management', hint: 'Leading engineering teams' },
};

/** The step a `?step=` address names; the first step otherwise. */
export function stepFrom(search: string): Step {
  const named = new URLSearchParams(search).get('step');
  return (STEPS as readonly string[]).includes(named ?? '') ? (named as Step) : 'field';
}

export function nextStep(step: Step): Step | null {
  return STEPS[STEPS.indexOf(step) + 1] ?? null;
}

export function previousStep(step: Step): Step | null {
  const at = STEPS.indexOf(step);
  return at > 0 ? STEPS[at - 1]! : null;
}

/** What the roles step shows and saves: the filters you are looking for. */
export interface RolesForm {
  roles: ShortlistRole[];
  levels: ShortlistLevel[];
  arrangements: ShortlistArrangement[];
  /** Skill names, separated by commas. */
  skills: string;
}

/**
 * The roles step's starting point: your saved filters when you have some, else the roles of your
 * field. Nothing else is ticked for you.
 */
export function rolesFormFrom(saved: SavedFilters | null, field: Field | null): RolesForm {
  if (saved)
    return {
      roles: saved.roles,
      levels: saved.levels,
      arrangements: saved.arrangements,
      skills: saved.skills.join(', '),
    };
  return { roles: field ? [...FIELD_ROLES[field]] : [], levels: [], arrangements: [], skills: '' };
}

/**
 * Whether remote jobs count as well as the countries: only when there are countries (with none,
 * "remote" alone would leave out every on-site and hybrid job), and remote work is wanted, or no
 * arrangement is ticked.
 */
const remoteToo = (countries: readonly string[], arrangements: readonly ShortlistArrangement[]) =>
  countries.length > 0 && (arrangements.length === 0 || arrangements.includes('remote'));

/** The filters the roles step saves. Countries come from the countries step, so the ones saved stay. */
export function filtersFrom(form: RolesForm, saved: SavedFilters | null): SavedFilters {
  const countries = saved?.countries ?? [];
  return {
    roles: form.roles,
    levels: form.levels,
    arrangements: form.arrangements,
    skills: [
      ...new Set(
        form.skills
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s !== ''),
      ),
    ],
    countries,
    remote: saved && countries.length > 0 ? saved.remote : remoteToo(countries, form.arrangements),
    postedWithinDays: saved?.postedWithinDays ?? null,
  };
}

/** The saved filters with the countries you would work in, once you list some. */
export function withWorkCountries(
  saved: SavedFilters,
  workCountries: NonNullable<ProfileAnswers['workCountries']>,
): SavedFilters {
  const countries = workCountries.map((c) => c.country);
  return {
    roles: saved.roles,
    levels: saved.levels,
    arrangements: saved.arrangements,
    skills: saved.skills,
    countries: countries.length > 0 ? countries : saved.countries,
    remote: countries.length > 0 ? remoteToo(countries, saved.arrangements) : saved.remote,
    postedWithinDays: saved.postedWithinDays,
  };
}

/**
 * A whole number typed in a pay box ("70,000" or "85 000"); null when blank; undefined when it is
 * not a whole number (a decimal, or words), so the step can say so instead of dropping it.
 */
export function wholeNumber(text: string): number | null | undefined {
  const digits = text.replace(/[\s,'_]/g, '');
  if (digits === '') return null;
  return /^\d{1,9}$/.test(digits) ? Number(digits) : undefined;
}
