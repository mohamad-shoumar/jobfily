import type { SkillEntry } from '../skills/index.js';
import { SKILLS } from '../skills/index.js';
import matchRules from './skills-match.json' with { type: 'json' };
import type { SkillTag, TaggerInput } from './types.js';

/**
 * How one spelling of a skill must appear before it counts (`skills-match.json`: skill name, then the
 * spelling, whose case is the one meant). A spelling with no rule counts in any case.
 * - `cased`: in this case on its own; in another case only in a list of skills ("python, and/or rust").
 * - `context`: only in this case, and only in a list of skills, in brackets, or next to a word that
 *   says it is one ("in Go", "(Go)", "Go developer"): "Go beyond" and "Unity Catalog" are not.
 * - `list`: only in this case and only in a list of skills: "Spring 2027", "based in Phoenix" and
 *   "Express your" are not.
 * - `never`: not tagged from text at all (a field, not a tool the posting names).
 */
export type MatchRule = 'cased' | 'context' | 'list' | 'never';
const RULES: readonly string[] = ['cased', 'context', 'list', 'never'];

/** Skill name -> spelling -> rule, as in `skills-match.json`. */
export type MatchRules = Readonly<Record<string, Readonly<Record<string, string>>>>;

interface Spelling {
  skill: string;
  /** The spelling with the case its rule means; only read when `rule` is set. */
  as: string;
  rule: MatchRule | undefined;
}

interface Node {
  next: Map<number, Node>;
  spelling?: Spelling;
}

interface Found {
  start: number;
  end: number;
  spelling: Spelling;
  /** `wait`: counts only when a list carries it (see `listed`). */
  state: 'ok' | 'wait' | 'no';
}

// Every pattern below is tried at one position (sticky `y`), so each check costs a few characters.
/** What may sit between two items of a list: "Python, Go", "C, C++ or Rust", "C/C++". */
const LIST_GAP = /[\s,;:/|&()[\]-]*(?:(?:and|or|and\/or|plus|as well as)[\s,;:/|&()[\]-]*)?$/iy;
/** Words that say a name is a skill: "in Go", "Go developer", "Swift code". */
const CUE_BEFORE = /(?<=\b(?:in|with|using)\s+)/iy;
/** Role words may be capitalised ("Go Developer"); "R Services" and "Unity Catalog" are names. */
const CUE_AFTER =
  /\s+(?:[Dd]evelopers?|[Ee]ngineers?|engineering|programming|language|code|backend|services)\b/y;
/** A capitalised word straight after makes a longer proper name: "Unity Catalog", "Assembly Supervisor". */
const NAME_GOES_ON = / [A-Z][a-z]/y;
/** A skill's name used for a fund, a venture arm, a parent company or a benefits provider. */
const ORG_AFTER = /\s+(?:Startup Fund|Fund|Ventures|Entertainment|Health|Capital|Inc\b)/y;
/** The employer's own name: "About OpenAI", "At Snowflake,", "Join Vercel", "MongoDB’s mission". */
const EMPLOYER_BEFORE = /(?<=(?:^|[^\p{L}])(?:About|At|Join|join)\s+)/uy;
const EMPLOYER_AFTER = /[’']s\s+(?:mission|vision|values|culture)\b/y;
/**
 * Letters that glue onto a word. Korean, Chinese and Japanese text writes particles straight after a
 * name ("LLM을"), so their letters are not part of it.
 */
const WORD = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{N}_]/u;

const at = (re: RegExp, text: string, i: number): boolean => {
  re.lastIndex = i;
  return re.test(text);
};
const fold = (code: number): number => (code >= 65 && code <= 90 ? code + 32 : code);
/** WORD for each ASCII code, looked up instead of run: it is asked at every character. */
const ASCII_WORD = Array.from({ length: 128 }, (_, code) => WORD.test(String.fromCharCode(code)));
/** Whether the character at `i` is part of a word; outside the text (NaN) is not. */
const isWord = (text: string, i: number): boolean => {
  const code = text.charCodeAt(i);
  return code < 128 ? ASCII_WORD[code]! : WORD.test(String.fromCharCode(code));
};

export interface SkillMatcher {
  tag(input: TaggerInput): SkillTag[];
}

/** One matcher (a character trie of every active spelling) built once from the registry. */
export function createSkillMatcher(
  entries: readonly SkillEntry[],
  matchRules: MatchRules = {},
): SkillMatcher {
  const root: Node = { next: new Map() };
  for (const name of Object.keys(matchRules)) {
    if (!entries.some((e) => e.name === name)) {
      throw new Error(`match rules name "${name}", which is not in the registry`);
    }
  }

  const add = (text: string, spelling: Spelling): void => {
    let node = root;
    for (const ch of text) {
      const code = fold(ch.charCodeAt(0));
      let child = node.next.get(code);
      if (child === undefined) {
        child = { next: new Map() };
        node.next.set(code, child);
      }
      node = child;
    }
    node.spelling = spelling;
  };

  for (const e of entries) {
    const spellings = [e.name, ...e.aliases];
    const rules = new Map<string, [string, MatchRule]>();
    for (const [as, rule] of Object.entries(matchRules[e.name] ?? {})) {
      if (!spellings.some((s) => s.toLowerCase() === as.toLowerCase())) {
        throw new Error(`match rule "${as}" of "${e.name}" is not one of its spellings`);
      }
      if (!RULES.includes(rule)) {
        throw new Error(`match rule "${as}" of "${e.name}" must be one of ${RULES.join(', ')}`);
      }
      rules.set(as.toLowerCase(), [as, rule as MatchRule]);
    }
    if (e.retired) continue;
    for (const s of spellings) {
      const [as, rule] = rules.get(s.toLowerCase()) ?? [s, undefined];
      if (rule !== 'never') add(s, { skill: e.name, as, rule });
    }
  }

  /** True when some spelling starts at `i` ("C#.NET": ".NET" starts right after "C#"). */
  const startsSpelling = (text: string, i: number): boolean => {
    let node: Node | undefined = root;
    for (let j = i; node !== undefined; j++) {
      node = node.next.get(fold(text.charCodeAt(j)));
      if (node?.spelling !== undefined) return true;
    }
    return false;
  };

  /** A spelling may start here: not inside a word, nor after "T-" or "U.S." ("T-SQL", "U.S.C."). */
  const canStart = (text: string, i: number): boolean => {
    const before = text[i - 1];
    if (isWord(text, i - 1)) return false;
    return !((before === '.' || before === '-') && isWord(text, i - 2));
  };

  /** A spelling may end here: not inside a word, "R&D" or "github.com"; "C#.NET" may. */
  const canEnd = (text: string, j: number): boolean => {
    const after = text[j];
    if (isWord(text, j)) return false;
    if (after === '&') return !isWord(text, j + 1);
    if (after === '.' && isWord(text, j + 1)) return startsSpelling(text, j);
    return true;
  };

  /** The longest spelling that starts at `i` and ends on a word edge, if any. */
  const longestAt = (text: string, i: number): Found | undefined => {
    // htmlToText leaves one plain space between words, which a spelling's space matches as it is.
    let node: Node | undefined = root;
    let found: Found | undefined;
    for (let j = i; node !== undefined;) {
      node = node.next.get(fold(text.charCodeAt(j)));
      j++;
      if (node?.spelling !== undefined && canEnd(text, j)) {
        found = { start: i, end: j, spelling: node.spelling, state: 'no' };
      }
    }
    return found;
  };

  const listed = (text: string, a: Found, b: Found): boolean => {
    const gap = text.slice(a.end, b.start);
    return at(LIST_GAP, gap, 0);
  };

  // One letter in brackets is a clause mark ("or (C) eligible"), not a language.
  const cuedBefore = (text: string, f: Found): boolean =>
    (text[f.start - 1] === '(' && text[f.end] === ')' && f.end - f.start > 1) ||
    at(CUE_BEFORE, text, f.start);

  /** Whether a spelling counts on its own (`ok`), only inside a list (`wait`), or not at all. */
  const judge = (text: string, f: Found): Found['state'] => {
    const { rule, as } = f.spelling;
    if (at(ORG_AFTER, text, f.end)) return 'no';
    if (rule === undefined) return 'ok';
    const exact = text.slice(f.start, f.end) === as;
    if (rule === 'cased') return exact ? 'ok' : 'wait';
    // A name that goes on with a hyphen is another word: "C-suite", "Go-to-Market".
    if (!exact || (text[f.end] === '-' && isWord(text, f.end + 1))) return 'no';
    if (rule === 'context' && at(CUE_AFTER, text, f.end)) return 'ok';
    // A capitalised word after it wins over "in" before it: "in Unity Catalog".
    if (at(NAME_GOES_ON, text, f.end)) return 'no';
    return rule === 'context' && cuedBefore(text, f) ? 'ok' : 'wait';
  };

  const employer = (text: string, f: Found): boolean =>
    at(EMPLOYER_BEFORE, text, f.start) || at(EMPLOYER_AFTER, text, f.end);

  /** Every spelling in one field, each judged; a list item counts when its neighbour does. */
  const scan = (text: string): Found[] => {
    const all: Found[] = [];
    for (let i = 0; i < text.length; i++) {
      // The first-letter lookup is only a shortcut: longestAt would find nothing there either.
      if (!root.next.has(fold(text.charCodeAt(i)))) continue;
      const f = canStart(text, i) ? longestAt(text, i) : undefined;
      if (f === undefined) continue;
      f.state = judge(text, f);
      all.push(f);
      i = f.end - 1;
    }
    // One pass each way carries a list item along the list from any item that counts.
    for (let k = 1; k < all.length; k++) {
      const [a, f] = [all[k - 1]!, all[k]!];
      if (f.state === 'wait' && a.state === 'ok' && listed(text, a, f)) f.state = 'ok';
    }
    for (let k = all.length - 2; k >= 0; k--) {
      const [f, b] = [all[k]!, all[k + 1]!];
      if (f.state === 'wait' && b.state === 'ok' && listed(text, f, b)) f.state = 'ok';
    }
    return all;
  };

  return {
    tag(input: TaggerInput): SkillTag[] {
      const tags = new Map<string, string>();
      // The employer's name is not a skill anywhere in its own posting (LABELLING.md).
      const employers = new Set<string>();
      // Not the location: it names places ("Phoenix, AZ"), and no labelled skill is quoted from it.
      for (const text of [input.title, input.descriptionText]) {
        for (const f of scan(text)) {
          if (f.state !== 'ok') continue;
          if (employer(text, f)) employers.add(f.spelling.skill);
          if (!tags.has(f.spelling.skill)) {
            tags.set(f.spelling.skill, text.slice(f.start, f.end));
          }
        }
      }
      return [...tags]
        .filter(([name]) => !employers.has(name))
        .map(([name, evidence]) => ({ name, evidence }));
    },
  };
}

const matcher = createSkillMatcher(SKILLS, matchRules);

/** Skills from the registry (`../skills`) that the posting names, each with the words quoted. */
export function tagSkills(input: TaggerInput): SkillTag[] {
  return matcher.tag(input);
}
