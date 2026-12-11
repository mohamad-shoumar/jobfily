import {
  EducationEntry,
  WorkEntry,
  type WorkHistory,
  type WorkHistoryInput,
} from '@jobfily/shared';

/**
 * The work history while it is being edited: text as typed, months as two picks, and an id for each
 * entry that stays with it as it moves. Nothing here is sent before problemsOf finds nothing.
 */
export interface MonthPick {
  /** "01" to "12", or "" for not picked. */
  month: string;
  year: string;
}

export interface JobDraft {
  id: string;
  company: string;
  title: string;
  location: string;
  start: MonthPick;
  end: MonthPick;
  current: boolean;
  description: string;
}

export interface SchoolDraft {
  id: string;
  school: string;
  degree: string;
  field: string;
  start: MonthPick;
  end: MonthPick;
}

export interface HistoryDraft {
  work: JobDraft[];
  education: SchoolDraft[];
}

/** What is wrong, by entry id and field. */
export type Problems = Record<string, Record<string, string>>;

let ids = 0;
const newId = (kind: string) => `${kind}-${++ids}`;

const NOT_PICKED: MonthPick = { month: '', year: '' };

export const emptyJob = (): JobDraft => ({
  id: newId('job'),
  company: '',
  title: '',
  location: '',
  start: NOT_PICKED,
  end: NOT_PICKED,
  current: false,
  description: '',
});

export const emptySchool = (): SchoolDraft => ({
  id: newId('school'),
  school: '',
  degree: '',
  field: '',
  start: NOT_PICKED,
  end: NOT_PICKED,
});

function toPick(yearMonth: string | null): MonthPick {
  if (yearMonth === null) return NOT_PICKED;
  const [year, month] = yearMonth.split('-') as [string, string];
  return { month, year };
}

const fromPick = ({ month, year }: MonthPick): string | null =>
  month && year ? `${year}-${month}` : null;

export const toDraft = ({ work, education }: WorkHistory): HistoryDraft => ({
  work: work.map((job) => ({
    id: newId('job'),
    company: job.company,
    title: job.title,
    location: job.location ?? '',
    start: toPick(job.start),
    end: toPick(job.end),
    current: job.current,
    description: job.description ?? '',
  })),
  education: education.map((school) => ({
    id: newId('school'),
    school: school.school,
    degree: school.degree ?? '',
    field: school.field ?? '',
    start: toPick(school.start),
    end: toPick(school.end),
  })),
});

const jobInput = ({ company, title, location, start, end, current, description }: JobDraft) => ({
  company,
  title,
  location,
  start: fromPick(start),
  end: current ? null : fromPick(end),
  current,
  description,
});

const schoolInput = ({ school, degree, field, start, end }: SchoolDraft) => ({
  school,
  degree,
  field,
  start: fromPick(start),
  end: fromPick(end),
});

/** What PUT /me/work-history takes; the api trims the text and keeps an empty box as not given. */
export const toHistory = ({ work, education }: HistoryDraft): WorkHistoryInput => ({
  work: work.map(jobInput),
  education: education.map(schoolInput),
});

const MISSING: Record<string, string> = {
  company: 'Enter the company.',
  title: 'Enter the job title.',
  school: 'Enter the school.',
};

const count = (n: number) => n.toLocaleString('en');

/** The start's and the end's problems: half a date, or an end before the start. */
function dateProblems(start: MonthPick, end: MonthPick | null): Record<string, string> {
  const problems: Record<string, string> = {};
  for (const [name, pick] of Object.entries({ start, end })) {
    if (pick?.month && !pick.year) problems[name] = 'Pick the year too.';
    if (pick?.year && !pick.month) problems[name] = 'Pick the month too.';
  }
  const from = fromPick(start);
  const to = end && fromPick(end);
  if (from && to && to < from) problems.end = 'This is before the start.';
  return problems;
}

function entryProblems(
  draft: JobDraft | SchoolDraft,
  schema: typeof WorkEntry | typeof EducationEntry,
  input: object,
): Record<string, string> {
  const problems = dateProblems(
    draft.start,
    'current' in draft && draft.current ? null : draft.end,
  );
  for (const issue of schema.safeParse(input).error?.issues ?? []) {
    const field = String(issue.path[0]);
    if (issue.code === 'too_big') {
      const { length } = String(draft[field as keyof typeof draft]).trim();
      problems[field] =
        `At most ${count(Number(issue.maximum))} characters. This has ${count(length)}.`;
    } else problems[field] ??= MISSING[field] ?? 'Please check this.';
  }
  return problems;
}

/** Every problem of the form; empty when it may be saved. */
export function problemsOf({ work, education }: HistoryDraft): Problems {
  const found = [
    ...work.map((job) => [job.id, entryProblems(job, WorkEntry, jobInput(job))] as const),
    ...education.map(
      (school) => [school.id, entryProblems(school, EducationEntry, schoolInput(school))] as const,
    ),
  ];
  return Object.fromEntries(found.filter(([, problems]) => Object.keys(problems).length > 0));
}

/** Whether two drafts say the same, in the same order. */
export function sameHistory(a: HistoryDraft, b: HistoryDraft): boolean {
  const text = (draft: HistoryDraft) =>
    JSON.stringify(draft, (key, value: unknown) => (key === 'id' ? undefined : value));
  return text(a) === text(b);
}

/** The list with the entry at `index` one place up (-1) or down (1). */
export function moved<T>(list: readonly T[], index: number, by: -1 | 1): T[] {
  const next = [...list];
  const to = index + by;
  if (to < 0 || to >= next.length) return next;
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "01" to "12", in order. */
export const MONTH_VALUES = MONTHS.map((_, i) => String(i + 1).padStart(2, '0'));

export const monthName = (month: string): string => MONTHS[Number(month) - 1] ?? '';

/** The years to pick from, latest first: to six years ahead, for a degree under way. */
export function years(thisYear: number, saved: string): string[] {
  const year = Number(saved);
  const last = Math.max(thisYear + 6, year);
  const first = year ? Math.min(1950, year) : 1950;
  return Array.from({ length: last - first + 1 }, (_, i) => String(last - i));
}

/** "Mar 2022 – now"; only the part that is known, and "" when nothing is. */
export function period({
  start,
  end,
  current = false,
}: {
  start: MonthPick;
  end: MonthPick;
  current?: boolean;
}): string {
  const name = (pick: MonthPick) =>
    fromPick(pick) && `${monthName(pick.month).slice(0, 3)} ${pick.year}`;
  const from = name(start);
  const to = current ? 'now' : name(end);
  if (from && to) return `${from} – ${to}`;
  if (from) return `from ${from}`;
  if (to) return current ? 'now' : `until ${to}`;
  return '';
}
