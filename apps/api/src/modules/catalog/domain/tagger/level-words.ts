import type { Level } from '../taxonomy.js';

/** A level and the words that stated it. */
export interface StatedLevel {
  level: Level;
  evidence: string;
}

export const RANK: Record<Level, number> = { entry: 0, mid: 1, senior: 2, staff_plus: 3 };

/**
 * The LABELLING title table plus decision 9. Manager, founding and forward deployed are not here:
 * they say nothing about level. "Staff" after "Technical" or "of" is a job category ("Member of
 * Technical Staff"), not a level.
 */
const WORDS: readonly { level: Level; pattern: string }[] = [
  {
    level: 'entry',
    pattern:
      'interns?|internships?|co-op|trainees?|apprentices?|apprenticeships?|working students?|werkstudent|graduates?|new grads?|entry[- ]level|junior|jr\\.?|associates?|externships?',
  },
  { level: 'mid', pattern: 'mid(?:-level)?(?![- ](?:market|atlantic))|intermediate|medior|pleno' },
  { level: 'senior', pattern: 'senior|sênior|sr\\.?|lead|architect' },
  {
    level: 'staff_plus',
    pattern:
      '(?<!technical |of )staff|principal|distinguished|fellow|head of|director|vp|svp|evp|vice president',
  },
];

/** One level word, not inside a longer word. */
export const LEVEL_WORD = `(?:${WORDS.map((w) => w.pattern).join('|')})`;
const WORD = new RegExp(`(?<![\\p{L}\\p{N}])${LEVEL_WORD}(?![\\p{L}\\p{N}])`, 'giu');

/** "Engineer I", "Software Engineer, II", "Engineer IV", "Software Engineer 2": a grade after the job noun. */
const GRADE =
  /\b(?:engineer|developer|scientist|analyst|programmer|architect|specialist|technician|administrator|tester|sdet)\s*,?\s*(iv|v|vi|i{1,3}|[1-6])(?![\p{L}\p{N}])/iu;
const GRADE_LEVEL: Record<string, Level> = {
  i: 'entry',
  '1': 'entry',
  ii: 'mid',
  iii: 'mid',
  '2': 'mid',
  '3': 'mid',
};

const EXACT = WORDS.map((w) => ({ level: w.level, exact: new RegExp(`^(?:${w.pattern})$`, 'iu') }));

function levelOfWord(word: string): Level {
  return EXACT.find((w) => w.exact.test(word))!.level;
}

const lower = (a: StatedLevel, b: StatedLevel) => (RANK[b.level] < RANK[a.level] ? b : a);

/**
 * The lowest level the words in `text` state. Words side by side ("Senior Staff", "Associate
 * Director") are one rank, the higher; words apart ("Junior/Mid", "Jr. Semi Sr.") take the lower.
 */
export function lowestWordLevel(text: string): StatedLevel | null {
  const groups: { level: Level; start: number; end: number }[] = [];
  for (const match of text.matchAll(WORD)) {
    const start = match.index;
    const end = start + match[0].length;
    const level = levelOfWord(match[0]);
    const previous = groups.at(-1);
    if (previous !== undefined && /^\s+$/u.test(text.slice(previous.end, start))) {
      if (RANK[level] > RANK[previous.level]) previous.level = level;
      previous.end = end;
    } else {
      groups.push({ level, start, end });
    }
  }
  return groups
    .map((g) => ({ level: g.level, evidence: text.slice(g.start, g.end) }))
    .reduce<StatedLevel | null>((best, g) => (best === null ? g : lower(best, g)), null);
}

function gradeLevel(text: string): StatedLevel | null {
  const match = GRADE.exec(text);
  if (match === null) return null;
  const grade = match[1]!.toLowerCase();
  return { level: GRADE_LEVEL[grade] ?? 'senior', evidence: match[0] };
}

/** A trading speed, not a level: "Mid/Low Frequency", "Mid-Frequency Trading". */
const FREQUENCY = /\b(?:(?:low|mid|medium|high)\W{1,3})+frequency\b/giu;

/**
 * The level a title states. Each "/" or "|" part is read alone (a grade numeral counts only in a
 * part with no level word, so "Senior Software Engineer II" is senior), then the lowest part wins
 * ("Research Scientist II/Senior Research Scientist" is mid).
 */
export function titleLevel(title: string): StatedLevel | null {
  return title
    .replace(FREQUENCY, '')
    .split(/[/|]/u)
    .map((part) => lowestWordLevel(part) ?? gradeLevel(part))
    .reduce<StatedLevel | null>((best, part) => {
      if (part === null) return best;
      return best === null ? part : lower(best, part);
    }, null);
}
