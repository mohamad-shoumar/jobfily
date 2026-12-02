import { foldName, parseLocation, type Workplace } from '../places/index.js';
import type { Arrangement, Tagged } from '../taxonomy.js';
import { notStated } from './not-stated.js';
import type { TaggerInput } from './types.js';

/**
 * How strongly a phrase speaks for this job: a plain statement ("This role is hybrid", "#LI-Remote",
 * "3 days per week in the office") beats a culture line ("our hybrid working model", "based in our
 * London office"), which beats a passing "in office".
 */
type Strength = 'states' | 'culture' | 'hint';

interface Rule {
  /** null: the kind is the word the pattern captures ("#LI-Hybrid", "Work Model: Remote"). */
  kind: Workplace | null;
  strength: Strength;
  pattern: RegExp;
  /** A count of office days: five or more makes it onsite. Counts only next to an office word. */
  days?: true;
  /** Quote only the captured word, not the separator before it ("· On-site" quotes "On-site"). */
  word?: true;
}

/** Numbers of days written as words, for "three days a week in the office". */
const DAY_COUNT = '(?:[1-5]|one|two|three|four|five)';

/**
 * Phrases about the job's arrangement, read line by line. Every gap is bounded ({0,60}), so a
 * 200 KB description is read in linear time.
 */
const RULES: Rule[] = [
  // Statements: the posting says what this job is.
  { kind: null, strength: 'states', pattern: /#LI\s?-?\s?(remote|hybrid|on-?site)\b/i },
  {
    kind: 'hybrid',
    strength: 'states',
    pattern:
      /\b(?:role|position|job|opportunity|team) (?:is|will be) (?:a )?hybrid\b|\b(?:is|as) a hybrid\b|\bhybrid (?:role|position|job|opportunity|basis|capacity|setup|set-up|schedule|possible|work(?:ing)? (?:schedule|setup|model|arrangement))\b|\bhybride possible\b|гібридн|гибридн/i,
  },
  {
    kind: 'remote',
    strength: 'states',
    pattern:
      /\b(?:role|position|job|opportunity) (?:is|can be|may be) (?:performed |done |based )?(?:fully |100% )?remote(?:ly)?\b|\bthis is a (?:fully |100% )?remote\b|\b(?:fully|100%) remot[eo]\b|\bremote (?:role|position)\b|\bglobally remote\b|\b(?:performed|based|work(?:ing)?) (?:fully )?remotely (?:within|from|in) /i,
  },
  {
    kind: 'onsite',
    strength: 'states',
    pattern:
      /\b(?:role|position|job) (?:is|requires you to be|will be) (?:100% |fully )?on-?site\b|\b(?:100%|fully) (?:on-?site|in-office|in-person)\b|\bnot a remote (?:position|role|job)\b|\bfull[- ]time,? on-?site\b/i,
  },
  // A field label or tag: "Work Model: Hybrid", "Job Type – Hybrid", "Montreal (on-site)",
  // "· On-site, San Francisco ·": the word alone between separators. Never after a comma, which
  // lists ("in-office, hybrid, and remote roles"; "(If possible, on-site)" for an interview).
  {
    kind: null,
    strength: 'states',
    word: true,
    pattern:
      /(?:^|[·|•(:]\s*|\s[-–—]\s*)(hybrid|(?:fully )?remote|on-?site)(?=\s*(?:$|[·|•),/:;.]|[-–—]\s|\())/i,
  },
  // Days in the office: under five is hybrid, five is onsite ("4-5 days" reads as the lower).
  {
    kind: 'hybrid',
    strength: 'states',
    days: true,
    pattern: new RegExp(
      `\\b${DAY_COUNT}\\+?(?:\\s?[-–]\\s?${DAY_COUNT})? ?(?:remote |in-office |office |on-?site )?(?:days?|x) ?` +
        `(?:(?:\\/ ?|a |per |each )week|(?:in[- ]office|on-?site|in (?:the|our) office|remote|from home)\\b)`,
      'i',
    ),
  },
  {
    kind: 'hybrid',
    strength: 'states',
    pattern: /\b[1-4]\+? ?-?day in-office\b|\b[1-4] ?\/ ?week\b/i,
  },
  {
    kind: 'hybrid',
    strength: 'states',
    pattern: /\b[1-4] (?:à [1-4] )?jours? (?:de télétravail )?par semaine\b/i,
  },
  // Culture lines: true of the company, usually of the job.
  {
    kind: 'hybrid',
    strength: 'culture',
    pattern:
      /\bhybrid (?:[a-z-]{1,20}\/[a-z-]{1,20} )?(?:work(?:ing)? )?(?:model|environment|approach|policy|ways of working|working|work|schedule)\b/i,
  },
  {
    kind: 'remote',
    strength: 'culture',
    pattern:
      /\bremote[- ]first (?:team|company|culture)\b|\bwe(?:'|’)?re (?:a )?(?:fully )?remote\b|\bremote company\b|\bwork from (?:anywhere|wherever)\b|\bfully remote\b/i,
  },
  {
    kind: 'onsite',
    strength: 'culture',
    pattern:
      /\bin-office culture\b|\bfully in-person\b|\b(?:based|located) (?:in|out of|at) [^.\n]{0,80}\b(?:office|headquarters|HQ|campus|facility)\b|\bfrom our [^.\n]{0,40}\boffice\b|\bphysically located (?:in|at) (?:our|the) (?:office|facility|site|campus)\b|\bin-house position\b/i,
  },
  // A passing mention.
  {
    kind: 'onsite',
    strength: 'hint',
    pattern:
      /\b(?:work(?:ing)?|be|is|are) in[- ]office\b|\bin[- ]office (?:in|presence|role|position|at)\b|,\s*in[- ]office\b/i,
  },
];

/**
 * Remote offered as one choice ("remote or hybrid", "hybrid and fully remote", "home or office,
 * wherever you do your best work"): decision 10 says remote. Not "home or office workdays" (a
 * hybrid week), not "in their home or office" (field work), not "hybrid in-person/remote schedule".
 */
const REMOTE_OPTION =
  /\bremote ?(?:and\/or|or|\/|and|&) ?(?:hybrid|office|on-?site)\b|\bhome or (?:the )?office\b(?=[^.\n]{0,20}\b(?:wherever|your choice|you choose|you prefer))|\bhybrid (?:and|&) (?:fully )?remote\b|\b(?:hybrid|office|on-?site)\b[^.\n]{0,60}\bor (?:fully )?remote\b|\b(?:hybrid|office|on-?site) ?\/ ?(?:fully )?remote\b/i;

/** A day count is about the office only with one of these near it ("5 days a week" alone is full time). */
const OFFICE_WORDS =
  /office|on-?site|in[- ]person|presence|remote|from home|campus|\bHQ\b|headquarters|studio|bureau|télétravail/i;

/** "not a remote role", "no remote": a no just before the words. */
const DENIED_BEFORE = /\b(?:not|no|never|cannot|can't|unable to|isn't|aren't)\b[^.\n]{0,25}$/i;
/** "Remote and/or hybrid work will not be considered": a no just after them. */
const DENIED_AFTER =
  /^[^.\n]{0,40}?\b(?:(?:will|would|is|are|can) not be|not) (?:considered|possible|available|offered|accepted|an option)\b/i;

/** Does the line take back the words found at `start`..`end`? */
function denied(line: string, start: number, end: number): boolean {
  return (
    DENIED_BEFORE.test(line.slice(Math.max(0, start - 40), start)) ||
    DENIED_AFTER.test(line.slice(end, end + 80))
  );
}

const ORDER: Strength[] = ['states', 'culture', 'hint'];
const PREFERENCE: Workplace[] = ['hybrid', 'remote', 'onsite'];

interface Found {
  kind: Workplace;
  strength: Strength;
  evidence: string;
  /** Remote offered as one of the choices. */
  option?: true;
}

/** The kind a captured word names: "Remote", "fully remote", "Hybrid", "On-site", "onsite". */
function kindOf(word: string): Workplace {
  const folded = foldName(word);
  return folded.endsWith('remote') ? 'remote' : folded === 'hybrid' ? 'hybrid' : 'onsite';
}

/**
 * Every rule above needs one of these words, so a line without any is skipped in one test:
 * a description of 200,000 short lines would otherwise run every rule 200,000 times.
 */
const TRIGGER =
  /remot|hybrid|гібридн|гибридн|on-?site|office|person|week|semaine|#LI|anywhere|wherever|based|located|in-house|home/i;

function read(text: string): Found[] {
  const found: Found[] = [];
  for (const line of text.split('\n')) {
    if (!TRIGGER.test(line)) continue;
    const option = REMOTE_OPTION.exec(line);
    if (option && !denied(line, option.index, option.index + option[0].length)) {
      found.push({ kind: 'remote', strength: 'states', evidence: option[0], option: true });
      continue;
    }
    for (const rule of RULES) {
      const m = rule.pattern.exec(line);
      if (!m) continue;
      if (denied(line, m.index, m.index + m[0].length)) continue;
      if (rule.days && !OFFICE_WORDS.test(line.slice(Math.max(0, m.index - 120), m.index + 200))) {
        continue;
      }
      // A count starts the match, so "4-5 days" reads as 4 and "5 days" as a full week.
      const fullWeek = rule.days === true && /^(?:5|five)\b/i.test(m[0]);
      found.push({
        kind: fullWeek ? 'onsite' : (rule.kind ?? kindOf(m[1]!)),
        strength: rule.strength,
        evidence: rule.word ? m[1]! : m[0],
      });
    }
  }
  return found;
}

function pick(found: Found[], strength: Strength): Found | null {
  const options = found.filter((f) => f.strength === strength);
  const option = options.find((f) => f.option);
  if (option) return option;
  for (const kind of PREFERENCE) {
    const hit = options.find((f) => f.kind === kind);
    if (hit) return hit;
  }
  return null;
}

const tagged = (value: Arrangement, evidence: string): Tagged<Arrangement> => ({ value, evidence });

/**
 * Remote, hybrid or onsite, from the posting's own words (LABELLING.md, decision 10).
 * The location's words come first ("Remote - US", "Hybrid - New York, NY"); then the description,
 * plain statements before culture lines. A bare city says nothing: not_stated, never onsite.
 * An office named in the location ("Tel Aviv Office") counts only when nothing else is said.
 */
export function tagArrangement(input: TaggerInput): Tagged<Arrangement> {
  const location = parseLocation(input.locationText);
  const words = location.workplace;
  const remote = words.find((w) => w.kind === 'remote');
  if (remote) return tagged('remote', remote.text);
  if (location.anywhere) return tagged('remote', location.anywhere.text);
  const hybrid = words.find((w) => w.kind === 'hybrid');
  if (hybrid) return tagged('hybrid', hybrid.text);
  const office = words.find((w) => w.kind === 'onsite');
  if (office && foldName(office.text) !== 'office') return tagged('onsite', office.text);

  const found = [...read(input.title), ...read(input.descriptionText)];
  // "Tel Aviv Office" counts like a passing "in office": only when nothing plainer is said.
  if (office) found.unshift({ kind: 'onsite', strength: 'hint', evidence: office.text });
  for (const strength of ORDER) {
    const hit = pick(found, strength);
    if (hit) return tagged(hit.kind, hit.evidence);
  }
  return notStated();
}
