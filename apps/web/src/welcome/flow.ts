import type {
  Field,
  ProfileAnswers,
  SavedFilters,
  ShortlistArrangement,
  ShortlistRole,
} from '@jobfily/shared';

/** The onboarding's steps, in order. Each saves as you leave it; all but the field can be skipped. */
export const STEPS = [
  'field',
  'cv',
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
  home: 'Home',
  contact: 'Contact',
  countries: 'Countries',
  answers: 'Answers',
  assistant: 'Assistant',
};

/** The broad fields of work, each with a picture for its tile. Only software has jobs so far. */
export const FIELD_NAMES: Record<Field, { name: string; icon: string }> = {
  software: { name: 'Software & tech', icon: '💻' },
  sales_marketing: { name: 'Sales & marketing', icon: '📈' },
  finance: { name: 'Finance', icon: '💰' },
  healthcare: { name: 'Healthcare', icon: '🩺' },
  arts_media: { name: 'Arts & media', icon: '🎨' },
  law: { name: 'Law', icon: '⚖️' },
  education_social: { name: 'Education & social care', icon: '🎓' },
};

/** Whether Jobfily lists jobs in this field yet. */
export const isSupported = (field: Field): boolean => field === 'software';

/** The roles a new shortlist starts with; the filters beside the list change them. */
export const STARTING_ROLES: readonly ShortlistRole[] = [
  'software_engineer',
  'backend',
  'frontend',
  'full_stack',
  'mobile',
  'embedded',
];

/** A first shortlist's filters: the developer roles, any level, any place, the default window. */
export function startingFilters(): SavedFilters {
  return {
    roles: [...STARTING_ROLES],
    levels: [],
    arrangements: [],
    skills: [],
    countries: [],
    remote: false,
    postedWithinDays: null,
  };
}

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

/**
 * Whether remote jobs count as well as the countries: only when there are countries (with none,
 * "remote" alone would leave out every on-site and hybrid job), and remote work is wanted, or no
 * arrangement is ticked.
 */
const remoteToo = (countries: readonly string[], arrangements: readonly ShortlistArrangement[]) =>
  countries.length > 0 && (arrangements.length === 0 || arrangements.includes('remote'));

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
