import { questionKey, type AutofillPlan } from '@jobfily/shared';
import type { Answer } from '../form/types';
import { bandOf, byName, isChoice, isText, only, text, yesNo } from './options';
import { core, wordSet, type Ask } from './wording';

/** The user's jobs and schools: a form's rows, and the questions they answer. */

type Work = AutofillPlan['workHistory']['work'][number];
type School = AutofillPlan['workHistory']['education'][number];

const year = (month: string) => Number(month.slice(0, 4));
const monthOf = (month: string) => Number(month.slice(5));
const monthIndex = (month: string) => year(month) * 12 + monthOf(month) - 1;
const thisMonth = (today: Date) => today.getFullYear() * 12 + today.getMonth();

// Degrees

type Level = 'school' | 'associate' | 'bachelor' | 'master' | 'mba' | 'law' | 'medicine' | 'doctor';
const LEVELS: [Level, RegExp][] = [
  ['school', /\b(?:high school|secondary school|abitur)\b/],
  ['associate', /\bassociates?\b/],
  ['bachelor', /\b(?:bachelors?|licence|b ?sc|b ?eng|b ?tech|b ?com|bba|ba|(?<!m )b a|bs|b s)\b/],
  ['master', /\b(?:masters?|m ?sc|m ?eng|m ?tech|m ?phil|ma|m a|ms|m s)\b/],
  ['mba', /\b(?:mba|m b a|master of business administration)\b/],
  ['law', /\b(?:juris doctor|j d|jd)\b/],
  ['medicine', /\b(?:doctor of medicine|m d|md)\b/],
  ['doctor', /\b(?:ph ?d|dphil|doctor of philosophy|doctorate|doctoral|dr rer nat|dr ing)\b/],
];
/** A degree's level, when the words name one only. */
function levelOf(degree: string): Level | null {
  const key = questionKey(degree.replace(/['’]s\b/g, 's'));
  const found = LEVELS.filter(([, words]) => words.test(key)).map(([level]) => level);
  const levels = found.includes('mba') ? found.filter((level) => level !== 'master') : found;
  return levels.length === 1 ? levels[0]! : null;
}
const SUBJECTS: [string, RegExp][] = [
  ['engineering', /\bof engineering\b|\b[bm] ?eng\b/],
  ['technology', /\bof technology\b|\b[bm] ?tech\b/],
  ['science', /\bof science\b|\b[bm] ?sc\b|\b[bm] ?s\b/],
  ['arts', /\bof arts?\b|\b[bm] ?a\b/],
];
const DEGREE_WORDS =
  wordSet(`degree degrees diploma certificate level qualification or equivalent honours honors hons and of in a an the
  s science sciences arts art engineering technology commerce business administration philosophy college
  university undergraduate postgraduate graduate completed`);
/** An option that names a degree and nothing else: not "Some college", "Bachelor’s (in progress)". */
function isDegree(option: string): boolean {
  const key = questionKey(option.replace(/['’]s\b/g, 's'));
  const rest = LEVELS.reduce((left, [, words]) => left.replace(new RegExp(words, 'g'), ' '), key);
  return rest.split(' ').every((word) => word === '' || DEGREE_WORDS.has(word));
}
const subjectOf = (degree: string) =>
  SUBJECTS.find(([, words]) => words.test(questionKey(degree)))?.[0] ?? null;

/** The form's own name for a degree: the exact one, or its level. */
function degreeOption(options: string[], degree: string): Answer | null {
  const exact = byName(options, degree);
  const level = levelOf(degree);
  if (exact || level === null) return exact;
  const same = options.filter((option) => levelOf(option) === level && isDegree(option));
  if (level === 'mba') return only(same, () => true);
  const subject = subjectOf(degree);
  return (
    (subject ? only(same, (option) => subjectOf(option) === subject) : null) ??
    only(same, (option) => subjectOf(option) === null)
  );
}

// Rows

const LANGUAGES = ['en', 'de', 'fr', 'es', 'nl', 'it', 'pt'];
/** The option for a month: its number, or its name in one of the usual languages. */
function monthOption(options: string[], month: number): Answer | null {
  const named = new Set([String(month), String(month).padStart(2, '0')]);
  for (const language of LANGUAGES)
    for (const style of ['long', 'short'] as const) {
      const name = new Intl.DateTimeFormat(language, { month: style }).format(
        new Date(2024, month - 1, 1),
      );
      named.add(questionKey(name));
    }
  return only(options, (option) => named.has(questionKey(option)));
}

/** A month of a row: "07/2020", its parts, or its first day. */
function dateOf(ask: Ask, month: string | null): Answer | null {
  if (month === null) return null;
  const part = ask.field.meaning?.split('_')[1];
  const { kind } = ask.field;
  // A list of months that is not open yet: its order is known, so the date is enough.
  const closed = part === 'month' && isChoice(ask) && ask.options.length === 0;
  if (kind === 'date' || closed) return { kind: 'date', date: `${month}-01` };
  if (part === 'month')
    return isChoice(ask) ? monthOption(ask.options, monthOf(month)) : text(String(monthOf(month)));
  if (part === 'year')
    return isChoice(ask) ? byName(ask.options, String(year(month))) : text(String(year(month)));
  return isText(ask) ? text(`${month.slice(5)}/${month.slice(0, 4)}`) : null;
}

/** What the row's entry says; a list is matched by name, a search box is typed into. */
const entry = (ask: Ask, value: string | null) =>
  value === null || ask.field.kind === 'number' || ask.field.kind === 'date'
    ? null
    : ask.options.length > 0
      ? byName(ask.options, value)
      : text(value);

export function rowAnswer(ask: Ask): Answer | null {
  const { row, meaning } = ask.field;
  const { work, education } = ask.plan.workHistory;
  if (!row) return null;
  if (row.list === 'work') {
    const job = work[row.index];
    if (!job) return null;
    switch (meaning) {
      case 'job_company':
        return entry(ask, job.company);
      case 'job_title':
        return entry(ask, job.title);
      case 'job_location':
        return entry(ask, job.location);
      case 'job_description':
        return job.description && isText(ask)
          ? { kind: 'text', text: job.description.trim() }
          : null;
      case 'is_current':
        return yesNo(ask, job.current ? true : job.end ? false : null, new Set());
      case 'start_date':
      case 'start_month':
      case 'start_year':
        return dateOf(ask, job.start);
      case 'end_date':
      case 'end_month':
      case 'end_year':
        return dateOf(ask, job.current ? null : job.end);
      default:
        return null;
    }
  }
  const school = education[row.index];
  if (!school) return null;
  switch (meaning) {
    case 'school':
      return entry(ask, school.school);
    case 'degree':
      return school.degree && ask.options.length > 0
        ? degreeOption(ask.options, school.degree)
        : entry(ask, school.degree);
    case 'field_of_study':
      return entry(ask, school.field);
    case 'start_date':
    case 'start_month':
    case 'start_year':
      return dateOf(ask, school.start);
    case 'end_date':
    case 'end_month':
    case 'end_year':
      return dateOf(ask, school.end);
    default:
      return null;
  }
}

// The job they have

/** "Current company", "Name of your current/last employer", "Current or most recent job title". */
const CURRENT_JOB =
  /^(?:who )?(?:name )?(?:current|present)(?: (?:(?:or|and) )?(?:most recent|previous|last|latest))? (?:(company|employer|organi[sz]ation)|(?:job )?title|designation|position)(?: name)?$/;
const LAST = /\b(?:most recent|previous|last|latest)\b/;

function latest(work: Work[]): Work | null {
  const current = work.filter((job) => job.current);
  if (current.length > 0) return current.length === 1 ? current[0]! : null;
  if (work.length === 0 || work.some((job) => job.end === null)) return null;
  const ends = [...work].sort((a, b) => b.end!.localeCompare(a.end!));
  return ends[0]!.end === ends[1]?.end ? null : ends[0]!;
}

/** In a label of the site's own field for it. */
const ANOTHER_COMPANY =
  /\b(?:previous|former|past|last|first|next|you|refer\w*|parent|target|dream|websites?|size|industry|location|address|phone|school|client)\b/;

export function currentJob(ask: Ask): Answer | null {
  const { work } = ask.plan.workHistory;
  const now = work.filter((job) => job.current);
  const label = core(ask.ask);
  if (/^are you (?:currently |presently )?employed$/.test(ask.ask))
    return now.length > 0 ? yesNo(ask, true, new Set()) : null;
  if (!isText(ask)) return null;
  const one = now.length === 1 ? now[0]! : null;
  if (ask.field.meaning === 'current_company' && !ANOTHER_COMPANY.test(questionKey(ask.whole)))
    return text(one?.company);
  const asked = label.match(CURRENT_JOB);
  if (!asked) return null;
  const job = LAST.test(label) ? latest(work) : one;
  return text(asked[1] ? job?.company : job?.title);
}

// Years

const YEARS =
  /^how many years(?: of)?(?: (?:total|overall|professional|work|working|relevant)){0,3} experience\b|^(?:total )?years of (?:professional |work )?experience$/;
/** Any other word, also "here" or "in this role", narrows what is counted. */
const YEAR_WORDS =
  wordSet(`how many years of in total overall professional work working experience full
  time do you have what is are your the please`);
const NO_INTERNSHIPS = / (?:not including|excluding|without|outside of) (?:any )?internships?\b/;
const YEAR_BAND = wordSet('year years yr yrs of experience');
/** Work of the kind these jobs ask about. */
const DEVELOPS =
  /\b(?:software|back ?end|front ?end|full ?stack|web|mobile|ios|android|devops|machine learning|ml|ai|data|platform|cloud|infrastructure|embedded|site reliability)\b.*\b(?:engineer|developer|programmer|architect|lead)\b|^(?:(?:senior|lead|principal|staff|junior) )?(?:developer|programmer|sre)\b/;
const TRAINS =
  /\b(?:intern|internship|trainee|apprentice|praktik\w+|stage|stagiaire|werkstudent\w*)\b/;

/** All months worked, each counted once, in years; null when a job's dates are missing. */
function yearsWorked(work: Work[], today: Date): number | null {
  const months = new Set<number>();
  if (work.length === 0) return null;
  for (const job of work) {
    // This month is not over.
    const end = job.current ? thisMonth(today) - 1 : job.end ? monthIndex(job.end) : null;
    if (job.start === null || end === null) return null;
    for (let month = monthIndex(job.start); month <= end; month++) months.add(month);
  }
  return months.size / 12;
}

/** Only all of it: how much was with one tool, or "relevant", is for the user to say. */
export function experience(ask: Ask): Answer | null {
  const asked = ask.ask.replace(NO_INTERNSHIPS, '');
  if (!YEARS.test(asked) || !asked.split(' ').every((word) => YEAR_WORDS.has(word))) return null;
  const { work } = ask.plan.workHistory;
  const counts = work.filter((job) => {
    const title = questionKey(job.title);
    return DEVELOPS.test(title) && !TRAINS.test(title);
  });
  // Whether a year as a baker or an intern counts is for them to say, when it would change the answer.
  const answers = [counts, work].map((jobs) => yearsIn(ask, yearsWorked(jobs, ask.today)));
  return JSON.stringify(answers[0]) === JSON.stringify(answers[1]) ? answers[0]! : null;
}
function yearsIn(ask: Ask, years: number | null): Answer | null {
  if (years === null) return null;
  if (isText(ask) || ask.field.kind === 'number') return text(String(Math.floor(years)));
  const holds = (count: number) => (option: string) => {
    const band = bandOf(option, YEAR_BAND);
    return band !== null && band.low <= count && count <= band.high;
  };
  return ask.options.some(holds(years))
    ? only(ask.options, holds(years))
    : only(ask.options, holds(Math.floor(years)));
}

// Education

const ORDER: Level[] = ['school', 'associate', 'bachelor', 'master', 'doctor'];
const HIGHEST =
  /^(?:highest|maximum|max)(?: (?:level|education|degree|education level|level education|completed|academic|qualification|obtained|achieved|attained|have|and))+$/;

const finished = (school: School, today: Date) =>
  school.end !== null && monthIndex(school.end) < thisMonth(today);

export function education(ask: Ask): Answer | null {
  if (/\bhigh school\b/.test(questionKey(ask.field.section ?? ''))) return null;
  const schools = ask.plan.workHistory.education;
  const done = schools.filter((school) => finished(school, ask.today));
  const label = core(ask.ask);
  const levels = done.map((school) => levelOf(school.degree ?? ''));

  const has = ask.ask.match(
    /^do you (?:currently )?(?:have|hold) an? (bachelor|master)s? degree$/,
  )?.[1];
  if (has) return levels.includes(has as Level) ? yesNo(ask, true, new Set()) : null;

  if (HIGHEST.test(label) || (label === 'education' && isChoice(ask))) {
    if (!isChoice(ask) || done.length === 0) return null;
    const ranks = levels.map((level) =>
      level === null ? -1 : ORDER.indexOf(level === 'mba' ? 'master' : level),
    );
    const top = Math.max(...ranks);
    if (ranks.includes(-1) || ranks.filter((rank) => rank === top).length > 1) return null;
    return degreeOption(ask.options, done[ranks.indexOf(top)]!.degree ?? '');
  }
  const last = schools.length === 1 ? schools[0]! : null;
  if (!last || !isText(ask)) return null;
  if (label === 'degree') return text(done.length > 0 ? last.degree : null);
  if (/^(?:school|university|school name|name university)$/.test(label)) return text(last.school);
  return /^(?:discipline|field study|major)$/.test(label) ? text(last.field) : null;
}
